# Sunseve handoff — remaining work

Date: 2026-12-12. Branch `master`, HEAD `88d1212` (not pushed).

## Locked decisions (do not revisit)

| Decision | Choice |
|---|---|
| Auth | Hybrid local + optional OIDC/JWKS. Magic-link primary (one token flow = login + reset + invite). Password optional set-later. Invite-only (`ALLOW_REGISTRATION=false` default). First admin via `npm run admin:create -- email`. |
| File storage | Local disk MVP behind storage interface. S3-compatible later, same API. |
| Licence | AGPL-3.0 — needs `LICENSE` file (not yet added). |
| Web stack | Vite + React SPA, static-served by backend container. Not Next.js. |
| Languages | EN MVP, LT later. i18n scaffold day 1 anyway (empty LT catalog ready). |

## Done (commit `88d1212`, verified: 28 unit tests, typecheck, lint clean)

- Generic datatype seed fixed: `migrations/001_initial.sql:232` `jsonb_build_object('baseKind', base_kind)`. Validator rejects missing/unknown baseKind (`src/validation/datatype.ts` `resolveBaseKind` + `default:` case).
- Local auth: migration `002_local_auth.sql` (`auth_tokens`, `refresh_tokens`, `users.password_hash/email_verified_at/is_admin`), `src/auth/tokens.ts` (SHA-256 hashed single-use tokens, 15 min access HS256, 30 d rotating refresh, reuse-of-revoked revokes all), `src/auth/mailer.ts` (nodemailer; no-SMTP dev logs link server-side only), hybrid plugin in `src/plugins/auth.ts` (dev bypass → local → JWKS).
- Endpoints: `POST /auth/magic-link` (always 202), `POST /auth/verify`, `POST /auth/password/login`, `POST /auth/password/set`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/invite` (admin-only), `GET /auth/me`.
- Config: `AUTH_SECRET` (min 32), `SMTP_*`, `APP_BASE_URL`, `ALLOW_REGISTRATION`. Prod refuses boot with neither complete JWKS trio nor `AUTH_SECRET`; partial JWKS trio fails anywhere.
- Not tested against live Postgres (none in env). Integration suite still a skip stub.

## Next, in order

### 1. Backend remaining hardening (before web)

1. **Route schemas everywhere.** Datatypes/fields/layouts/auth routes have no Fastify `schema:` — invalid input becomes 500 (duplicate `field_key`, invalid `baseKind`, bad layout items). Map DB errors: `23505` → 409, CHECK/FK → 422. Fix known 500 paths:
   - `PUT /fields/:id/value` with `{}` silently clears value (`src/routes/event-fields.ts:17`) — require `value` key present.
   - `replaceLayout` reads via pool inside open transaction, can return pre-write state (`src/repositories/layouts.ts:18`).
   - `createVersion` MAX+1 race → 500 on concurrent creates (`src/repositories/datatypes.ts:40`).
   - PATCH missing event → 403 not 404 (`src/routes/events.ts:35`).
2. **OpenAPI full schemas.** `openapi/openapi.yaml` (106 lines) has zero request/response schemas — web client cannot be generated. Add schemas for all 18+7 operations, fix drift (DELETE event documented 204, implements 200 `{ok:true}`; document `maxDepth/maxNodes` params). Strengthen `scripts/check-openapi.ts` to compare yaml vs runtime swagger, not just count paths.
3. **Strict reference validation.** ADR 0009 promises write-time target existence checks; currently any string `userId` accepted/indexed (`src/repositories/event-fields.ts:47`). `looseReferences` parsed, never read. Validate `event`/`user` targets exist unless loose mode. Dedupe extracted refs (same target twice violates unique index → 500).
4. **Restore endpoint** for soft-deleted subtrees (ADR 0005 promises recovery; DB function exists for delete only). Owner-only subtree restore.
5. **Root listing + pagination.** `GET /events` roots (repo `listChildren(null)` exists, no route). Pagination `limit/cursor` on children and field list.
6. **Field/datatype surface.** PATCH/DELETE field contract, GET single field, datatype retire endpoint (`retired_at` read but never written via API).
7. **Validation depth fixes** (pick high-value): object per-property schema validation, enforce `selection` cardinality, RFC3339 strict datetime + min/max instant, NaN guards (coordinates/duration/interval), regex compile check at constraint time, overrides may tighten only (currently can weaken `min`/`required`/`notNull` — spec `docs/schema/domain-schema.md:162`), null default + `notNull` bypass in `validateRequiredValue`.
8. **Real integration tests.** `tests/integration/migration.test.ts` is `skipIf(!TEST_DATABASE_URL)` + truthiness assert. Add route tests with `app.inject`: auth flows (magic-link→verify→refresh rotation/reuse), owner/public visibility, soft-delete cascade + restore, subtree caps, field round-trip, layout replace, datatype versioning. Needs Postgres test DB (docker compose service or CI service container).
9. **Deploy basics.** No Dockerfile/compose/README/CI yet. Add: multi-arch Dockerfile, `docker-compose.yml` (app + Postgres + data volume), README (run, env, backup/restore), GitHub Actions (typecheck/lint/test/openapi:check), `GET /version`, AGPL `LICENSE`. Sync `docs/ddl/postgres-schema.sql` — missing `external_auth_mappings` + migration 002 tables vs `migrations/`.
10. **Fix Obsidian drift.** `10-Projects/Sunseve/07-Status-and-Roadmap.md` (vault `/home/sillyme/Documents/Obsidian/estep`) claims 36+36 tests, `migrate:status/check` scripts, commit `5b9e70b` — none true. Update status note.

### 2. Web app (`apps/web`, Vite + React + TS)

1. Scaffold: Vite React TS, router, i18n (EN catalog + empty LT), API client generated from completed OpenAPI (item 2 above).
2. Auth screens: magic-link request (email) → verify landing (`/auth/verify?token=`) → session (access token memory, refresh cookie), logout, optional set-password screen.
3. Event tree browser: roots list → lazy children → breadcrumbs. Create event (parent, typeKey, visibility).
4. Dynamic field renderer (core value): given field contract + datatype version, render editor per base kind (boolean, number, text, datetime, duration, interval, coordinates, markdown, file/image placeholder till assets, array, object, array_of_objects, entity_reference picker). Render layout slots header/body/footer from `GET /events/{id}/layout`.
5. Vertical slice: `Home → Inventory → Basement → Heinz Ketchup` end-to-end (create tree, declare fields, set values, arrange layout). This is the MVP demo.
6. Datatype admin (list/create family/version) — simple screens, power users.
7. Static build served by backend (compose mounts `dist/` or Dockerfile stage copies into app image).

### 3. Later (after web MVP works)

- File/image assets: upload endpoints + local-disk storage service, serve with auth. Then S3-compatible driver.
- Richer access policy beyond owner-or-public (privacy/restriction/account roles from old Obsidian guides), audit log table + triggers, automation (formulas → triggers/actions), reparent/move event with cycle rejection.
- Real-time/polling refresh.
- Mobile app last: reuse API client + renderer logic; camera capture needs asset endpoints first. Offline-first = v2 (ADR 0006), do not scope into mobile MVP.

## Open questions still unresolved

- Server discovery for public servers (invite-only assumed).
- Nested-server semantics (horizontal scaling vs family mirrors).
- Audit log scope (in v1 design, not built).
