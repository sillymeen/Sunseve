import type { FastifyPluginAsync } from 'fastify';
import { requireUser, requireOwner } from '../auth/authorization.js';
import { config } from '../config.js';
import { DomainError, NotFoundError } from '../domain/errors.js';
import { pageQuerySchema, readPage, sendPage } from '../domain/pagination.js';
import { createEvent, findEvent, listChildren, restoreEvent, softDeleteEvent, subtree, updateEvent } from '../repositories/events.js';

const idParams = { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } };
const eventBody = { type: 'object', required: ['typeKey'], additionalProperties: false, properties: { parentId: { type: ['string', 'null'], format: 'uuid' }, typeKey: { type: 'string', minLength: 1 }, visibility: { type: 'string', enum: ['private', 'public'] } } };

export const eventRoutes: FastifyPluginAsync = async (app) => {
  app.get('/events', { preHandler: app.authenticate, schema: { querystring: pageQuerySchema } }, async (request, reply) => {
    const user = requireUser(request.user);
    return sendPage(reply, await listChildren(null, user.id, readPage(request.query as { limit?: number; cursor?: string })));
  });
  app.post('/events', { preHandler: app.authenticate, schema: { body: eventBody } }, async (request, reply) => {
    const user = requireUser(request.user);
    const body = request.body as { parentId?: string | null; typeKey: string; visibility?: string };
    const event = await createEvent({ ...body, ownerId: user.id });
    return reply.code(201).send(event);
  });
  app.get('/events/:id', { preHandler: app.authenticate, schema: { params: idParams } }, async (request) => {
    const user = requireUser(request.user);
    const event = await findEvent((request.params as { id: string }).id, user.id);
    if (!event) throw new DomainError('event not found', 404, 'not_found');
    return event;
  });
  app.get('/events/:id/children', { preHandler: app.authenticate, schema: { params: idParams, querystring: pageQuerySchema } }, async (request, reply) => {
    const user = requireUser(request.user);
    return sendPage(reply, await listChildren((request.params as { id: string }).id, user.id, readPage(request.query as { limit?: number; cursor?: string })));
  });
  app.get('/events/:id/subtree', { preHandler: app.authenticate, schema: { params: idParams, querystring: { type: 'object', properties: { maxDepth: { type: 'integer', minimum: 0 }, maxNodes: { type: 'integer', minimum: 1 } } } } }, async (request) => {
    const user = requireUser(request.user);
    const query = request.query as { maxDepth?: number; maxNodes?: number };
    const nodes = await subtree((request.params as { id: string }).id, user.id, Math.min(query.maxDepth ?? config.MAX_SUBTREE_DEPTH, config.MAX_SUBTREE_DEPTH), Math.min(query.maxNodes ?? config.MAX_SUBTREE_NODES, config.MAX_SUBTREE_NODES));
    // The root is always part of the result when it exists and is visible, so
    // an empty result means the root is missing, deleted, or hidden.
    if (nodes.length === 0) throw new NotFoundError('event not found');
    return nodes;
  });
  app.patch('/events/:id', { preHandler: app.authenticate, schema: { params: idParams, body: { ...eventBody, required: [], properties: { ...eventBody.properties, state: { type: 'string', enum: ['active', 'archived'] } } } } }, async (request) => {
    const user = requireUser(request.user);
    const id = (request.params as { id: string }).id;
    const existing = await findEvent(id, user.id, false);
    if (!existing) throw new NotFoundError('event not found');
    requireOwner(existing.ownerId, user);
    return updateEvent(id, user.id, request.body as { typeKey?: string; visibility?: string; state?: string });
  });
  app.delete('/events/:id', { preHandler: app.authenticate, schema: { params: idParams } }, async (request) => {
    const user = requireUser(request.user);
    await softDeleteEvent((request.params as { id: string }).id, user.id);
    return { ok: true };
  });
  app.post('/events/:id/restore', { preHandler: app.authenticate, schema: { params: idParams } }, async (request) => {
    const user = requireUser(request.user);
    const restored = await restoreEvent((request.params as { id: string }).id, user.id);
    return { ok: true, restored };
  });
};

