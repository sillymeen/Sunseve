# Sunseve Agents Guide

## Database Migrations

Sunseve uses `node-pg-migrate` for schema versioning. Migrations are stored in `migrations/` and tracked in `sunseve.pgmigrations`.

### Migration Files
- Named with numeric prefix: `001_initial.sql`, `002_add_index.sql`, etc.
- Must be idempotent (use `CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, etc.)
- Always target the `sunseve` schema

### Commands

| Command | Description |
|---------|-------------|
| `npm run migrate:up` | Run pending migrations |
| `npm run migrate:down` | Roll back last migration |
| `npm run migrate:status` | Show migration status (pending/applied) |
| `npm run migrate:check` | Validate schema matches DDL reference |

### Creating a New Migration

1. Create SQL file in `migrations/` with numeric prefix (e.g., `003_add_new_table.sql`)
2. Use idempotent DDL statements (IF NOT EXISTS, etc.)
3. Run `npm run migrate:status` to verify
4. Test with `npm run migrate:up` in dev
5. Check schema drift: `npm run migrate:check`

### Migration Workflow

```
# 1. Create migration file
# migrations/003_example.sql
CREATE TABLE IF NOT EXISTS sunseve.example (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

# 2. Check status
npm run migrate:status

# 3. Apply migration
npm run migrate:up

# 4. Verify schema
npm run migrate:check
```

## Development Workflow

When the user says "do a task":

1. Check Kan MCP for the first unstarted Todo task (`status: Todo`)
2. Implement it fully
3. Update task status to `In Progress` → `Done` on completion
4. If stuck for >15 minutes with no clear path: move to `Blocked`
5. Report blockers clearly with options

## Kan MCP Board: Sunseve

Board ID: `six4sze0jmah`

### Lists:
- **To Do** (`paxa2j4j90lz`) - Pending tasks
- **In Progress** (`mm82kx5tywqx`) - Active task
- **Blocked** (`rde6wrbkyltv`) - Stuck tasks needing help
- **Done** (`5w2ncey5ena9`) - Completed tasks

### Tasks (sequential):
- `001-setup` - Verify environment, PostgreSQL, dependencies
- `002-validate-schema` - Validate DDL against PostgreSQL
- `003-implement-migrations` - Set up migration tooling
- `004-add-validation` - Domain validation
- `005-implement-auth` - Auth boundary
- `006-add-endpoints` - REST endpoints
- `007-add-tests` - Integration tests
- `008-verify-full-stack` - Full stack verification

## Agent Responsibilities

- **Implementation**: Single-agent, focused on one task at a time
- **Blocker management**: After hard try, move to Blocked, explain options
- **Verification**: Build, lint, test pass before marking Done

## Current State

- Backend scaffold: ✅ merged
- Emulator artifacts: ✅ cleaned
- Repository: ✅ clean at `0bce0cb`
