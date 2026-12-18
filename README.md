# Sunseve

Sunseve is an online-first REST API for hierarchical events with dynamic,
validated fields. Events form a tree. Each event can declare fields whose
datatype and constraints are checked on every write, and arrange those
fields in a layout (header, body, footer).

Current state: backend API only. The web app is the next milestone (see
`docs/HANDOFF.md`). The API is invite-only: accounts are created by an admin
invite (or, optionally, an external OIDC/JWKS provider).

Licence: AGPL-3.0-only. See `LICENSE`.

## Quick start (Docker)

Prereqs: Docker with the Compose plugin.

```sh
cp .env.example .env
# set AUTH_SECRET (openssl rand -hex 32) and POSTGRES_PASSWORD in .env
docker compose up -d --build
curl http://localhost:3000/version
curl http://localhost:3000/health
```

The API listens on `APP_PORT` (default 3000). Postgres listens on
`POSTGRES_PORT` (default 5432) and stores its data in the
`sunseve-pgdata` volume. The app container runs database migrations on
start (`RUN_MIGRATIONS=true` by default; set false to migrate elsewhere,
e.g. with `docker compose run --rm app node dist/src/db/migrate.js`).

Create the first admin (sends an invite link by email; without SMTP the
link is printed in the app log):

```sh
docker compose exec app node dist/scripts/create-admin.js you@example.com
docker compose logs app | grep mailer   # dev fallback: link in the log
```

Interactive API docs (Swagger UI) are served at `/docs` by the running app.

### LAN access (HTTP and HTTPS)

The app publishes on `APP_PORT` (default 3000) on all interfaces, so
`http://192.168.0.14:3000` works from other devices on the same network.
Security headers are relaxed for plain HTTP (no `upgrade-insecure-requests`,
HSTS, COOP, or Origin-Agent-Cluster), which otherwise break LAN-IP pages.

For HTTPS on the LAN, an optional Caddy proxy terminates TLS and forwards to
the app:

```sh
# .env: TRUST_PROXY=true, APP_BASE_URL=https://sunseve.local:8443
#       (COOKIE_SECURE unset/true; see .env.example)
docker compose --profile tls up -d --build
```

- Default host is `https://sunseve.local:8443` (`TLS_HOSTNAME`/`TLS_PORT` in
  `.env`). Add `192.168.0.14 sunseve.local` to `/etc/hosts` (or LAN DNS) on
  each client. Port 443 is often already in use on the host, hence 8443.
- Caddy's internal CA certs trigger a browser warning until you trust its
  root once: `docker compose cp tls:/data/caddy/pki/authorities/local/root.crt .`
  and install it as a trusted root CA.
- Emailed auth links use `APP_BASE_URL`, so point it at the HTTPS origin
  when using the proxy.
- Plain HTTP on `APP_PORT` keeps working alongside HTTPS when
  `COOKIE_SECURE=false` (trusted LANs only); an `https://` `APP_BASE_URL`
  with `COOKIE_SECURE=false` refuses to boot.

## Local development (no Docker for the app)

Prereqs: Node 22, and a PostgreSQL 16 instance. The compose `db` service
alone is enough:

```sh
cp .env.example .env   # DATABASE_URL already points at localhost:5432
docker compose up -d db
pnpm install
pnpm run migrate:up
pnpm run dev            # http://localhost:3000, Swagger UI at /docs
```

First admin locally: `pnpm run admin:create -- you@example.com`.

## Web app

The SPA lives in `apps/web` (Vite + React + TypeScript) and is a separate
pnpm package. In production the API serves its build from
`apps/web/dist`; in development, Vite proxies the API paths to the local
server.

```sh
cd apps/web
pnpm install
pnpm run dev       # http://localhost:5173, proxies /auth /events /fields /datatypes to :3000
pnpm run build     # writes apps/web/dist, served by the API
```

Client routes: `/` (overview), `/login`, `/auth/verify?token=…` (magic-link
landing), `/set-password`, `/workspace` and `/workspace/:id` (event tree and
detail), `/admin/datatypes`. Client routes deliberately avoid the API paths:
`GET /events/:id` belongs to the API, so the workspace lives at
`/workspace/:id`.

An event has no title column. The UI uses the event's `typeKey` as its name in
the tree, breadcrumbs, and header.

## Environment

All variables are listed with comments in `.env.example`. The important
ones:

