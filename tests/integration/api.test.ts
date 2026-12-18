// Import setup first to configure environment
import './setup.js';

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { signLocalAccess } from '../../src/auth/tokens.js';
import { Pool } from 'pg';

// Test database URL
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/sunseve_test';

// Create a test pool with isolated connection
const testPool = new Pool({
  connectionString: TEST_DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 10000,
  application_name: 'sunseve-api-test',
});

describe('Sunseve API Integration Tests', () => {
  const USER_1_ID = 'a0000000-0000-0000-0000-000000000001';
  const USER_2_ID = 'a0000000-0000-0000-0000-000000000002';

  let app: FastifyInstance;
  // Real local access tokens. The dev bypass header is deliberately not used,
  // so "another user" tests act as another user.
  const tokens: Record<string, string> = {};
  let textVersionId: string;
  let numberVersionId: string;

  async function insertUser(id: string, email: string, admin = false): Promise<void> {
    await testPool.query(
      `INSERT INTO sunseve.users (id, email, display_name, email_verified_at, is_admin)
       VALUES ($1, $2, $3, now(), $4)
       ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, display_name = EXCLUDED.display_name, is_admin = EXCLUDED.is_admin`,
      [id, email, `User ${id.slice(-1)}`, admin],
    );
  }

  async function versionIdFor(key: string): Promise<string> {
    const result = await testPool.query<{ id: string }>(
      `SELECT v.id FROM sunseve.datatype_versions v
       JOIN sunseve.datatype_families f ON f.id = v.datatype_family_id
       WHERE f.key = $1 ORDER BY v.version LIMIT 1`,
      [key],
    );
    if (!result.rows[0]) throw new Error(`seed datatype version missing: ${key}`);
    return result.rows[0].id;
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = TEST_DATABASE_URL;

    app = await buildApp();
    await app.ready();

    await insertUser(USER_1_ID, 'test1@example.com');
    await insertUser(USER_2_ID, 'test2@example.com');
    tokens[USER_1_ID] = await signLocalAccess(USER_1_ID, 'test1@example.com');
    tokens[USER_2_ID] = await signLocalAccess(USER_2_ID, 'test2@example.com');

    textVersionId = await versionIdFor('text');
    numberVersionId = await versionIdFor('number');
  });

  afterAll(async () => {
    await app.close();
    await testPool.end();
  });

  beforeEach(async () => {
    // Clean up test data before each test. Seeded generic datatypes stay; only
    // families created by the test users are removed.
    await testPool.query(`DELETE FROM sunseve.event_reference_index WHERE true`);
    await testPool.query(`DELETE FROM sunseve.event_field_values WHERE true`);
    await testPool.query(`DELETE FROM sunseve.event_layout_items WHERE true`);
    await testPool.query(`DELETE FROM sunseve.event_layouts WHERE true`);
    await testPool.query(`DELETE FROM sunseve.event_fields WHERE true`);
    // Assets belong to the test users, whose rows are removed below.
    await testPool.query(`DELETE FROM sunseve.assets WHERE true`);
    await testPool.query(`DELETE FROM sunseve.events WHERE true`);
    const owners = [USER_1_ID, USER_2_ID];
    await testPool.query(`DELETE FROM sunseve.datatype_versions WHERE datatype_family_id IN (SELECT id FROM sunseve.datatype_families WHERE created_by = ANY($1::uuid[]))`, [owners]);
    await testPool.query(`DELETE FROM sunseve.datatype_families WHERE created_by = ANY($1::uuid[])`, [owners]);
    await testPool.query(`DELETE FROM sunseve.external_auth_mappings WHERE true`);
    await testPool.query(`DELETE FROM sunseve.users WHERE id IN ($1, $2)`, [USER_1_ID, USER_2_ID]);
    await insertUser(USER_1_ID, 'test1@example.com');
    await insertUser(USER_2_ID, 'test2@example.com');
  });

  function makeRequest(authUserId?: string) {
    const headers: Record<string, string> = {};
    if (authUserId) headers.authorization = `Bearer ${tokens[authUserId]}`;
    // Only declare a JSON content type when a body goes with it, otherwise
    // Fastify rejects the empty body before the route runs.
    const jsonHeaders = (hasBody: boolean) =>
      hasBody ? { ...headers, 'Content-Type': 'application/json' } : { ...headers };
    return {
      post: async (path: string, body?: Record<string, unknown>) => {
        return app.inject({ method: 'POST', url: path, body: body ? JSON.stringify(body) : undefined, headers: jsonHeaders(Boolean(body)) });
      },
      get: async (path: string) => {
        return app.inject({ method: 'GET', url: path, headers });
      },
      put: async (path: string, body?: Record<string, unknown>) => {
        return app.inject({ method: 'PUT', url: path, body: body ? JSON.stringify(body) : undefined, headers: jsonHeaders(Boolean(body)) });
      },
      patch: async (path: string, body?: Record<string, unknown>) => {
        return app.inject({ method: 'PATCH', url: path, body: body ? JSON.stringify(body) : undefined, headers: jsonHeaders(Boolean(body)) });
      },
      delete: async (path: string) => {
        return app.inject({ method: 'DELETE', url: path, headers });
      },
    };
  }

  function json(response: { payload: string }): any {
    return JSON.parse(response.payload);
  }

  describe('CRUD Operations - Events', () => {
    let api: ReturnType<typeof makeRequest>;

    beforeEach(() => {
      api = makeRequest(USER_1_ID);
    });

    it('creates a root event', async () => {
      const response = await api.post('/events', { typeKey: 'task', visibility: 'private' });
      expect(response.statusCode).toBe(201);
      const body = json(response);
      expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(body.typeKey).toBe('task');
      expect(body.visibility).toBe('private');
      expect(body.parentId).toBeNull();
      expect(body.ownerId).toBe(USER_1_ID);
      expect(body.state).toBe('active');
    });

    it('creates a child event with parent reference', async () => {
      const parent = json(await api.post('/events', { typeKey: 'project', visibility: 'public' }));
      const response = await api.post('/events', { parentId: parent.id, typeKey: 'task', visibility: 'private' });
      expect(response.statusCode).toBe(201);
      const body = json(response);
      expect(body.parentId).toBe(parent.id);
      expect(body.typeKey).toBe('task');
    });

    it('rejects creating child for non-existent parent', async () => {
      const response = await api.post('/events', { parentId: '00000000-0000-0000-0000-000000000000', typeKey: 'task' });
      expect(response.statusCode).toBe(404);
      expect(json(response).error).toBe('not_found');
    });

    it('rejects creating child for soft-deleted parent', async () => {
      const parent = json(await api.post('/events', { typeKey: 'project' }));
      await api.delete(`/events/${parent.id}`);
      const response = await api.post('/events', { parentId: parent.id, typeKey: 'task' });
      expect(response.statusCode).toBe(409);
      expect(json(response).error).toBe('conflict');
    });

    it('rejects creating child for parent owned by another user', async () => {
      const api2 = makeRequest(USER_2_ID);
      const parent = json(await api2.post('/events', { typeKey: 'project' }));
      const response = await api.post('/events', { parentId: parent.id, typeKey: 'task' });
      expect(response.statusCode).toBe(403);
      expect(json(response).error).toBe('forbidden');
    });

    it('reads a single event', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      const response = await api.get(`/events/${event.id}`);
      expect(response.statusCode).toBe(200);
      expect(json(response).id).toBe(event.id);
    });

    it('reads a public event as another user', async () => {
      const event = json(await api.post('/events', { typeKey: 'task', visibility: 'public' }));
      const response = await makeRequest(USER_2_ID).get(`/events/${event.id}`);
      expect(response.statusCode).toBe(200);
    });

    it('rejects reading a private event as another user', async () => {
      const event = json(await api.post('/events', { typeKey: 'task', visibility: 'private' }));
      const response = await makeRequest(USER_2_ID).get(`/events/${event.id}`);
      expect(response.statusCode).toBe(404);
    });

    it('lists the children of a parent', async () => {
      const parent = json(await api.post('/events', { typeKey: 'project' }));
      await api.post('/events', { parentId: parent.id, typeKey: 'task1' });
      await api.post('/events', { parentId: parent.id, typeKey: 'task2' });
      await api.post('/events', { parentId: parent.id, typeKey: 'task3' });

      const response = await api.get(`/events/${parent.id}/children`);
      expect(response.statusCode).toBe(200);
      const body = json(response);
      expect(body).toHaveLength(3);
      expect(body.map((event: any) => event.typeKey)).toEqual(expect.arrayContaining(['task1', 'task2', 'task3']));
    });

    it('lists root events, including public ones from other users', async () => {
      await api.post('/events', { typeKey: 'project1' });
      await api.post('/events', { typeKey: 'project2' });
      await makeRequest(USER_2_ID).post('/events', { typeKey: 'public-root', visibility: 'public' });
      await makeRequest(USER_2_ID).post('/events', { typeKey: 'private-root', visibility: 'private' });

      const response = await api.get('/events');
      expect(response.statusCode).toBe(200);
      const body = json(response);
      expect(body.map((event: any) => event.typeKey).sort()).toEqual(['project1', 'project2', 'public-root']);
    });

    it('paginates root events with a cursor', async () => {
      for (const typeKey of ['root1', 'root2', 'root3']) await api.post('/events', { typeKey });

      const first = await api.get('/events?limit=2');
      expect(first.statusCode).toBe(200);
      expect(json(first)).toHaveLength(2);
      const cursor = first.headers['x-next-cursor'];
      expect(typeof cursor).toBe('string');

      const second = await api.get(`/events?limit=2&cursor=${encodeURIComponent(String(cursor))}`);
      expect(second.statusCode).toBe(200);
      expect(json(second)).toHaveLength(1);
      expect(second.headers['x-next-cursor']).toBeUndefined();

      const all = [...json(first), ...json(second)].map((event: any) => event.id);
      expect(new Set(all).size).toBe(3);
    });

    it('rejects a damaged cursor', async () => {
      const response = await api.get('/events?cursor=not-a-cursor');
      expect(response.statusCode).toBe(400);
      expect(json(response).error).toBe('invalid_request');
    });

    it('updates an event', async () => {
      const event = json(await api.post('/events', { typeKey: 'task', visibility: 'private' }));
      const response = await api.patch(`/events/${event.id}`, { typeKey: 'bug', visibility: 'public' });
      expect(response.statusCode).toBe(200);
      expect(json(response).typeKey).toBe('bug');
      expect(json(response).visibility).toBe('public');
    });

    it('rejects updating an event owned by another user', async () => {
      const event = json(await makeRequest(USER_2_ID).post('/events', { typeKey: 'task' }));
      const response = await api.patch(`/events/${event.id}`, { typeKey: 'bug' });
      expect(response.statusCode).toBe(404);
    });

    it('soft-deletes an event', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      expect((await api.delete(`/events/${event.id}`)).statusCode).toBe(200);
      expect((await api.get(`/events/${event.id}`)).statusCode).toBe(404);
    });

    it('cascades soft-delete to children', async () => {
      const parent = json(await api.post('/events', { typeKey: 'project' }));
      const child = json(await api.post('/events', { parentId: parent.id, typeKey: 'task' }));
      const grandchild = json(await api.post('/events', { parentId: child.id, typeKey: 'subtask' }));

      await api.delete(`/events/${parent.id}`);

      expect((await api.get(`/events/${parent.id}`)).statusCode).toBe(404);
      expect((await api.get(`/events/${child.id}`)).statusCode).toBe(404);
      expect((await api.get(`/events/${grandchild.id}`)).statusCode).toBe(404);
    });

    it('archives an event', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      const response = await api.patch(`/events/${event.id}`, { state: 'archived' });
      expect(response.statusCode).toBe(200);
      expect(json(response).state).toBe('archived');
    });
  });

  describe('Hierarchy Operations', () => {
    let api: ReturnType<typeof makeRequest>;

    beforeEach(() => {
      api = makeRequest(USER_1_ID);
    });

    it('builds subtree with depth limit', async () => {
      let currentId: string | null = null;
      let rootId = '';
      for (let i = 0; i < 5; i++) {
        const created: string = json(await api.post('/events', { parentId: currentId, typeKey: `level${i}` })).id;
        currentId = created;
        if (i === 0) rootId = created;
      }

      const response = await api.get(`/events/${rootId}/subtree?maxDepth=2`);
      expect(response.statusCode).toBe(200);
      const body = json(response);
      expect(body).toHaveLength(3);
      expect(body.map((node: any) => [node.typeKey, node.depth])).toEqual([['level0', 0], ['level1', 1], ['level2', 2]]);
    });

    it('builds subtree with node limit', async () => {
      const parent = json(await api.post('/events', { typeKey: 'parent' }));
      for (let i = 0; i < 10; i++) await api.post('/events', { parentId: parent.id, typeKey: `child${i}` });

      const response = await api.get(`/events/${parent.id}/subtree?maxNodes=5`);
      expect(response.statusCode).toBe(200);
      expect(json(response)).toHaveLength(5);
    });

    it('prevents reading the subtree of a soft-deleted root', async () => {
      const parent = json(await api.post('/events', { typeKey: 'project' }));
      await api.delete(`/events/${parent.id}`);
      expect((await api.get(`/events/${parent.id}/subtree`)).statusCode).toBe(404);
    });

    it('prevents reading a subtree across the user boundary', async () => {
      const parent = json(await makeRequest(USER_2_ID).post('/events', { typeKey: 'project' }));
      const childResp = await api.post('/events', { parentId: parent.id, typeKey: 'task' });
      expect(childResp.statusCode).toBe(403);
      const readResp = await api.get(`/events/${parent.id}/subtree`);
      expect(readResp.statusCode).toBe(404);
    });

    it('returns an empty child list for another user\'s private parent', async () => {
      const parent = json(await api.post('/events', { typeKey: 'project' }));
      const response = await makeRequest(USER_2_ID).get(`/events/${parent.id}/children`);
      expect(response.statusCode).toBe(200);
      expect(json(response)).toEqual([]);
    });
  });

  describe('Soft-Delete Cascade Verification', () => {
    let api: ReturnType<typeof makeRequest>;

    beforeEach(() => {
      api = makeRequest(USER_1_ID);
    });

    it('cascades to fields when an event is soft-deleted', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      expect((await api.post(`/events/${event.id}/fields`, { fieldKey: 'title', datatypeVersionId: textVersionId })).statusCode).toBe(201);

      await api.delete(`/events/${event.id}`);

      const response = await api.get(`/events/${event.id}/fields`);
      expect(response.statusCode).toBe(200);
      expect(json(response)).toHaveLength(0);
    });

    it('clears a field value', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      const field = json(await api.post(`/events/${event.id}/fields`, { fieldKey: 'title', datatypeVersionId: textVersionId, value: 'Test Value' }));
      expect(field.hasValue).toBe(true);
      expect(field.value).toBe('Test Value');

      expect((await api.delete(`/fields/${field.id}/value`)).statusCode).toBe(200);

      const updated = json(await api.get(`/fields/${field.id}`));
      expect(updated.hasValue).toBe(false);
      expect(updated.value).toBeNull();
    });

    it('cascades to layouts when an event is soft-deleted', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      const field = json(await api.post(`/events/${event.id}/fields`, { fieldKey: 'title', datatypeVersionId: textVersionId }));

      const layoutResp = await api.put(`/events/${event.id}/layout`, { items: [{ eventFieldId: field.id, slot: 'header', x: 0, y: 0 }] });
      expect(layoutResp.statusCode).toBe(200);

      await api.delete(`/events/${event.id}`);

      const response = await api.get(`/events/${event.id}/layout`);
      expect(response.statusCode).toBe(200);
      expect(json(response).items).toEqual([]);
    });
  });

  describe('Field surface', () => {
    let api: ReturnType<typeof makeRequest>;

    beforeEach(() => {
      api = makeRequest(USER_1_ID);
    });

    it('round-trips a field: create, read, patch, set value, delete', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));

      const created = await api.post(`/events/${event.id}/fields`, { fieldKey: 'title', datatypeVersionId: textVersionId, label: 'Title', value: 'Ketchup' });
      expect(created.statusCode).toBe(201);
      const field = json(created);
      expect(field.value).toBe('Ketchup');

      const read = await api.get(`/fields/${field.id}`);
      expect(read.statusCode).toBe(200);
      expect(json(read).fieldKey).toBe('title');

      const patched = await api.patch(`/fields/${field.id}`, { label: 'Name', position: 2 });
      expect(patched.statusCode).toBe(200);
      expect(json(patched).label).toBe('Name');
      expect(json(patched).position).toBe(2);
      expect(json(patched).value).toBe('Ketchup');

      expect((await api.put(`/fields/${field.id}/value`, { value: 'Heinz' })).statusCode).toBe(200);
      expect(json(await api.get(`/fields/${field.id}`)).value).toBe('Heinz');

      expect((await api.delete(`/fields/${field.id}`)).statusCode).toBe(200);
      expect((await api.get(`/fields/${field.id}`)).statusCode).toBe(404);
    });

    it('list fields is ordered and paginated', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      for (const [fieldKey, position] of [['c', 0], ['a', 0], ['b', 1]] as const) {
        await api.post(`/events/${event.id}/fields`, { fieldKey, datatypeVersionId: textVersionId, position });
      }

      const first = await api.get(`/events/${event.id}/fields?limit=2`);
      expect(first.statusCode).toBe(200);
      expect(json(first).map((field: any) => field.fieldKey)).toEqual(['a', 'c']);
      const cursor = first.headers['x-next-cursor'];
      expect(typeof cursor).toBe('string');

      const second = await api.get(`/events/${event.id}/fields?limit=2&cursor=${encodeURIComponent(String(cursor))}`);
      expect(json(second).map((field: any) => field.fieldKey)).toEqual(['b']);
      expect(second.headers['x-next-cursor']).toBeUndefined();
    });

    it('rejects a patch that loosens the datatype defaults', async () => {
      const family = json(await api.post('/datatypes', { key: `bounded-${Date.now()}`, displayName: 'Bounded', baseKind: 'number', defaultConstraints: { min: 10 } }));
      const event = json(await api.post('/events', { typeKey: 'task' }));
      const field = json(await api.post(`/events/${event.id}/fields`, { fieldKey: 'amount', datatypeVersionId: family.versions[0].id, value: 20 }));

      const response = await api.patch(`/fields/${field.id}`, { constraintOverrides: { min: 1 } });
      expect(response.statusCode).toBe(422);
      expect(json(response).error).toBe('validation_error');
    });

    it('rejects a patch that breaks the stored value', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      const field = json(await api.post(`/events/${event.id}/fields`, { fieldKey: 'title', datatypeVersionId: textVersionId, value: 'short' }));

      const response = await api.patch(`/fields/${field.id}`, { constraintOverrides: { minLength: 10 } });
      expect(response.statusCode).toBe(422);
    });

    it('rejects an empty patch', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      const field = json(await api.post(`/events/${event.id}/fields`, { fieldKey: 'title', datatypeVersionId: textVersionId }));
      expect((await api.patch(`/fields/${field.id}`, {})).statusCode).toBe(400);
    });
  });

  describe('Layouts', () => {
    let api: ReturnType<typeof makeRequest>;

    beforeEach(() => {
      api = makeRequest(USER_1_ID);
    });

    it('replaces and reads a layout', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      const first = json(await api.post(`/events/${event.id}/fields`, { fieldKey: 'title', datatypeVersionId: textVersionId }));
      const second = json(await api.post(`/events/${event.id}/fields`, { fieldKey: 'amount', datatypeVersionId: numberVersionId }));

      const replaced = await api.put(`/events/${event.id}/layout`, {
        items: [
          { eventFieldId: first.id, slot: 'header', x: 0, y: 0 },
          { eventFieldId: second.id, slot: 'body', x: 1, y: 0, zIndex: 2 },
        ],
      });
      expect(replaced.statusCode).toBe(200);
      expect(json(replaced).items).toHaveLength(2);

      const read = await api.get(`/events/${event.id}/layout`);
      expect(read.statusCode).toBe(200);
      expect(json(read).items.map((item: any) => item.slot).sort()).toEqual(['body', 'header']);
    });

    it('rejects two fields in one cell', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      const first = json(await api.post(`/events/${event.id}/fields`, { fieldKey: 'title', datatypeVersionId: textVersionId }));
      const second = json(await api.post(`/events/${event.id}/fields`, { fieldKey: 'amount', datatypeVersionId: numberVersionId }));

      const response = await api.put(`/events/${event.id}/layout`, {
        items: [
          { eventFieldId: first.id, slot: 'header', x: 0, y: 0 },
          { eventFieldId: second.id, slot: 'header', x: 0, y: 0 },
        ],
      });
      expect(response.statusCode).toBe(409);
      expect(json(response).error).toBe('conflict');
    });

    it('rejects placing one field twice', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      const field = json(await api.post(`/events/${event.id}/fields`, { fieldKey: 'title', datatypeVersionId: textVersionId }));

      const response = await api.put(`/events/${event.id}/layout`, {
        items: [
          { eventFieldId: field.id, slot: 'body', x: 0, y: 0 },
          { eventFieldId: field.id, slot: 'body', x: 1, y: 0 },
        ],
      });
      expect(response.statusCode).toBe(409);
    });

    it('rejects a layout for another user\'s event', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      const response = await makeRequest(USER_2_ID).put(`/events/${event.id}/layout`, { items: [] });
      expect(response.statusCode).toBe(403);
    });
  });

  describe('Restore Subtree', () => {
    let api: ReturnType<typeof makeRequest>;

    beforeEach(() => {
      api = makeRequest(USER_1_ID);
    });

    it('restores an event and its descendants', async () => {
      const parent = json(await api.post('/events', { typeKey: 'project' }));
      const child = json(await api.post('/events', { parentId: parent.id, typeKey: 'task' }));
      await api.delete(`/events/${parent.id}`);

      const response = await api.post(`/events/${parent.id}/restore`);
      expect(response.statusCode).toBe(200);
      expect(json(response)).toEqual({ ok: true, restored: 2 });
      expect((await api.get(`/events/${parent.id}`)).statusCode).toBe(200);
      expect((await api.get(`/events/${child.id}`)).statusCode).toBe(200);
    });

    it('keeps a descendant that was deleted earlier deleted', async () => {
      const parent = json(await api.post('/events', { typeKey: 'project' }));
      const child = json(await api.post('/events', { parentId: parent.id, typeKey: 'task' }));
      await api.delete(`/events/${child.id}`);
      await api.delete(`/events/${parent.id}`);

      const response = await api.post(`/events/${parent.id}/restore`);
      expect(json(response).restored).toBe(1);
      expect((await api.get(`/events/${parent.id}`)).statusCode).toBe(200);
      expect((await api.get(`/events/${child.id}`)).statusCode).toBe(404);
    });

    it('rejects restoring an event that is not soft-deleted', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      expect((await api.post(`/events/${event.id}/restore`)).statusCode).toBe(409);
    });

    it('rejects restoring a child while its parent is still deleted', async () => {
      const parent = json(await api.post('/events', { typeKey: 'project' }));
      const child = json(await api.post('/events', { parentId: parent.id, typeKey: 'task' }));
      await api.delete(`/events/${parent.id}`);
      expect((await api.post(`/events/${child.id}/restore`)).statusCode).toBe(409);
    });

    it('rejects restoring another user\'s event', async () => {
      const event = json(await api.post('/events', { typeKey: 'task' }));
      await api.delete(`/events/${event.id}`);
      expect((await makeRequest(USER_2_ID).post(`/events/${event.id}/restore`)).statusCode).toBe(403);
    });
  });

  describe('Owner Isolation Tests', () => {
    let api1: ReturnType<typeof makeRequest>;
    let api2: ReturnType<typeof makeRequest>;

    beforeEach(() => {
      api1 = makeRequest(USER_1_ID);
      api2 = makeRequest(USER_2_ID);
    });

    it('user cannot read another user\'s event', async () => {
      const event = json(await api1.post('/events', { typeKey: 'task' }));
      expect((await api2.get(`/events/${event.id}`)).statusCode).toBe(404);
    });

    it('user cannot update another user\'s event', async () => {
      const event = json(await api1.post('/events', { typeKey: 'task' }));
      expect((await api2.patch(`/events/${event.id}`, { typeKey: 'updated' })).statusCode).toBe(404);
    });

    it('user cannot delete another user\'s event', async () => {
      const event = json(await api1.post('/events', { typeKey: 'task' }));
      expect((await api2.delete(`/events/${event.id}`)).statusCode).toBe(403);
    });

    it('user cannot create a field for another user\'s event', async () => {
      const event = json(await api1.post('/events', { typeKey: 'task' }));
      expect((await api2.post(`/events/${event.id}/fields`, { fieldKey: 'title', datatypeVersionId: textVersionId })).statusCode).toBe(403);
    });

    it('user cannot set a field value on another user\'s event', async () => {
      const event = json(await api1.post('/events', { typeKey: 'task' }));
      const field = json(await api1.post(`/events/${event.id}/fields`, { fieldKey: 'title', datatypeVersionId: textVersionId }));
      expect((await api2.put(`/fields/${field.id}/value`, { value: 'test' })).statusCode).toBe(403);
    });

    it('user cannot patch or delete another user\'s field', async () => {
      const event = json(await api1.post('/events', { typeKey: 'task' }));
      const field = json(await api1.post(`/events/${event.id}/fields`, { fieldKey: 'title', datatypeVersionId: textVersionId }));
      expect((await api2.patch(`/fields/${field.id}`, { label: 'mine' })).statusCode).toBe(403);
      expect((await api2.delete(`/fields/${field.id}`)).statusCode).toBe(403);
    });
  });

  describe('Datatypes', () => {
    let api: ReturnType<typeof makeRequest>;
    let key: string;

    beforeEach(() => {
      api = makeRequest(USER_1_ID);
      key = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    });

    it('creates versions without a numbering conflict', async () => {
      const family = json(await api.post('/datatypes', { key, displayName: 'Custom Type', baseKind: 'text' }));
      expect(family.versions[0].version).toBe(1);

      expect((await api.post(`/datatypes/${family.id}/versions`, { definition: { baseKind: 'text' }, defaultConstraints: { required: true } })).statusCode).toBe(201);
      const second = await api.post(`/datatypes/${family.id}/versions`, { definition: { baseKind: 'text' }, defaultConstraints: { required: true } });
      expect(second.statusCode).toBe(201);
      expect(json(second).version).toBe(3);

      const versions = await api.get(`/datatypes/${family.id}/versions`);
      expect(json(versions).map((version: any) => version.version)).toEqual([1, 2, 3]);
    });

    it('rejects a datatype key collision', async () => {
      expect((await api.post('/datatypes', { key, displayName: 'First', baseKind: 'text' })).statusCode).toBe(201);
      const second = await api.post('/datatypes', { key, displayName: 'Second', baseKind: 'text' });
      expect(second.statusCode).toBe(409);
      expect(json(second).error).toBe('conflict');
    });

    it('retires a family and hides it from the list', async () => {
      const family = json(await api.post('/datatypes', { key, displayName: 'Retirable', baseKind: 'text' }));

      const retired = await api.post(`/datatypes/${family.id}/retire`);
      expect(retired.statusCode).toBe(200);
      expect(json(retired).retiredAt).toBeTruthy();

      const list = json(await api.get('/datatypes'));
      expect(list.map((item: any) => item.id)).not.toContain(family.id);

      expect((await api.post(`/datatypes/${family.id}/retire`)).statusCode).toBe(409);
    });

    it('lets only the creator or an admin retire a family', async () => {
      const family = json(await api.post('/datatypes', { key, displayName: 'Owned', baseKind: 'text' }));
      expect((await makeRequest(USER_2_ID).post(`/datatypes/${family.id}/retire`)).statusCode).toBe(403);
      expect((await api.post(`/datatypes/${family.id}/retire`)).statusCode).toBe(200);
    });
  });

  describe('Error Handling', () => {
    let api: ReturnType<typeof makeRequest>;

    beforeEach(() => {
      api = makeRequest(USER_1_ID);
    });

    it('returns 401 when unauthenticated', async () => {
      const response = await makeRequest().get('/events');
      expect(response.statusCode).toBe(401);
      expect(json(response).error).toBe('unauthorized');
    });

    it('returns 404 for a non-existent resource', async () => {
      const response = await api.get('/events/00000000-0000-0000-0000-000000000000');
      expect(response.statusCode).toBe(404);
      expect(json(response).error).toBe('not_found');
    });

    it('returns 400 for validation errors', async () => {
      const response = await api.post('/events', { typeKey: '' });
      expect(response.statusCode).toBe(400);
      expect(json(response).error).toBe('invalid_request');
    });
  });
});
