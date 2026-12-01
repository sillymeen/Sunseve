# Sunseve Agents Guide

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