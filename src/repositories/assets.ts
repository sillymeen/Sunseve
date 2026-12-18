import type pg from 'pg';
import { config } from '../config.js';
import { pool, withTransaction } from '../db/pool.js';
import { ConflictError, ForbiddenError, NotFoundError, PayloadTooLargeError, ValidationError } from '../domain/errors.js';

export interface AssetRow {
  id: string;
  ownerId: string;
  eventId: string | null;
  name: string;
  mediaType: string;
  size: number;
  checksumSha256: string;
  storageKey: string;
  createdAt: Date;
}

// size_bytes is bigint, which pg returns as a string; the API exposes bytes as
// a JSON number, and ASSET_MAX_BYTES keeps it far below Number.MAX_SAFE_INTEGER.
const assetSelect = `SELECT id, owner_id AS "ownerId", event_id AS "eventId", name,
  media_type AS "mediaType", size_bytes::text AS "sizeText",
  checksum_sha256 AS "checksumSha256", storage_key AS "storageKey", created_at AS "createdAt"
  FROM sunseve.assets`;

type AssetDbRow = Omit<AssetRow, 'size'> & { sizeText: string };

function toAsset(row: AssetDbRow): AssetRow {
  const { sizeText, ...rest } = row;
  return { ...rest, size: Number(sizeText) };
}

// Uploading against an event requires owning that event. Assets that are not
// attached to an event are private to their uploader.
export async function assertEventAttachable(eventId: string, actorId: string): Promise<void> {
  const result = await pool.query(`SELECT 1 FROM sunseve.events WHERE id = $1 AND owner_id = $2 AND state <> 'soft_deleted'`, [eventId, actorId]);
  if (!result.rowCount) throw new NotFoundError('event not found');
}

export async function createAsset(input: {
  ownerId: string;
  eventId: string | null;
  name: string;
  mediaType: string;
  size: number;
  checksumSha256: string;
  storageKey: string;
}): Promise<AssetRow> {
  if (input.size > config.ASSET_MAX_BYTES) throw new PayloadTooLargeError(`file exceeds ${config.ASSET_MAX_BYTES} bytes`);
  if (input.size < 0) throw new ValidationError('file size must not be negative');
  const inserted = await pool.query<AssetDbRow>(
    `INSERT INTO sunseve.assets (owner_id, event_id, name, media_type, size_bytes, checksum_sha256, storage_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, owner_id AS "ownerId", event_id AS "eventId", name, media_type AS "mediaType",
       size_bytes::text AS "sizeText", checksum_sha256 AS "checksumSha256", storage_key AS "storageKey",
       created_at AS "createdAt"`,
    [input.ownerId, input.eventId, input.name, input.mediaType, input.size, input.checksumSha256, input.storageKey],
  );
  return toAsset(inserted.rows[0]);
}

// Visible to its uploader, or to any signed-in user when the linked event is
// public and live. Everything else answers 404, so ids do not leak existence.
// The subquery keeps the column aliases unambiguous next to `events`.
export async function findAssetForRead(id: string, actorId: string): Promise<AssetRow | null> {
  const result = await pool.query<AssetDbRow>(
    `SELECT a.* FROM (${assetSelect}) a
     LEFT JOIN sunseve.events e ON e.id = a."eventId"
     WHERE a.id = $1 AND (a."ownerId" = $2 OR (e.id IS NOT NULL AND e.visibility = 'public' AND e.state <> 'soft_deleted'))`,
    [id, actorId],
  );
  return result.rows[0] ? toAsset(result.rows[0]) : null;
}

// A file/image value stores the asset id inside its JSON, so the same asset can
// appear in nested objects and arrays. `$.**.assetId` descends to every level.
async function valueReferencesAsset(client: pg.PoolClient, id: string): Promise<boolean> {
  const result = await client.query(
    `SELECT 1 FROM sunseve.event_field_values
     WHERE jsonb_path_exists(value, '$.**.assetId ? (@ == $id)', jsonb_build_object('id', $1::text))
     LIMIT 1`,
    [id],
  );
  return Boolean(result.rowCount);
}

// Owner-only hard delete. An asset still used by any field value is refused
// with 409 instead of leaving a dangling assetId in the JSON.
export async function deleteAsset(id: string, actorId: string): Promise<AssetRow> {
  return withTransaction(async (client) => {
    const found = await client.query<AssetDbRow>(`${assetSelect} WHERE id = $1 FOR UPDATE`, [id]);
    const asset = found.rows[0] ? toAsset(found.rows[0]) : null;
    if (!asset) throw new NotFoundError('asset not found');
    if (asset.ownerId !== actorId) throw new ForbiddenError('asset is not owned by actor');
    if (await valueReferencesAsset(client, id)) throw new ConflictError('asset is still referenced by a field value');
    await client.query('DELETE FROM sunseve.assets WHERE id = $1', [id]);
    return asset;
  });
}
