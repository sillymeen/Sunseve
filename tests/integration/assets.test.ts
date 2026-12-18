// Import setup first to configure environment
import './setup.js';

import { access } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { buildApp } from '../../src/app.js';
import { signLocalAccess } from '../../src/auth/tokens.js';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/sunseve_test';
const STORAGE_ROOT = process.env.ASSET_STORAGE_PATH as string;
const MAX_BYTES = Number(process.env.ASSET_MAX_BYTES);

const testPool = new Pool({ connectionString: TEST_DATABASE_URL, max: 5, idleTimeoutMillis: 10_000, application_name: 'sunseve-api-assets-test' });

interface MultipartPart { name: string; value: string | Buffer; filename?: string; mediaType?: string }

// Hand-built multipart body: the test host has no form-data package and this
// keeps the wire format explicit.
function multipart(parts: MultipartPart[]): { payload: Buffer; contentType: string } {
  const boundary = `----sunseve${Date.now()}`;
  const chunks: Buffer[] = [];
  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`));
    if (part.filename === undefined) {
      chunks.push(Buffer.from(`Content-Disposition: form-data; name="${part.name}"\r\n\r\n`));
    } else {
      chunks.push(Buffer.from(`Content-Disposition: form-data; name="${part.name}"; filename="${part.filename}"\r\n`));
      chunks.push(Buffer.from(`Content-Type: ${part.mediaType ?? 'application/octet-stream'}\r\n\r\n`));
    }
    chunks.push(Buffer.isBuffer(part.value) ? part.value : Buffer.from(part.value));
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

describe('Asset API', () => {
  const USER_1_ID = 'b0000000-0000-0000-0000-000000000001';
  const USER_2_ID = 'b0000000-0000-0000-0000-000000000002';

  let app: FastifyInstance;
  const tokens: Record<string, string> = {};
  let fileVersionId: string;

  async function insertUser(id: string, email: string): Promise<void> {
    await testPool.query(
      `INSERT INTO sunseve.users (id, email, display_name, email_verified_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email`,
      [id, email, `User ${id.slice(-1)}`],
    );
  }

  function auth(userId: string) {
    return { authorization: `Bearer ${tokens[userId]}` };
  }

  async function createEvent(userId: string, visibility: 'private' | 'public'): Promise<string> {
    const response = await app.inject({ method: 'POST', url: '/events', headers: { ...auth(userId), 'content-type': 'application/json' }, payload: JSON.stringify({ typeKey: 'asset-test', visibility }) });
    expect(response.statusCode).toBe(201);
    return JSON.parse(response.payload).id;
  }

  async function upload(userId: string, input: { content: Buffer | string; name?: string; mediaType?: string; eventId?: string }) {
    const parts: MultipartPart[] = [{ name: 'file', value: input.content, filename: input.name ?? 'note.txt', mediaType: input.mediaType ?? 'text/plain' }];
    if (input.eventId) parts.push({ name: 'eventId', value: input.eventId });
    const body = multipart(parts);
    return app.inject({ method: 'POST', url: '/assets', headers: { ...auth(userId), 'content-type': body.contentType }, payload: body.payload });
  }

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    await insertUser(USER_1_ID, 'assets1@example.com');
    await insertUser(USER_2_ID, 'assets2@example.com');
    tokens[USER_1_ID] = await signLocalAccess(USER_1_ID, 'assets1@example.com');
    tokens[USER_2_ID] = await signLocalAccess(USER_2_ID, 'assets2@example.com');
    const version = await testPool.query<{ id: string }>(
      `SELECT v.id FROM sunseve.datatype_versions v JOIN sunseve.datatype_families f ON f.id = v.datatype_family_id WHERE f.key = 'file' ORDER BY v.version LIMIT 1`,
    );
    fileVersionId = version.rows[0].id;
  });

  afterAll(async () => {
    await app.close();
    await testPool.end();
  });

  beforeEach(async () => {
    await testPool.query('DELETE FROM sunseve.event_reference_index WHERE true');
    await testPool.query('DELETE FROM sunseve.event_field_values WHERE true');
    await testPool.query('DELETE FROM sunseve.event_layout_items WHERE true');
    await testPool.query('DELETE FROM sunseve.event_layouts WHERE true');
    await testPool.query('DELETE FROM sunseve.assets WHERE true');
    await testPool.query('DELETE FROM sunseve.event_fields WHERE true');
    await testPool.query('DELETE FROM sunseve.events WHERE true');
  });

  it('uploads an asset and serves the same bytes back', async () => {
    const response = await upload(USER_1_ID, { content: 'hello asset', name: 'hello.txt' });
    expect(response.statusCode).toBe(201);
    const asset = JSON.parse(response.payload);
    expect(asset.name).toBe('hello.txt');
    expect(asset.mediaType).toBe('text/plain');
    expect(asset.size).toBe(11);
    expect(asset.eventId).toBeNull();

    const download = await app.inject({ method: 'GET', url: `/assets/${asset.id}`, headers: auth(USER_1_ID) });
    expect(download.statusCode).toBe(200);
    expect(download.body).toBe('hello asset');
    expect(download.headers['content-type']).toContain('text/plain');
    expect(download.headers['content-disposition']).toContain('attachment');
    expect(download.headers.etag).toMatch(/^"[0-9a-f]{64}"$/);
    expect(download.headers['cache-control']).toContain('private');

    const notModified = await app.inject({ method: 'GET', url: `/assets/${asset.id}`, headers: { ...auth(USER_1_ID), 'if-none-match': download.headers.etag as string } });
    expect(notModified.statusCode).toBe(304);
  });

  it('serves images inline', async () => {
    const response = await upload(USER_1_ID, { content: Buffer.from([0x89, 0x50, 0x4e, 0x47]), name: 'pixel.png', mediaType: 'image/png' });
    const asset = JSON.parse(response.payload);
    const download = await app.inject({ method: 'GET', url: `/assets/${asset.id}`, headers: auth(USER_1_ID) });
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-disposition']).toContain('inline');
    expect(download.headers['content-type']).toContain('image/png');
  });

  it('accepts the access token in the query string on the asset route only', async () => {
    const asset = JSON.parse((await upload(USER_1_ID, { content: 'token in url' })).payload);
    const download = await app.inject({ method: 'GET', url: `/assets/${asset.id}?access_token=${encodeURIComponent(tokens[USER_1_ID])}` });
    expect(download.statusCode).toBe(200);
    expect(download.body).toBe('token in url');

    // The same query parameter must not authenticate an ordinary route.
    const me = await app.inject({ method: 'GET', url: `/auth/me?access_token=${encodeURIComponent(tokens[USER_1_ID])}` });
    expect(me.statusCode).toBe(401);
  });

  it('lets readers of a public event fetch its asset, but keeps private and unattached assets to the owner', async () => {
    const publicEvent = await createEvent(USER_1_ID, 'public');
    const privateEvent = await createEvent(USER_1_ID, 'private');
    const publicAsset = JSON.parse((await upload(USER_1_ID, { content: 'public bytes', eventId: publicEvent })).payload);
    const privateAsset = JSON.parse((await upload(USER_1_ID, { content: 'private bytes', eventId: privateEvent })).payload);
    const looseAsset = JSON.parse((await upload(USER_1_ID, { content: 'loose bytes' })).payload);

    expect((await app.inject({ method: 'GET', url: `/assets/${publicAsset.id}`, headers: auth(USER_2_ID) })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/assets/${privateAsset.id}`, headers: auth(USER_2_ID) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/assets/${looseAsset.id}`, headers: auth(USER_2_ID) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/assets/${publicAsset.id}`, headers: auth(USER_1_ID) })).statusCode).toBe(200);
  });

  it('rejects an upload attached to an event the caller does not own', async () => {
    const otherEvent = await createEvent(USER_2_ID, 'public');
    const response = await upload(USER_1_ID, { content: 'x', eventId: otherEvent });
    expect(response.statusCode).toBe(404);
  });

  it('rejects files above ASSET_MAX_BYTES', async () => {
    const response = await upload(USER_1_ID, { content: 'x'.repeat(MAX_BYTES + 1) });
    expect(response.statusCode).toBe(413);
  });

  it('deletes an asset and its bytes, owner only', async () => {
    const asset = JSON.parse((await upload(USER_1_ID, { content: 'to be deleted' })).payload);
    const stored = await testPool.query<{ storage_key: string }>('SELECT storage_key FROM sunseve.assets WHERE id = $1', [asset.id]);
    const filePath = path.join(STORAGE_ROOT, ...stored.rows[0].storage_key.split('/'));

    expect((await app.inject({ method: 'DELETE', url: `/assets/${asset.id}`, headers: auth(USER_2_ID) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: `/assets/${asset.id}`, headers: auth(USER_1_ID) })).statusCode).toBe(200);
    await expect(access(filePath)).rejects.toThrow();
    expect((await app.inject({ method: 'GET', url: `/assets/${asset.id}`, headers: auth(USER_1_ID) })).statusCode).toBe(404);
  });

  it('refuses to delete an asset that a field value still references', async () => {
    const eventId = await createEvent(USER_1_ID, 'private');
    const asset = JSON.parse((await upload(USER_1_ID, { content: 'referenced', eventId })).payload);

    const field = await app.inject({
      method: 'POST',
      url: `/events/${eventId}/fields`,
      headers: { ...auth(USER_1_ID), 'content-type': 'application/json' },
      payload: JSON.stringify({ fieldKey: 'attachment', datatypeVersionId: fileVersionId, value: { assetId: asset.id, name: 'referenced.txt', mediaType: 'text/plain', size: 10 } }),
    });
    expect(field.statusCode).toBe(201);

    const blocked = await app.inject({ method: 'DELETE', url: `/assets/${asset.id}`, headers: auth(USER_1_ID) });
    expect(blocked.statusCode).toBe(409);

    const fieldId = JSON.parse(field.payload).id;
    expect((await app.inject({ method: 'DELETE', url: `/fields/${fieldId}`, headers: auth(USER_1_ID) })).statusCode).toBe(200);
    expect((await app.inject({ method: 'DELETE', url: `/assets/${asset.id}`, headers: auth(USER_1_ID) })).statusCode).toBe(200);
  });

  it('requires authentication', async () => {
    expect((await app.inject({ method: 'POST', url: '/assets' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/assets/00000000-0000-0000-0000-000000000000' })).statusCode).toBe(401);
  });
});
