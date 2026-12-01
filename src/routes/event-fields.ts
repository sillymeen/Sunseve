import type { FastifyPluginAsync } from 'fastify';
import { requireUser } from '../auth/authorization.js';
import { createField, listFields, setFieldValue } from '../repositories/event-fields.js';

export const eventFieldRoutes: FastifyPluginAsync = async (app) => {
  app.get('/events/:eventId/fields', { preHandler: app.authenticate }, async (request) => {
    const user = requireUser(request.user);
    return listFields((request.params as { eventId: string }).eventId, user.id);
  });
  app.post('/events/:eventId/fields', { preHandler: app.authenticate }, async (request, reply) => {
    const user = requireUser(request.user);
    const body = request.body as { fieldKey: string; label?: string; datatypeVersionId: string; constraintOverrides?: unknown; position?: number; value?: any };
    return reply.code(201).send(await createField((request.params as { eventId: string }).eventId, user.id, body));
  });
  app.put('/fields/:id/value', { preHandler: app.authenticate }, async (request) => {
    const user = requireUser(request.user);
    const body = request.body as { value?: any };
    await setFieldValue((request.params as { id: string }).id, user.id, body.value);
    return { ok: true };
  });
  app.delete('/fields/:id/value', { preHandler: app.authenticate }, async (request) => {
    const user = requireUser(request.user);
    await setFieldValue((request.params as { id: string }).id, user.id, undefined);
    return { ok: true };
  });
};
