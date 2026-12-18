import type { FastifyPluginAsync } from 'fastify';
import { requireUser } from '../auth/authorization.js';
import { NotFoundError } from '../domain/errors.js';
import { pageQuerySchema, readPage, sendPage } from '../domain/pagination.js';
import { createField, deleteField, getField, listFields, setFieldValue, updateField } from '../repositories/event-fields.js';

const eventIdParams = { type: 'object', required: ['eventId'], properties: { eventId: { type: 'string', format: 'uuid' } } };
const fieldIdParams = { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } };
const createFieldBody = {
  type: 'object',
  required: ['fieldKey', 'datatypeVersionId'],
  additionalProperties: false,
  properties: {
    fieldKey: { type: 'string', minLength: 1, maxLength: 200, pattern: '\\S' },
    label: { type: ['string', 'null'], maxLength: 1000 },
    datatypeVersionId: { type: 'string', format: 'uuid' },
    constraintOverrides: { type: 'object' },
    position: { type: 'integer', minimum: 0 },
    value: {},
  },
};
// The datatype version cannot change. At least one editable property is required
// so an empty body does not count as a successful update.
const updateFieldBody = {
  type: 'object',
  minProperties: 1,
  additionalProperties: false,
  properties: {
    label: { type: ['string', 'null'], maxLength: 1000 },
    position: { type: 'integer', minimum: 0 },
    constraintOverrides: { type: 'object' },
  },
};
// `value` is required: an empty body must not silently clear the stored value.
const setValueBody = {
  type: 'object',
  required: ['value'],
  additionalProperties: false,
  properties: { value: {} },
};

export const eventFieldRoutes: FastifyPluginAsync = async (app) => {
  app.get('/events/:eventId/fields', { preHandler: app.authenticate, schema: { params: eventIdParams, querystring: pageQuerySchema } }, async (request, reply) => {
    const user = requireUser(request.user);
    return sendPage(reply, await listFields((request.params as { eventId: string }).eventId, user.id, readPage(request.query as { limit?: number; cursor?: string })));
  });
  app.post('/events/:eventId/fields', { preHandler: app.authenticate, schema: { params: eventIdParams, body: createFieldBody } }, async (request, reply) => {
    const user = requireUser(request.user);
    const body = request.body as { fieldKey: string; label?: string; datatypeVersionId: string; constraintOverrides?: unknown; position?: number; value?: any };
    return reply.code(201).send(await createField((request.params as { eventId: string }).eventId, user.id, body));
  });
  app.get('/fields/:id', { preHandler: app.authenticate, schema: { params: fieldIdParams } }, async (request) => {
    const user = requireUser(request.user);
    const field = await getField((request.params as { id: string }).id, user.id);
    if (!field) throw new NotFoundError('field not found');
    return field;
  });
  app.patch('/fields/:id', { preHandler: app.authenticate, schema: { params: fieldIdParams, body: updateFieldBody } }, async (request) => {
    const user = requireUser(request.user);
    const body = request.body as { label?: string | null; position?: number; constraintOverrides?: unknown };
    return updateField((request.params as { id: string }).id, user.id, body);
  });
  app.delete('/fields/:id', { preHandler: app.authenticate, schema: { params: fieldIdParams } }, async (request) => {
    const user = requireUser(request.user);
    await deleteField((request.params as { id: string }).id, user.id);
    return { ok: true };
  });
  app.put('/fields/:id/value', { preHandler: app.authenticate, schema: { params: fieldIdParams, body: setValueBody } }, async (request) => {
    const user = requireUser(request.user);
    const body = request.body as { value: any };
    await setFieldValue((request.params as { id: string }).id, user.id, body.value);
    return { ok: true };
  });
  app.delete('/fields/:id/value', { preHandler: app.authenticate, schema: { params: fieldIdParams } }, async (request) => {
    const user = requireUser(request.user);
    await setFieldValue((request.params as { id: string }).id, user.id, undefined);
    return { ok: true };
  });
};
