import type { FastifyPluginAsync } from 'fastify';
import { requireUser } from '../auth/authorization.js';
import { BASE_KINDS } from '../domain/types.js';
import { createFamily, createVersion, listFamilies, listVersions, retireFamily } from '../repositories/datatypes.js';

const idParams = { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } };
const baseKindEnum = { type: 'string', enum: [...BASE_KINDS] };
const familyBody = {
  type: 'object',
  required: ['key', 'displayName', 'baseKind'],
  additionalProperties: false,
  properties: {
    key: { type: 'string', minLength: 1, maxLength: 100 },
    displayName: { type: 'string', minLength: 1, maxLength: 200 },
    baseKind: baseKindEnum,
    definition: { type: 'object' },
    defaultConstraints: { type: 'object' },
  },
};
const versionBody = {
  type: 'object',
  required: ['definition'],
  additionalProperties: false,
  properties: {
    definition: { type: 'object', required: ['baseKind'], properties: { baseKind: baseKindEnum } },
    defaultConstraints: { type: 'object' },
  },
};

export const datatypeRoutes: FastifyPluginAsync = async (app) => {
  app.get('/datatypes', { preHandler: app.authenticate }, async () => listFamilies());
  app.post('/datatypes', { preHandler: app.authenticate, schema: { body: familyBody } }, async (request, reply) => {
    const user = requireUser(request.user);
    const body = request.body as { key: string; displayName: string; baseKind: string; definition?: object; defaultConstraints?: object };
    return reply.code(201).send(await createFamily({ ...body, createdBy: user.id }));
  });
  app.get('/datatypes/:id/versions', { preHandler: app.authenticate, schema: { params: idParams } }, async (request) => listVersions((request.params as { id: string }).id));
  app.post('/datatypes/:id/versions', { preHandler: app.authenticate, schema: { params: idParams, body: versionBody } }, async (request, reply) => {
    requireUser(request.user);
    const body = request.body as { definition: object; defaultConstraints?: object };
    return reply.code(201).send(await createVersion((request.params as { id: string }).id, body.definition, body.defaultConstraints ?? {}));
  });
  app.post('/datatypes/:id/retire', { preHandler: app.authenticate, schema: { params: idParams } }, async (request) => {
    const user = requireUser(request.user);
    return retireFamily((request.params as { id: string }).id, user);
  });
};
