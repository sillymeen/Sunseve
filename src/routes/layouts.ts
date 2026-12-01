import type { FastifyPluginAsync } from 'fastify';
import { requireUser } from '../auth/authorization.js';
import { getLayout, replaceLayout } from '../repositories/layouts.js';

export const layoutRoutes: FastifyPluginAsync = async (app) => {
  app.get('/events/:eventId/layout', { preHandler: app.authenticate }, async (request) => {
    const user = requireUser(request.user);
    return getLayout((request.params as { eventId: string }).eventId, user.id);
  });
  app.put('/events/:eventId/layout', { preHandler: app.authenticate }, async (request) => {
    const user = requireUser(request.user);
    const body = request.body as { items: Array<{ eventFieldId: string; slot: string; x: number; y: number; zIndex?: number }> };
    return replaceLayout((request.params as { eventId: string }).eventId, user.id, body.items);
  });
};
