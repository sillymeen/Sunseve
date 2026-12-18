# Sunseve API image. Multi-arch (linux/amd64 + linux/arm64) via buildx:
#   docker buildx build --platform linux/amd64,linux/arm64 -t sunseve-api .
# Alpine base keeps the image small. The build stage runs on the build
# machine's own platform; only compiled JavaScript crosses over. Native
# dependencies (argon2) are installed fresh for the target platform in the
# runtime stage, so no arch mismatch. pnpm is the lockfile of record
# (pnpm-lock.yaml, pinned in package.json packageManager).
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
RUN pnpm run build

# Web app: Vite build, produced on the build platform and copied as static files
# into the runtime image, which serves them next to the API.
FROM --platform=$BUILDPLATFORM node:22-alpine AS web-build
WORKDIR /app
RUN corepack enable
COPY apps/web/package.json apps/web/pnpm-lock.yaml apps/web/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY apps/web/ ./
RUN pnpm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
ARG VERSION=0.1.0
ARG GIT_SHA=
ENV APP_VERSION=$VERSION APP_COMMIT=$GIT_SHA
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Install runtime deps for THIS target platform (argon2 is native), then drop
# everything only the install needed: the package manager, its cache and the
# npm/corepack tooling that ships in the base image. The app runs on plain
# `node`, so none of it is used at runtime.
RUN corepack enable \
 && pnpm install --frozen-lockfile --prod \
 && rm -rf /root/.cache /root/.local/share/pnpm \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
# Compiled output only: the image never runs tests or build scripts.
COPY --from=build /app/dist/src ./dist/src
COPY --from=build /app/dist/scripts ./dist/scripts
COPY --from=web-build /app/dist ./apps/web/dist
COPY migrations ./migrations
COPY docker/entrypoint.sh ./docker/entrypoint.sh
COPY docker/healthcheck.mjs ./docker/healthcheck.mjs
RUN chmod +x docker/entrypoint.sh \
 && mkdir -p /app/data/assets \
 && chown -R node:node /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD ["node", "docker/healthcheck.mjs"]
ENTRYPOINT ["./docker/entrypoint.sh"]
CMD ["node", "dist/src/server.js"]
LABEL org.opencontainers.image.title="Sunseve API" \
      org.opencontainers.image.description="Sunseve hierarchical events API" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.opencontainers.image.version="$VERSION" \
      org.opencontainers.image.revision="$GIT_SHA"
