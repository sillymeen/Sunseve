import type { FastifyPluginAsync } from 'fastify';
import { requireUser, requireOwner } from '../auth/authorization.js';
import { config } from '../config.js';
import { DomainError } from '../domain/errors.js';
import { createEvent, findEvent, listChildren, softDeleteEvent, subtree, updateEvent } from '../repositories/events.js';

const idParams = { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } };
const eventBody = { type: 'object', required: ['typeKey'], additionalProperties: false, properties: { parentId: { type: ['string', 'null'], format: 'uuid' }, typeKey: { type: 'string', minLength: 1 }, visibility: { type: 'string', enum: ['private', 'public'] } } };

export const eventRoutes: FastifyPluginAsync = async (app) => {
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
  app.get('/events/:id/children', { preHandler: app.authenticate, schema: { params: idParams } }, async (request) => {
    const user = requireUser(request.user);
    return listChildren((request.params as { id: string }).id, user.id);
  });
  app.get('/events/:id/subtree', { preHandler: app.authenticate, schema: { params: idParams, querystring: { type: 'object', properties: { maxDepth: { type: 'integer', minimum: 0 }, maxNodes: { type: 'integer', minimum: 1 } } } } }, async (request) => {
    const user = requireUser(request.user);
    const query = request.query as { maxDepth?: number; maxNodes?: number };
    return subtree((request.params as { id: string }).id, user.id, Math.min(query.maxDepth ?? config.MAX_SUBTREE_DEPTH, config.MAX_SUBTREE_DEPTH), Math.min(query.maxNodes ?? config.MAX_SUBTREE_NODES, config.MAX_SUBTREE_NODES));
  });
  app.patch('/events/:id', { preHandler: app.authenticate, schema: { params: idParams, body: { ...eventBody, required: [], properties: { ...eventBody.properties, state: { type: 'string', enum: ['active', 'archived'] } } } } }, async (request) => {
    const user = requireUser(request.user);
    const id = (request.params as { id: string }).id;
    const existing = await findEvent(id, user.id, false);
    requireOwner(existing?.ownerId ?? '', user);
    return updateEvent(id, user.id, request.body as { typeKey?: string; visibility?: string; state?: string });
  });
  app.delete('/events/:id', { preHandler: app.authenticate, schema: { params: idParams } }, async (request) => {
    const user = requireUser(request.user);
    await softDeleteEvent((request.params as { id: string }).id, user.id);
    return { ok: true };
  });
};

