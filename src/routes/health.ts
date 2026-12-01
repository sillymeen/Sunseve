import type { FastifyPluginAsync } from 'fastify';
import { databaseReady } from '../repositories/health.js';
export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/health', async (_request, reply) => {
    const ready = await databaseReady();
    return reply.code(ready ? 200 : 503).send({ status: ready ? 'ok' : 'degraded', database: ready });
  });
};
