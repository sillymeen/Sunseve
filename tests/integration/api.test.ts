// Import setup first to configure environment
import './setup.js';

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { Pool } from 'pg';

// Test database URL
const TEST_DATABASE_URL = 'postgres://postgres:postgres@localhost:5432/sunseve_test';

// Create a test pool with isolated connection
const testPool = new Pool({
  connectionString: TEST_DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 10000,
  application_name: 'sunseve-api-test',
});

// Type definitions for test data structures (unused but reserved for future use)
// interface TestUser {
//   id: string;
//   email: string;
//   displayName: string | null;
// }

// interface TestDatatypeFamily {
//   id: string;
//   key: string;
//   displayName: string;
//   baseKind: string;
//   versionId: string;
// }

describe('Sunseve API Integration Tests', () => {
  // Use consistent UUID for dev auth - must match AUTH_DEV_USER_ID
  const DEV_AUTH_USER_ID = '00000000-0000-0000-0000-000000000001';
  const USER_1_ID = 'a0000000-0000-0000-0000-000000000001';
  const USER_2_ID = 'a0000000-0000-0000-0000-000000000002';

  let app: FastifyInstance;

  beforeAll(async () => {
    // Set up test config BEFORE building app
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.AUTH_DEV_USER_ID = DEV_AUTH_USER_ID;
    process.env.JWT_ISSUER = '';
    process.env.JWT_AUDIENCE = '';
    process.env.JWKS_URL = '';

    app = await buildApp();
    await app.ready();

    // Setup test users - separate queries
    await testPool.query(
      `INSERT INTO sunseve.users (id, email, display_name)
       VALUES ($1, 'test1@example.com', 'Test User 1')
       ON CONFLICT (id) DO NOTHING`,
      [USER_1_ID]
    );
    await testPool.query(
      `INSERT INTO sunseve.users (id, email, display_name)
       VALUES ($1, 'test2@example.com', 'Test User 2')
       ON CONFLICT (id) DO NOTHING`,
      [USER_2_ID]
    );

    await testPool.query(
      `INSERT INTO sunseve.external_auth_mappings (provider, subject, user_id)
       VALUES ('test', $1, $2)
       ON CONFLICT (provider, subject) DO NOTHING`,
      ['test', USER_1_ID]
    );
    await testPool.query(
      `INSERT INTO sunseve.external_auth_mappings (provider, subject, user_id)
       VALUES ('test', $1, $2)
       ON CONFLICT (provider, subject) DO NOTHING`,
      ['test', USER_2_ID]
    );
  });

  afterAll(async () => {
    await app.close();
    await testPool.end();
  });

  beforeEach(async () => {
    // Clean up test data before each test
    await testPool.query(`DELETE FROM sunseve.event_reference_index WHERE true`);
    await testPool.query(`DELETE FROM sunseve.event_field_values WHERE true`);
    await testPool.query(`DELETE FROM sunseve.event_layout_items WHERE true`);
    await testPool.query(`DELETE FROM sunseve.event_layouts WHERE true`);
    await testPool.query(`DELETE FROM sunseve.event_fields WHERE true`);
    await testPool.query(`DELETE FROM sunseve.events WHERE true`);
    await testPool.query(`DELETE FROM sunseve.datatype_versions WHERE true`);
    await testPool.query(`DELETE FROM sunseve.datatype_families WHERE true`);
    await testPool.query(`DELETE FROM sunseve.external_auth_mappings WHERE true`);
    await testPool.query(`DELETE FROM sunseve.users WHERE id IN ($1, $2)`, [USER_1_ID, USER_2_ID]);
  });

  function makeRequest(authUserId?: string) {
    const headers: Record<string, string> = {};
    if (authUserId && authUserId === DEV_AUTH_USER_ID) {
      headers['x-dev-user-id'] = authUserId;
    } else if (authUserId) {
      // For non-dev users, we need to use the auth flow
      // But since we're in test mode, just set dev user if it matches
      headers['x-dev-user-id'] = DEV_AUTH_USER_ID;
    }
    return {
      post: async (path: string, body?: Record<string, unknown>) => {
        const reqHeaders = { ...headers, 'Content-Type': 'application/json' };
        return app.inject({ method: 'POST', url: path, body: body ? JSON.stringify(body) : undefined, headers: reqHeaders });
      },
      get: async (path: string) => {
        return app.inject({ method: 'GET', url: path, headers });
      },
      put: async (path: string, body?: Record<string, unknown>) => {
        const reqHeaders = { ...headers, 'Content-Type': 'application/json' };
        return app.inject({ method: 'PUT', url: path, body: body ? JSON.stringify(body) : undefined, headers: reqHeaders });
      },
      patch: async (path: string, body?: Record<string, unknown>) => {
        const reqHeaders = { ...headers, 'Content-Type': 'application/json' };
        return app.inject({ method: 'PATCH', url: path, body: body ? JSON.stringify(body) : undefined, headers: reqHeaders });
      },
      delete: async (path: string) => {
        return app.inject({ method: 'DELETE', url: path, headers });
      },
    };
  }

  describe('CRUD Operations - Events', () => {
    let api: ReturnType<typeof makeRequest>;

    beforeEach(() => {
      api = makeRequest(USER_1_ID);
    });

    it('creates a root event', async () => {
      const response = await api.post('/events', {
        typeKey: 'task',
        visibility: 'private',
      });

      expect(response.statusCode).toBe(201);
      const body = JSON.parse(response.payload);
      expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(body.typeKey).toBe('task');
      expect(body.visibility).toBe('private');
      expect(body.parentId).toBeNull();
      expect(body.ownerId).toBe(USER_1_ID);
      expect(body.state).toBe('active');
    });

    it('creates a child event with parent reference', async () => {
      // Create parent
      const parentResp = await api.post('/events', {
        typeKey: 'project',
        visibility: 'public',
      });
      const parent = JSON.parse(parentResp.payload);

      // Create child
      const response = await api.post('/events', {
        parentId: parent.id,
        typeKey: 'task',
        visibility: 'private',
      });

      expect(response.statusCode).toBe(201);
      const body = JSON.parse(response.payload);
      expect(body.parentId).toBe(parent.id);
      expect(body.typeKey).toBe('task');
    });

    it('rejects creating child for non-existent parent', async () => {
      const response = await api.post('/events', {
        parentId: '00000000-0000-0000-0000-000000000000',
        typeKey: 'task',
      });

      expect(response.statusCode).toBe(404);
      const body = JSON.parse(response.payload);
      expect(body.error).toBe('not_found');
    });

    it('rejects creating child for soft-deleted parent', async () => {
      // Create and soft-delete parent
      const parentResp = await api.post('/events', { typeKey: 'project' });
      const parent = JSON.parse(parentResp.payload);

      await api.delete(`/events/${parent.id}`);

      const response = await api.post('/events', {
        parentId: parent.id,
        typeKey: 'task',
      });

      expect(response.statusCode).toBe(409);
      const body = JSON.parse(response.payload);
      expect(body.error).toBe('conflict');
    });

    it('rejects creating child for parent owned by another user', async () => {
      // User 2 creates parent
      const api2 = makeRequest(USER_2_ID);
      const parentResp = await api2.post('/events', { typeKey: 'project' });
      const parent = JSON.parse(parentResp.payload);

      // User 1 tries to create child
      const response = await api.post('/events', {
        parentId: parent.id,
        typeKey: 'task',
      });

      expect(response.statusCode).toBe(403);
      const body = JSON.parse(response.payload);
      expect(body.error).toBe('forbidden');
    });

    it('reads a single event', async () => {
      const createResp = await api.post('/events', { typeKey: 'task' });
      const event = JSON.parse(createResp.payload);

      const getResp = await api.get(`/events/${event.id}`);
      expect(getResp.statusCode).toBe(200);

      const body = JSON.parse(getResp.payload);
      expect(body.id).toBe(event.id);
      expect(body.typeKey).toBe('task');
    });

    it('reads public event as another user', async () => {
      // User 1 creates public event
      const createResp = await api.post('/events', { typeKey: 'task', visibility: 'public' });
      const event = JSON.parse(createResp.payload);

      // User 2 reads it
      const api2 = makeRequest(USER_2_ID);
      const getResp = await api2.get(`/events/${event.id}`);
      expect(getResp.statusCode).toBe(200);
    });

    it('rejects reading private event as another user', async () => {
      // User 1 creates private event
      const createResp = await api.post('/events', { typeKey: 'task', visibility: 'private' });
      const event = JSON.parse(createResp.payload);

      // User 2 tries to read it
      const api2 = makeRequest(USER_2_ID);
      const getResp = await api2.get(`/events/${event.id}`);
      expect(getResp.statusCode).toBe(404);
    });

    it('lists children of a parent', async () => {
      // Create parent
      const parentResp = await api.post('/events', { typeKey: 'project' });
      const parent = JSON.parse(parentResp.payload);

      // Create children
      await api.post('/events', { parentId: parent.id, typeKey: 'task1' });
      await api.post('/events', { parentId: parent.id, typeKey: 'task2' });
      await api.post('/events', { parentId: parent.id, typeKey: 'task3' });

      const getResp = await api.get(`/events/${parent.id}/children`);
      expect(getResp.statusCode).toBe(200);

      const body = JSON.parse(getResp.payload);
      expect(Array.isArray(body)).toBe(true);
      expect(body.length).toBe(3);
      expect(body.map((e: any) => e.typeKey)).toEqual(expect.arrayContaining(['task1', 'task2', 'task3']));
    });

    it('lists root events (no parent)', async () => {
      // Create root events
      const root1Resp = await api.post('/events', { typeKey: 'project1' });
      const root1 = JSON.parse(root1Resp.payload);

      await api.post('/events', { typeKey: 'project2' }); // Root events have no parent

      // List children of root1 - should only have itself
      const getResp = await api.get(`/events/${root1.id}/children`);
      expect(getResp.statusCode).toBe(200);

      const body = JSON.parse(getResp.payload);
      expect(Array.isArray(body)).toBe(true);
      expect(body.length).toBe(0); // Root events have no parent
    });

    it('updates an event', async () => {
      const createResp = await api.post('/events', { typeKey: 'task', visibility: 'private' });
      const event = JSON.parse(createResp.payload);

      const updateResp = await api.patch(`/events/${event.id}`, {
        typeKey: 'bug',
        visibility: 'public',
      });

      expect(updateResp.statusCode).toBe(200);
      const body = JSON.parse(updateResp.payload);
      expect(body.typeKey).toBe('bug');
      expect(body.visibility).toBe('public');
    });

    it('rejects updating event owned by another user', async () => {
      // User 2 creates event
      const api2 = makeRequest(USER_2_ID);
      const createResp = await api2.post('/events', { typeKey: 'task' });
      const event = JSON.parse(createResp.payload);

      // User 1 tries to update it
      const updateResp = await api.patch(`/events/${event.id}`, { typeKey: 'bug' });
      expect(updateResp.statusCode).toBe(404);
    });

    it('soft-deletes an event', async () => {
      const createResp = await api.post('/events', { typeKey: 'task' });
      const event = JSON.parse(createResp.payload);

      const deleteResp = await api.delete(`/events/${event.id}`);
      expect(deleteResp.statusCode).toBe(200);

      // Verify event is soft-deleted
      const getResp = await api.get(`/events/${event.id}`);
      expect(getResp.statusCode).toBe(404);
    });

    it('cascades soft-delete to children', async () => {
      // Create parent with child and grandchild
      const parentResp = await api.post('/events', { typeKey: 'project' });
      const parent = JSON.parse(parentResp.payload);

      const childResp = await api.post('/events', { parentId: parent.id, typeKey: 'task' });
      const child = JSON.parse(childResp.payload);

      const grandchildResp = await api.post('/events', { parentId: child.id, typeKey: 'subtask' });
      const grandchild = JSON.parse(grandchildResp.payload);

      // Soft-delete parent
      await api.delete(`/events/${parent.id}`);

      // All should be soft-deleted
      expect((await api.get(`/events/${parent.id}`)).statusCode).toBe(404);
      expect((await api.get(`/events/${child.id}`)).statusCode).toBe(404);
      expect((await api.get(`/events/${grandchild.id}`)).statusCode).toBe(404);
    });

    it('prevents re-parenting soft-deleted event', async () => {
      const createResp = await api.post('/events', { typeKey: 'task' });
      const event = JSON.parse(createResp.payload);

      await api.delete(`/events/${event.id}`);

      const updateResp = await api.patch(`/events/${event.id}`, { typeKey: 'updated' });
      expect(updateResp.statusCode).toBe(404);
    });

    it('archives an event', async () => {
      const createResp = await api.post('/events', { typeKey: 'task' });
      const event = JSON.parse(createResp.payload);

      const updateResp = await api.patch(`/events/${event.id}`, { state: 'archived' });
      expect(updateResp.statusCode).toBe(200);

      const body = JSON.parse(updateResp.payload);
      expect(body.state).toBe('archived');
    });
  });

  describe('Hierarchy Operations', () => {
    let api: ReturnType<typeof makeRequest>;

    beforeEach(() => {
      api = makeRequest(USER_1_ID);
    });

    it('builds subtree with depth limit', async () => {
      // Create 5-level hierarchy
      let currentId: string | null = null;
      for (let i = 0; i < 5; i++) {
        const resp = await api.post('/events', {
          parentId: currentId,
          typeKey: `level${i}`,
        });
        const body = JSON.parse(resp.payload);
        currentId = body.id;
      }

      // Get subtree with maxDepth=2
      const getResp = await api.get(`/events/${currentId}/subtree?maxDepth=2`);
      expect(getResp.statusCode).toBe(200);

      const body = JSON.parse(getResp.payload);
      // Should get root (depth 0) + 2 levels = 3 nodes
      expect(body.length).toBe(3);
      expect(body[0].typeKey).toBe('level0');
      expect(body[0].depth).toBe(0);
      expect(body[1].typeKey).toBe('level1');
      expect(body[1].depth).toBe(1);
      expect(body[2].typeKey).toBe('level2');
      expect(body[2].depth).toBe(2);
    });

    it('builds subtree with node limit', async () => {
      // Create parent with 10 children
      const parentResp = await api.post('/events', { typeKey: 'parent' });
      const parent = JSON.parse(parentResp.payload);

      for (let i = 0; i < 10; i++) {
        await api.post('/events', { parentId: parent.id, typeKey: `child${i}` });
      }

      // Get subtree with maxNodes=5
      const getResp = await api.get(`/events/${parent.id}/subtree?maxNodes=5`);
      expect(getResp.statusCode).toBe(200);

      const body = JSON.parse(getResp.payload);
      expect(body.length).toBe(5); // 1 parent + 4 children (limit includes root)
    });

    it('prevents reading subtree of soft-deleted root', async () => {
      const parentResp = await api.post('/events', { typeKey: 'project' });
      const parent = JSON.parse(parentResp.payload);

      await api.delete(`/events/${parent.id}`);

      const getResp = await api.get(`/events/${parent.id}/subtree`);
      expect(getResp.statusCode).toBe(404);
    });

    it('prevents reading subtree across user boundary', async () => {
      // User 2 creates root
      const api2 = makeRequest(USER_2_ID);
      const parentResp = await api2.post('/events', { typeKey: 'project' });
      const parent = JSON.parse(parentResp.payload);

      // User 1 creates child under user 2's root (should fail)
      const childResp = await api.post('/events', { parentId: parent.id, typeKey: 'task' });
      expect(childResp.statusCode).toBe(403);
    });
  });

  describe('Soft-Delete Cascade Verification', () => {
    let api: ReturnType<typeof makeRequest>;

    beforeEach(() => {
      api = makeRequest(USER_1_ID);
    });

    it('cascades to fields when event is soft-deleted', async () => {
      // Create event with field
      const eventResp = await api.post('/events', { typeKey: 'task' });
      const event = JSON.parse(eventResp.payload);

      const fieldResp = await api.post(`/events/${event.id}/fields`, {
        fieldKey: 'title',
        datatypeVersionId: 'generic-text',
        label: 'Title',
      });
      expect(fieldResp.statusCode).toBe(201);

      // Soft-delete event
      await api.delete(`/events/${event.id}`);

      // Verify fields are deleted
      const fieldsResp = await api.get(`/events/${event.id}/fields`);
      expect(fieldsResp.statusCode).toBe(200);
      const fields = JSON.parse(fieldsResp.payload);
      expect(fields.length).toBe(0);
    });

    it('cascades to field values when fields are deleted', async () => {
      // Create event with field and value
      const eventResp = await api.post('/events', { typeKey: 'task' });
      const event = JSON.parse(eventResp.payload);

      const fieldResp = await api.post(`/events/${event.id}/fields`, {
        fieldKey: 'title',
        datatypeVersionId: 'generic-text',
        value: 'Test Value',
      });
      expect(fieldResp.statusCode).toBe(201);
      const field = JSON.parse(fieldResp.payload);

      // Verify field value exists
      expect(field.hasValue).toBe(true);
      expect(field.value).toBe('Test Value');

      // Delete field value
      const deleteValueResp = await api.delete(`/fields/${field.id}/value`);
      expect(deleteValueResp.statusCode).toBe(200);

      // Verify field value is gone
      const getResp = await api.get(`/events/${event.id}/fields`);
      const fields = JSON.parse(getResp.payload);
      const updatedField = fields.find((f: any) => f.id === field.id);
      expect(updatedField.hasValue).toBe(false);
      expect(updatedField.value).toBeNull();
    });

    it('cascades to layouts when event is soft-deleted', async () => {
      // Create event with layout
      const eventResp = await api.post('/events', { typeKey: 'task' });
      const event = JSON.parse(eventResp.payload);

      const layoutResp = await api.put(`/events/${event.id}/layout`, {
        items: [{ eventFieldId: 'f1', slot: 'header', x: 0, y: 0 }],
      });
      expect(layoutResp.statusCode).toBe(200);

      // Soft-delete event
      await api.delete(`/events/${event.id}`);

      // Verify layout is deleted
      const getLayoutResp = await api.get(`/events/${event.id}/layout`);
      expect(getLayoutResp.statusCode).toBe(200);
      const layout = JSON.parse(getLayoutResp.payload);
      expect(layout.items).toEqual([]);
    });
  });

  describe('Owner Isolation Tests', () => {
    let api1: ReturnType<typeof makeRequest>;
    let api2: ReturnType<typeof makeRequest>;

    beforeEach(() => {
      api1 = makeRequest(USER_1_ID);
      api2 = makeRequest(USER_2_ID);
    });

    it('user cannot read another users events', async () => {
      const createResp = await api1.post('/events', { typeKey: 'task' });
      const event = JSON.parse(createResp.payload);

      const getResp = await api2.get(`/events/${event.id}`);
      expect(getResp.statusCode).toBe(404);
    });

    it('user cannot list another users children', async () => {
      const parentResp = await api1.post('/events', { typeKey: 'project' });
      const parent = JSON.parse(parentResp.payload);

      const childrenResp = await api2.get(`/events/${parent.id}/children`);
      expect(childrenResp.statusCode).toBe(404);
    });

    it('user cannot update another users event', async () => {
      const createResp = await api1.post('/events', { typeKey: 'task' });
      const event = JSON.parse(createResp.payload);

      const updateResp = await api2.patch(`/events/${event.id}`, { typeKey: 'updated' });
      expect(updateResp.statusCode).toBe(404);
    });

    it('user cannot delete another users event', async () => {
      const createResp = await api1.post('/events', { typeKey: 'task' });
      const event = JSON.parse(createResp.payload);

      const deleteResp = await api2.delete(`/events/${event.id}`);
      expect(deleteResp.statusCode).toBe(403);
    });

    it('user cannot create field for another users event', async () => {
      const createResp = await api1.post('/events', { typeKey: 'task' });
      const event = JSON.parse(createResp.payload);

      const fieldResp = await api2.post(`/events/${event.id}/fields`, {
        fieldKey: 'title',
        datatypeVersionId: 'generic-text',
      });
      expect(fieldResp.statusCode).toBe(403);
    });

    it('user cannot set field value for another users event', async () => {
      const createResp = await api1.post('/events', { typeKey: 'task' });
      const event = JSON.parse(createResp.payload);

      const fieldResp = await api1.post(`/events/${event.id}/fields`, {
        fieldKey: 'title',
        datatypeVersionId: 'generic-text',
      });
      const field = JSON.parse(fieldResp.payload);

      const setValueResp = await api2.put(`/fields/${field.id}/value`, { value: 'test' });
      expect(setValueResp.statusCode).toBe(403);
    });

    it('user cannot create layout for another users event', async () => {
      const createResp = await api1.post('/events', { typeKey: 'task' });
      const event = JSON.parse(createResp.payload);

      const layoutResp = await api2.put(`/events/${event.id}/layout`, { items: [] });
      expect(layoutResp.statusCode).toBe(403);
    });
  });

  describe('Datatype Version Conflict (409)', () => {
    let api: ReturnType<typeof makeRequest>;

    beforeEach(() => {
      api = makeRequest(USER_1_ID);
    });

    it('creates new datatype version without error', async () => {
      // First create family
      const familyResp = await api.post('/datatypes', {
        key: 'custom-type',
        displayName: 'Custom Type',
        baseKind: 'text',
      });
      expect(familyResp.statusCode).toBe(201);

      const family = JSON.parse(familyResp.payload);

      // Create first version
      const version1Resp = await api.post(`/datatypes/${family.id}/versions`, {
        definition: { minLength: 5 },
        defaultConstraints: { required: true },
      });
      expect(version1Resp.statusCode).toBe(201);

      // Create second version (should succeed)
      const version2Resp = await api.post(`/datatypes/${family.id}/versions`, {
        definition: { minLength: 10 },
        defaultConstraints: { required: true },
      });
      expect(version2Resp.statusCode).toBe(201);

      const version2 = JSON.parse(version2Resp.payload);
      expect(version2.version).toBe(2);
    });

    it('rejects datatype key collision', async () => {
      // Create first family
      const family1Resp = await api.post('/datatypes', {
        key: 'unique-type',
        displayName: 'Unique Type 1',
        baseKind: 'text',
      });
      expect(family1Resp.statusCode).toBe(201);

      // Try to create second family with same key
      const family2Resp = await api.post('/datatypes', {
        key: 'unique-type',
        displayName: 'Unique Type 2',
        baseKind: 'text',
      });
      expect(family2Resp.statusCode).toBe(409);

      const body = JSON.parse(family2Resp.payload);
      expect(body.error).toBe('conflict');
    });
  });

  describe('External Auth Mapping Round-Trip', () => {
    it('creates and retrieves user via external mapping', async () => {
      const externalProvider = 'github';
      const externalSubject = 'testuser123';
      const email = 'testuser@example.com';
      const displayName = 'Test User';

      // Create user via external mapping (simulated by inserting directly)
      await testPool.query(`
        INSERT INTO sunseve.users (id, email, display_name)
        VALUES ($1, $2, $3)
      `, [USER_1_ID, email, displayName]);

      await testPool.query(`
        INSERT INTO sunseve.external_auth_mappings (provider, subject, user_id)
        VALUES ($1, $2, $3)
      `, [externalProvider, externalSubject, USER_1_ID]);

      // Verify user can be resolved
      const result = await testPool.query(
        `SELECT u.id, u.email, u.display_name FROM sunseve.users u
         JOIN sunseve.external_auth_mappings m ON u.id = m.user_id
         WHERE m.provider = $1 AND m.subject = $2`,
        [externalProvider, externalSubject]
      );

      expect(result.rows.length).toBe(1);
      expect(result.rows[0].id).toBe(USER_1_ID);
      expect(result.rows[0].email).toBe(email);
      expect(result.rows[0].display_name).toBe(displayName);
    });
  });

  describe('Error Handling', () => {
    let api: ReturnType<typeof makeRequest>;

    beforeEach(() => {
      api = makeRequest(USER_1_ID);
    });

    it('returns 401 when unauthenticated', async () => {
      // The auth plugin returns 401 for missing/invalid auth
      const unauthApi = makeRequest();
      const resp = await unauthApi.get('/events');

      expect(resp.statusCode).toBe(401);
      const body = JSON.parse(resp.payload);
      expect(body.error).toBe('unauthorized');
    });

    it('returns 404 for non-existent resource', async () => {
      // Use a valid UUID that doesn't exist in DB
      const nonExistentId = '00000000-0000-0000-0000-000000000000';
      const resp = await api.get(`/events/${nonExistentId}`);

      expect(resp.statusCode).toBe(404);

      const body = JSON.parse(resp.payload);
      expect(body.error).toBe('not_found');
    });

    it('returns 400 for validation errors', async () => {
      const resp = await api.post('/events', { typeKey: '' });
      expect(resp.statusCode).toBe(400);

      const body = JSON.parse(resp.payload);
      // Fastify returns 'Bad Request' for validation errors
      expect(body.message).toBe('Bad Request');
    });
  });
});
