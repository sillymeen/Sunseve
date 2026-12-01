import type { FastifyPluginAsync } from 'fastify';
import { requireUser } from '../auth/authorization.js';
import { getUser } from '../repositories/users.js';
export const authRoutes: FastifyPluginAsync = async (app) => {
  app.get('/auth/me', { preHandler: app.authenticate }, async (request) => {
    const user = requireUser(request.user);
    return getUser(user.id);
  });
};
