import { pool, withTransaction } from '../db/pool.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../domain/errors.js';
import { cursorPair, slicePage } from '../domain/pagination.js';

export interface EventRow { id: string; parentId: string | null; typeKey: string; ownerId: string; visibility: string; state: string; deletedAt: Date | null; createdAt: Date; updatedAt: Date; depth?: number; }

const eventSelect = `SELECT id, parent_id AS "parentId", type_key AS "typeKey", owner_id AS "ownerId", visibility, state, deleted_at AS "deletedAt", created_at AS "createdAt", updated_at AS "updatedAt" FROM sunseve.events`;

// Cursor timestamp as PostgreSQL text, because a JS Date keeps only
// milliseconds and would make a row with the same millisecond repeat on the
// next page. Text keeps the microseconds and round-trips exactly.
const eventListSelect = `SELECT id, parent_id AS "parentId", type_key AS "typeKey", owner_id AS "ownerId", visibility, state, deleted_at AS "deletedAt", created_at AS "createdAt", updated_at AS "updatedAt", created_at::text AS "cursorTimestamp" FROM sunseve.events`;

function withoutCursor(row: EventRow & { cursorTimestamp?: string }): EventRow {
  const { cursorTimestamp, ...rest } = row;
  void cursorTimestamp;
  return rest;
}

export async function findEvent(id: string, actorId: string, includePublic = true): Promise<EventRow | null> {
  const result = await pool.query<EventRow>(`${eventSelect} WHERE id = $1 AND state <> 'soft_deleted' AND (owner_id = $2 OR ($3 AND visibility = 'public'))`, [id, actorId, includePublic]);
  return result.rows[0] ?? null;
}

// Lists roots (parentId null) or the direct children of one event. Ordered by
// (created_at, id), which the cursor repeats so paging stays stable.
export async function listChildren(parentId: string | null, actorId: string, page: { limit: number; cursor: Array<string | number> | null }): Promise<{ items: EventRow[]; nextCursor: string | null }> {
  const cursor = cursorPair(page.cursor);
  const result = await pool.query<EventRow & { cursorTimestamp: string }>(
    `${eventListSelect} WHERE parent_id IS NOT DISTINCT FROM $1 AND state <> 'soft_deleted' AND (owner_id = $2 OR visibility = 'public') AND ($3::timestamptz IS NULL OR (created_at, id) > ($3::timestamptz, $4::uuid)) ORDER BY created_at, id LIMIT $5`,
    [parentId, actorId, cursor?.[0] ?? null, cursor?.[1] ?? null, page.limit + 1],
  );
  const resultPage = slicePage(result.rows, page.limit, (row) => [row.cursorTimestamp, row.id]);
  return { items: resultPage.items.map(withoutCursor), nextCursor: resultPage.nextCursor };
}

export async function createEvent(input: { parentId?: string | null; typeKey: string; visibility?: string; ownerId: string }): Promise<EventRow> {
  return withTransaction(async (client) => {
    if (input.parentId) {
      const parent = await client.query<{ owner_id: string; state: string }>('SELECT owner_id, state FROM sunseve.events WHERE id = $1', [input.parentId]);
      if (!parent.rows[0]) throw new NotFoundError('parent event not found');
      if (parent.rows[0].owner_id !== input.ownerId) throw new ForbiddenError('parent event is not owned by actor');
      if (parent.rows[0].state === 'soft_deleted') throw new ConflictError('cannot attach to soft-deleted parent');
    }
    const inserted = await client.query<{ id: string }>('INSERT INTO sunseve.events (parent_id, type_key, owner_id, visibility) VALUES ($1, $2, $3, $4) RETURNING id', [input.parentId ?? null, input.typeKey, input.ownerId, input.visibility ?? 'private']);
    const created = await client.query<EventRow>(`${eventSelect} WHERE id = $1`, [inserted.rows[0].id]);
    return created.rows[0];
  });
}

