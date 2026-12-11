import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { verifyBearer } from '../auth/jwt.js';
import { isLocalAuthConfigured, verifyLocalAccess } from '../auth/tokens.js';
import { config } from '../config.js';
import { UnauthorizedError } from '../domain/errors.js';
import type { AuthenticatedUser } from '../domain/types.js';
import { getActiveLocalUser, resolveExternalUser } from '../repositories/users.js';

declare module 'fastify' {
  interface FastifyRequest { user?: AuthenticatedUser; }
}

export const authPlugin: FastifyPluginAsync = async (app) => {
  app.decorateRequest('user');
  app.decorate('authenticate', async (request: FastifyRequest) => {
    const devId = request.headers['x-dev-user-id'];
    if (config.NODE_ENV !== 'production' && typeof devId === 'string' && devId === config.AUTH_DEV_USER_ID) {
      request.user = { id: devId, provider: 'development', subject: devId };
      return;
    }
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedError();
    const token = header.slice(7);

    // Hybrid auth: try the local HS256 token first (when AUTH_SECRET is set),
    // then fall through to the external OIDC/JWKS flow unchanged.
    if (isLocalAuthConfigured()) {
      try {
        const local = await verifyLocalAccess(token);
        const user = await getActiveLocalUser(local.userId);
        if (user) {
          request.user = user;
          return;
        }
      } catch {
        // Not a local token; fall through to external verification.
      }
    }

    const identity = await verifyBearer(token);
    request.user = await resolveExternalUser(identity.provider, identity.subject);
  });
};

declare module 'fastify' { interface FastifyInstance { authenticate(request: FastifyRequest): Promise<void>; } }
