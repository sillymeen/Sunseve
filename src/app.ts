import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { DomainError } from './domain/errors.js';
import { authPlugin } from './plugins/auth.js';
import { authRoutes } from './routes/auth.js';
import { datatypeRoutes } from './routes/datatypes.js';
import { eventFieldRoutes } from './routes/event-fields.js';
import { eventRoutes } from './routes/events.js';
import { healthRoutes } from './routes/health.js';
import { layoutRoutes } from './routes/layouts.js';

export async function buildApp() {
  const app = Fastify({ logger: true });
  await app.register(cookie);
  await app.register(cors, { credentials: true });
  await app.register(helmet);
  await app.register(swagger, { openapi: { info: { title: 'Sunseve API', version: '0.1.0' }, servers: [{ url: '/' }], tags: [{ name: 'events' }, { name: 'datatypes' }, { name: 'fields' }, { name: 'layouts' }, { name: 'auth' }] } });
  await app.register(swaggerUi, { routePrefix: '/docs' });
  await app.register(authPlugin);
  await app.register(healthRoutes);
  await app.register(authRoutes);
  await app.register(eventRoutes);
  await app.register(datatypeRoutes);
  await app.register(eventFieldRoutes);
  await app.register(layoutRoutes);
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof DomainError) return reply.code(error.statusCode).send({ error: error.code, message: error.message });
    if ((error as { validation?: unknown }).validation) return reply.code(400).send({ error: 'invalid_request', message: error instanceof Error ? error.message : 'invalid request' });
    app.log.error(error);
    return reply.code(500).send({ error: 'internal_error', message: 'internal server error' });
  });
  return app;
}
