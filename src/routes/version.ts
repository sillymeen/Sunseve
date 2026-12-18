import type { FastifyPluginAsync } from 'fastify';

// Build identity, set from Docker build args in the image (APP_VERSION /
// APP_COMMIT). Outside Docker both are unset and this reports the defaults
// from package.json. No database access, so it answers even when Postgres is
// down -- unlike /health, which reports database readiness.
export const versionRoutes: FastifyPluginAsync = async (app) => {
  app.get('/version', async () => ({
    name: 'sunseve-api',
    version: process.env.APP_VERSION?.trim() || '0.1.0',
    commit: process.env.APP_COMMIT?.trim() || null,
    nodeVersion: process.version,
  }));
};
