import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyReply } from 'fastify';

// GET paths the API owns. Any other HTML navigation falls through to the SPA,
// so a reload of /workspace/:id or /auth/verify?token= still loads the app.
// The client deliberately keeps its own routes off these paths.
const API_GET_PREFIXES = ['/events', '/fields', '/datatypes', '/assets', '/health', '/version', '/docs', '/openapi'];
const API_GET_EXACT = ['/auth/me'];

function isApiGet(pathname: string): boolean {
  if (API_GET_EXACT.includes(pathname)) return true;
  return API_GET_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

// The build lives in apps/web/dist. The server runs either from source (tsx) or
// from dist/src, so several relative paths are candidates.
export function resolveWebDist(): string | null {
  const fromEnv = process.env.WEB_DIST_PATH;
  if (fromEnv) return existsSync(path.join(fromEnv, 'index.html')) ? path.resolve(fromEnv) : null;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'apps/web/dist'),
    path.resolve(here, '../../apps/web/dist'),
    path.resolve(here, '../../../apps/web/dist'),
  ];
  return candidates.find((candidate) => existsSync(path.join(candidate, 'index.html'))) ?? null;
}

export async function staticPlugin(app: FastifyInstance): Promise<void> {
  const root = resolveWebDist();
  if (!root) {
    app.log.warn('web build not found (apps/web/dist); serving the API only');
    return;
  }

  await app.register(fastifyStatic, { root, wildcard: false, index: ['index.html'] });

  // The magic-link landing is a GET on the auth prefix, whose only registered
  // route is POST /auth/verify. Fastify answers that method mismatch inside the
  // auth plugin's context, where this root not-found handler never runs, so the
  // landing route is registered explicitly.
  app.get('/auth/verify', async (_request, reply: FastifyReply) => reply.type('text/html').sendFile('index.html'));

  app.setNotFoundHandler((request, reply) => {
    const pathname = request.url.split('?')[0] ?? '/';
    const wantsHtml = request.method === 'GET' && (request.headers.accept ?? '').includes('text/html');
    if (wantsHtml && !isApiGet(pathname)) return reply.type('text/html').sendFile('index.html');
    return reply.code(404).send({ error: 'not_found', message: 'route not found' });
  });

  app.log.info({ root }, 'serving the web app');
}