| Variable | Notes |
|---|---|
| `DATABASE_URL` | Postgres URL. Required locally. Compose builds it from `POSTGRES_*` inside the stack. |
| `AUTH_SECRET` | HS256 signing secret for local auth, min 32 chars. Required in production unless the JWKS trio below is set. Generate: `openssl rand -hex 32`. |
| `JWT_ISSUER`, `JWT_AUDIENCE`, `JWKS_URL` | Optional external OIDC. Set all three or none. |
| `ALLOW_REGISTRATION` | `false` (default) = invite-only. `true` lets anyone get a magic link. |
| `APP_BASE_URL` | Base URL used in emailed auth links. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE` | Mail for magic links. Empty `SMTP_HOST` logs links to the server log (development only). |
| `APP_PORT`, `POSTGRES_PORT` | Host ports published by compose (3000 / 5432). |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Postgres credentials, shared by compose and `DATABASE_URL`. |
| `RUN_MIGRATIONS` | Compose app only: run migrations on container start (default `true`). |
| `VERSION`, `GIT_SHA` | Image build stamps, shown by `GET /version`. |
| `ASSET_STORAGE_PATH` | Directory that holds uploaded file/image bytes. Compose mounts the `sunseve-assets` volume at `/app/data/assets`. |
| `ASSET_MAX_BYTES` | Maximum upload size in bytes (default 25 MiB). |

Production refuses to boot with neither a complete JWKS trio nor
`AUTH_SECRET`, and refuses a partial JWKS trio anywhere.

## Backup and restore

Data lives in two places: PostgreSQL for everything except asset bytes, and
the `sunseve-assets` volume for uploaded file/image content. Back up both,
because a database row without its bytes (or the reverse) cannot be
repaired automatically.

Back up the `db` service with `pg_dump`:

```sh
docker compose exec db pg_dump -U postgres -d sunseve > sunseve-backup.sql
```

Restore into a running (or fresh) database. Plain-SQL dumps are applied
with `psql`:

```sh
docker compose exec -T db psql -U postgres -d sunseve < sunseve-backup.sql
```

Back up the asset bytes as a tar archive of the volume:

```sh
docker run --rm -v sunseve_sunseve-assets:/data -v "$PWD":/backup alpine \
  tar czf /backup/sunseve-assets.tgz -C /data .
```

Restore it into the same volume name before starting the app. The volume name
is prefixed with the compose project name; `docker volume ls` shows it.

For a fresh volume, start the stack first (`docker compose up -d db`),
restore the dump, then start the app. Migrations are idempotent, so
`pnpm run migrate:up` after a restore brings any older dump up to the
current schema.

Stopping the stack keeps data in the `sunseve-pgdata` volume. To wipe it:
`docker compose down -v`.

## Scripts

| Command | What it does |
|---|---|
| `pnpm run dev` | Run the API with hot reload (tsx). |
| `pnpm run build` | Compile TypeScript to `dist/`. |
| `pnpm start` | Run the compiled server (`dist/src/server.js`). |
| `pnpm run typecheck` / `pnpm run lint` | Type check / ESLint. |
| `pnpm test` | Unit tests (no database needed). |
| `pnpm run test:integration` | Integration tests against `TEST_DATABASE_URL` (skips without one). |
| `pnpm run migrate:up` / `migrate:down` | Apply / roll back migrations. |
| `pnpm run migrate:status` / `migrate:check` | Show migration state / check schema drift. |
| `pnpm run openapi:check` | Fail if `openapi/openapi.yaml` and the routes drift apart. |
| `pnpm run admin:create -- email` | Create/promote the first admin and send an invite. |
| `cd apps/web && pnpm dev` / `pnpm build` | Run / build the web app. |

Endpoints: `GET /version`, `GET /health`, `/auth/*`,
`/events/*`, `/datatypes/*`, `/fields/*`, layouts, `/assets/*`. Full contract in
`openapi/openapi.yaml`; the reference SQL schema is in
`docs/ddl/postgres-schema.sql`.

## Docker image

Multi-arch (amd64 + arm64), Alpine-based, non-root, health-checked. The
runtime layer installs production deps only, then removes the package
manager, its cache, and the npm/corepack tooling, so about 352 MB total
(measured on a local amd64 build; most of it is the base image):

```sh
docker buildx build --platform linux/amd64,linux/arm64 \
  --build-arg VERSION=0.1.0 --build-arg GIT_SHA=$(git rev-parse HEAD) \
  -t sunseve-api .
```

CI (`.github/workflows/ci.yml`) runs typecheck, lint, unit tests, the
OpenAPI check, and a multi-arch image build (with QEMU for the arm64
build steps) on every push and pull request. Integration tests are not in CI yet; they need a live database
(see `docs/HANDOFF.md` for the local run steps).
