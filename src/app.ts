import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { config } from './config.js';
import { DomainError } from './domain/errors.js';

// PostgreSQL error codes mapped to API responses, so a constraint the routes do
// not check still returns a 4xx instead of a 500.
const pgErrorResponses: Record<string, { statusCode: number; body: { error: string; message: string } }> = {
  '23505': { statusCode: 409, body: { error: 'conflict', message: 'resource already exists' } },
  '23503': { statusCode: 422, body: { error: 'validation_error', message: 'referenced resource does not exist' } },
  '23514': { statusCode: 422, body: { error: 'validation_error', message: 'value violates a domain constraint' } },
  '23502': { statusCode: 422, body: { error: 'validation_error', message: 'required value is missing' } },
  '22P02': { statusCode: 422, body: { error: 'validation_error', message: 'malformed value' } },
  '22001': { statusCode: 422, body: { error: 'validation_error', message: 'value is too long' } },
};
import { authPlugin } from './plugins/auth.js';
import { staticPlugin } from './plugins/static.js';
import { authRoutes } from './routes/auth.js';
import { assetRoutes } from './routes/assets.js';
import { datatypeRoutes } from './routes/datatypes.js';
import { eventFieldRoutes } from './routes/event-fields.js';
import { eventRoutes } from './routes/events.js';
import { healthRoutes } from './routes/health.js';
import { layoutRoutes } from './routes/layouts.js';
import { versionRoutes } from './routes/version.js';

export async function buildApp() {
  // Trust X-Forwarded-Proto only behind the opt-in TLS proxy (TRUST_PROXY).
  // Default off, so a direct client cannot spoof https and get Secure
  // cookies / HSTS headers it should not have.
  const app = Fastify({ logger: true, trustProxy: config.TRUST_PROXY });
  // Set before registering any route: a route context created earlier keeps
  // Fastify's default handler, which turns these errors into a plain 500.
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof DomainError) return reply.code(error.statusCode).send({ error: error.code, message: error.message });
    if ((error as { validation?: unknown }).validation) return reply.code(400).send({ error: 'invalid_request', message: error instanceof Error ? error.message : 'invalid request' });
    // Fastify errors carry their own 4xx status (empty body, unknown content
    // type, oversized payload). Keep it instead of answering 500.
    const ownStatus = (error as { statusCode?: number }).statusCode;
    if (typeof ownStatus === 'number' && ownStatus >= 400 && ownStatus < 500) return reply.code(ownStatus).send({ error: 'invalid_request', message: error instanceof Error ? error.message : 'invalid request' });
    const mapped = pgErrorResponses[(error as { code?: string }).code ?? ''];
    if (mapped) return reply.code(mapped.statusCode).send(mapped.body);
    app.log.error(error);
    return reply.code(500).send({ error: 'internal_error', message: 'internal server error' });
  });
  await app.register(cookie);
  await app.register(cors, { credentials: true });
  // Helmet defaults break plain-HTTP LAN access completely: CSP
  // `upgrade-insecure-requests` rewrites every subresource to https://<ip>,
  // COOP/HSTS/Origin-Agent-Cluster assume a trustworthy secure origin.
  // Drop those three directives / headers; keep the remaining hardening.
  // Set HELMET_SECURE=true (behind a real TLS terminator) for full defaults.
  await app.register(helmet, {
    contentSecurityPolicy: {
      // useDefaults merges helmet defaults (incl. upgrade-insecure-requests);
      // null removes that directive explicitly.
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        fontSrc: ["'self'", 'https:', 'data:'],
        formAction: ["'self'"],
        frameAncestors: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        scriptSrc: ["'self'"],
        scriptSrcAttr: ["'none'"],
        styleSrc: ["'self'", 'https:', "'unsafe-inline'"],
        'upgrade-insecure-requests': null,
      },
    },
    crossOriginOpenerPolicy: false,
    originAgentCluster: false,
    strictTransportSecurity: false,
  });
  await app.register(swagger, { openapi: { info: { title: 'Sunseve API', version: '0.1.0' }, servers: [{ url: '/' }], tags: [{ name: 'meta' }, { name: 'events' }, { name: 'datatypes' }, { name: 'fields' }, { name: 'layouts' }, { name: 'auth' }, { name: 'assets' }] } });
  await app.register(swaggerUi, { routePrefix: '/docs' });
  // Called directly, not via app.register: a registered plugin is encapsulated,
  // so its `authenticate` decorator would not reach the route plugins below.
  await authPlugin(app, {});
  await app.register(healthRoutes);
  await app.register(versionRoutes);
  await app.register(authRoutes);
  await app.register(eventRoutes);
  await app.register(datatypeRoutes);
  await app.register(eventFieldRoutes);
  await app.register(layoutRoutes);
  await app.register(assetRoutes);
  // Registered last and called directly, so its not-found handler covers the
  // root instance: a handler set inside a registered plugin stays encapsulated.
  await staticPlugin(app);
  return app;
}
