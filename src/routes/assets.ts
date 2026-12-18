import { createHash } from 'node:crypto';
import path from 'node:path';
import multipart from '@fastify/multipart';
import type { FastifyPluginAsync } from 'fastify';
import { requireUser } from '../auth/authorization.js';
import { config } from '../config.js';
import { NotFoundError, PayloadTooLargeError, ValidationError } from '../domain/errors.js';
import { assertEventAttachable, createAsset, deleteAsset, findAssetForRead, type AssetRow } from '../repositories/assets.js';
import { assetStorage, newStorageKey } from '../storage/index.js';

const assetIdParams = { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } };
// `access_token` lets <img src> and <a href> load bytes, which cannot send an
// Authorization header. It is accepted on this route only.
const assetQuery = { type: 'object', properties: { access_token: { type: 'string' } } };

// Only these types render in the browser. Everything else downloads, so an
// uploaded HTML or SVG file can never run script on the API origin.
const INLINE_MEDIA_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']);

function cleanName(input: string): string {
  // Browsers may send a full path; keep only the last segment, drop control
  // characters, and cap the length.
  const base = path.basename(input.replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (base || 'file').slice(0, 255);
}

function metadata(asset: AssetRow) {
  return { id: asset.id, eventId: asset.eventId, name: asset.name, mediaType: asset.mediaType, size: asset.size, createdAt: asset.createdAt };
}

function wantedEventId(fields: Record<string, unknown>): string | null {
  const field = fields.eventId as { type?: string; value?: unknown } | Array<{ type?: string; value?: unknown }> | undefined;
  const single = Array.isArray(field) ? field[0] : field;
  if (!single || single.type !== 'field') return null;
  const value = typeof single.value === 'string' ? single.value.trim() : '';
  if (!value) return null;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new ValidationError('eventId must be a UUID');
  return value;
}

export const assetRoutes: FastifyPluginAsync = async (app) => {
  await app.register(multipart, { limits: { fileSize: config.ASSET_MAX_BYTES, files: 1, fields: 10, parts: 20 } });

  // Multipart upload; the file part must be named `file`. An optional `eventId`
  // field attaches the asset to one event so its readers can fetch it.
  app.post('/assets', { preHandler: app.authenticate }, async (request, reply) => {
    const user = requireUser(request.user);
    const file = await request.file();
    if (!file) throw new ValidationError('multipart field "file" is required');

    let data: Buffer;
    try {
      data = await file.toBuffer();
    } catch (error) {
      if ((error as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') throw new PayloadTooLargeError(`file exceeds ${config.ASSET_MAX_BYTES} bytes`);
      throw error;
    }

    const eventId = wantedEventId(file.fields as Record<string, unknown>);
    if (eventId) await assertEventAttachable(eventId, user.id);

    const storageKey = newStorageKey();
    const checksumSha256 = createHash('sha256').update(data).digest('hex');
    const name = cleanName(file.filename ?? 'file');
    const mediaType = (file.mimetype || 'application/octet-stream').slice(0, 255);

    await assetStorage().put(storageKey, data);
    try {
      const asset = await createAsset({ ownerId: user.id, eventId, name, mediaType, size: data.length, checksumSha256, storageKey });
      return reply.code(201).send(metadata(asset));
    } catch (error) {
      // No row means no way to find the bytes again, so do not keep them.
      await assetStorage().delete(storageKey).catch((cleanupError) => app.log.warn({ err: cleanupError, storageKey }, 'failed to remove unreferenced asset bytes'));
      throw error;
    }
  });

  app.get('/assets/:id', { preHandler: app.authenticateAllowQueryToken, schema: { params: assetIdParams, querystring: assetQuery } }, async (request, reply) => {
    const user = requireUser(request.user);
    const asset = await findAssetForRead((request.params as { id: string }).id, user.id);
    if (!asset) throw new NotFoundError('asset not found');

    const etag = `"${asset.checksumSha256}"`;
    if (request.headers['if-none-match'] === etag) return reply.code(304).send();

    let data: Buffer;
    try {
      data = await assetStorage().get(asset.storageKey);
    } catch {
      app.log.warn({ assetId: asset.id, storageKey: asset.storageKey }, 'asset bytes are missing from storage');
      throw new NotFoundError('asset content is missing');
    }

    const disposition = INLINE_MEDIA_TYPES.has(asset.mediaType) ? 'inline' : 'attachment';
    return reply
      .header('content-type', asset.mediaType)
      .header('content-length', String(data.length))
      .header('etag', etag)
      .header('cache-control', 'private, max-age=300')
      .header('content-disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(asset.name)}`)
      .send(data);
  });

  app.delete('/assets/:id', { preHandler: app.authenticate, schema: { params: assetIdParams } }, async (request) => {
    const user = requireUser(request.user);
    const asset = await deleteAsset((request.params as { id: string }).id, user.id);
    await assetStorage().delete(asset.storageKey).catch((error) => app.log.warn({ err: error, storageKey: asset.storageKey }, 'failed to remove deleted asset bytes'));
    return { ok: true };
  });
};
