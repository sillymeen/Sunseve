import { afterAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';

// Runs only when a test database is configured. `npm run migrate:up` must run
// against that database first (see docs/HANDOFF.md).
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('PostgreSQL migration', () => {
  const client = new Client({ connectionString: url });

  it('applies every migration and creates the expected schema', async () => {
    await client.connect();
    const ledger = await client.query<{ count: string }>('SELECT count(*)::text AS count FROM sunseve.pgmigrations');
    expect(Number(ledger.rows[0].count)).toBeGreaterThanOrEqual(3);

    const tables = await client.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'sunseve'`,
    );
    const names = tables.rows.map((row) => row.table_name);
    for (const name of ['users', 'auth_tokens', 'refresh_tokens', 'events', 'event_fields', 'event_field_values', 'datatype_families', 'datatype_versions', 'event_layouts', 'event_layout_items', 'event_reference_index', 'assets']) {
      expect(names).toContain(name);
    }

    const functions = await client.query<{ routine_name: string }>(
      `SELECT routine_name FROM information_schema.routines WHERE routine_schema = 'sunseve'`,
    );
    const routineNames = functions.rows.map((row) => row.routine_name);
    expect(routineNames).toContain('soft_delete_event');
    expect(routineNames).toContain('restore_event');

    // The 15 generic families are seeded in 001 and must survive re-runs.
    const families = await client.query<{ count: string }>('SELECT count(*)::text AS count FROM sunseve.datatype_families WHERE kind = \'generic\'');
    expect(Number(families.rows[0].count)).toBe(15);
  });

  afterAll(async () => {
    await client.end();
  });
});
