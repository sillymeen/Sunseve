import type { FastifyPluginAsync } from 'fastify';
import { requireUser } from '../auth/authorization.js';
import { createFamily, createVersion, listFamilies, listVersions } from '../repositories/datatypes.js';

export const datatypeRoutes: FastifyPluginAsync = async (app) => {
  app.get('/datatypes', { preHandler: app.authenticate }, async () => listFamilies());
  app.post('/datatypes', { preHandler: app.authenticate }, async (request, reply) => {
    const user = requireUser(request.user);
    const body = request.body as { key: string; displayName: string; baseKind: string; definition?: object; defaultConstraints?: object };
    return reply.code(201).send(await createFamily({ ...body, createdBy: user.id }));
  });
  app.get('/datatypes/:id/versions', { preHandler: app.authenticate }, async (request) => listVersions((request.params as { id: string }).id));
  app.post('/datatypes/:id/versions', { preHandler: app.authenticate }, async (request, reply) => {
    requireUser(request.user);
    const body = request.body as { definition: object; defaultConstraints?: object };
    return reply.code(201).send(await createVersion((request.params as { id: string }).id, body.definition, body.defaultConstraints ?? {}));
  });
};