export async function updateEvent(id: string, actorId: string, patch: { typeKey?: string; visibility?: string; state?: string }): Promise<EventRow> {
  const result = await pool.query<EventRow>(`${eventSelect} WHERE id = $1 AND owner_id = $2 AND state <> 'soft_deleted'`, [id, actorId]);
  if (!result.rows[0]) throw new NotFoundError();
  const updated = await pool.query<EventRow>(`${eventSelect} WHERE id = $1`, [id]);
  const current = updated.rows[0];
  const next = await pool.query<EventRow>(`UPDATE sunseve.events SET type_key = COALESCE($3, type_key), visibility = COALESCE($4, visibility), state = COALESCE($5, state) WHERE id = $1 AND owner_id = $2 RETURNING id, parent_id AS "parentId", type_key AS "typeKey", owner_id AS "ownerId", visibility, state, deleted_at AS "deletedAt", created_at AS "createdAt", updated_at AS "updatedAt"`, [id, actorId, patch.typeKey ?? current.typeKey, patch.visibility ?? current.visibility, patch.state ?? current.state]);
  return next.rows[0];
}

export async function softDeleteEvent(id: string, actorId: string): Promise<number> {
  return withTransaction(async (client) => {
    const owner = await client.query('SELECT owner_id, state FROM sunseve.events WHERE id = $1', [id]);
    if (!owner.rows[0]) throw new NotFoundError();
    if (owner.rows[0].owner_id !== actorId) throw new ForbiddenError();
    const result = await client.query<{ soft_delete_event: number }>('SELECT sunseve.soft_delete_event($1, $2)', [id, actorId]);
    return Number(result.rows[0].soft_delete_event);
  });
}

export async function restoreEvent(id: string, actorId: string): Promise<number> {
  return withTransaction(async (client) => {
    const target = await client.query<{ owner_id: string; state: string; parent_id: string | null }>('SELECT owner_id, state, parent_id FROM sunseve.events WHERE id = $1', [id]);
    if (!target.rows[0]) throw new NotFoundError();
    if (target.rows[0].owner_id !== actorId) throw new ForbiddenError();
    if (target.rows[0].state !== 'soft_deleted') throw new ConflictError('event is not soft-deleted');
    if (target.rows[0].parent_id) {
      // A live event under a deleted parent would be unreachable in the tree.
      const parent = await client.query<{ state: string }>('SELECT state FROM sunseve.events WHERE id = $1', [target.rows[0].parent_id]);
      if (!parent.rows[0] || parent.rows[0].state === 'soft_deleted') throw new ConflictError('cannot restore under a soft-deleted parent');
    }
    const result = await client.query<{ restore_event: number }>('SELECT sunseve.restore_event($1)', [id]);
    return Number(result.rows[0].restore_event);
  });
}

export async function subtree(id: string, actorId: string, maxDepth: number, maxNodes: number): Promise<EventRow[]> {
  const result = await pool.query<EventRow>(`WITH RECURSIVE tree AS (
    SELECT e.id, e.parent_id AS "parentId", e.type_key AS "typeKey", e.owner_id AS "ownerId", e.visibility, e.state, e.deleted_at AS "deletedAt", e.created_at AS "createdAt", e.updated_at AS "updatedAt", 0 AS depth
    FROM sunseve.events e WHERE e.id = $1 AND e.state <> 'soft_deleted' AND (e.owner_id = $2 OR e.visibility = 'public')
    UNION ALL
    SELECT c.id, c.parent_id, c.type_key, c.owner_id, c.visibility, c.state, c.deleted_at, c.created_at, c.updated_at, t.depth + 1
    FROM sunseve.events c JOIN tree t ON c.parent_id = t.id
    WHERE c.state <> 'soft_deleted' AND t.depth < $3 AND (c.owner_id = $2 OR c.visibility = 'public')
  ) SELECT * FROM tree ORDER BY depth, "createdAt", id LIMIT $4`, [id, actorId, maxDepth, maxNodes]);
  return result.rows;
}
