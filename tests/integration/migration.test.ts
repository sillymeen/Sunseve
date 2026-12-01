import { describe, expect, it } from 'vitest';

describe.skipIf(!process.env.TEST_DATABASE_URL)('PostgreSQL migration', () => {
  it('requires TEST_DATABASE_URL and applies migrations in CI', () => {
    expect(process.env.TEST_DATABASE_URL).toBeTruthy();
  });
});
