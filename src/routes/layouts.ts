import type { FastifyPluginAsync } from 'fastify';
import { requireUser } from '../auth/authorization.js';
import { getLayout, replaceLayout } from '../repositories/layouts.js';

const eventIdParams = { type: 'object', required: ['eventId'], properties: { eventId: { type: 'string', format: 'uuid' } } };
const layoutBody = {
  type: 'object',
  required: ['items'],
  additionalProperties: false,
  properties: {
    items: {
      type: 'array',
      maxItems: 500,
      items: {
        type: 'object',
        required: ['eventFieldId', 'slot', 'x', 'y'],
        additionalProperties: false,
        properties: {
          eventFieldId: { type: 'string', format: 'uuid' },
          slot: { type: 'string', enum: ['header', 'body', 'footer'] },
          x: { type: 'integer', minimum: 0 },
          y: { type: 'integer', minimum: 0 },
          zIndex: { type: 'integer' },
        },
      },
    },
  },
};

export const layoutRoutes: FastifyPluginAsync = async (app) => {
  app.get('/events/:eventId/layout', { preHandler: app.authenticate, schema: { params: eventIdParams } }, async (request) => {
    const user = requireUser(request.user);
    return getLayout((request.params as { eventId: string }).eventId, user.id);
  });
  app.put('/events/:eventId/layout', { preHandler: app.authenticate, schema: { params: eventIdParams, body: layoutBody } }, async (request) => {
    const user = requireUser(request.user);
    const body = request.body as { items: Array<{ eventFieldId: string; slot: string; x: number; y: number; zIndex?: number }> };
    return replaceLayout((request.params as { eventId: string }).eventId, user.id, body.items);
  });
};
