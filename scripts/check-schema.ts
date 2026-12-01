import pg from 'pg';
import { config } from '../src/config.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const schemaPath = path.join(__dirname, '..', 'docs', 'ddl', 'postgres-schema.sql');
const databaseUrl = config.DATABASE_URL;

async function checkSchemaDrift(): Promise<void> {
  const pool = new pg.Pool({ connectionString: databaseUrl });

  try {
    const client = await pool.connect();

    // Read the reference schema
    const referenceSchema = fs.readFileSync(schemaPath, 'utf-8');

    // Get current tables in the sunseve schema
    const tablesResult = await client.query(`
      SELECT tablename
      FROM pg_tables
      WHERE schemaname = 'sunseve'
      ORDER BY tablename
    `);

    const currentTables = tablesResult.rows.map((r) => r.tablename);

    // Get expected tables from reference schema
    const tableMatches = referenceSchema.matchAll(/CREATE TABLE (\w+)/gi);
    const expectedTables = Array.from(tableMatches).map((m) => m[1].toLowerCase());

    // Check for missing tables
    const missingTables = expectedTables.filter((t) => !currentTables.includes(t));
    if (missingTables.length > 0) {
      console.error('Schema drift detected: Missing tables:', missingTables.join(', '));
      process.exit(1);
    }

    // Check for extra tables
    const extraTables = currentTables.filter((t) => !expectedTables.includes(t));
    if (extraTables.length > 0) {
      console.warn('Warning: Extra tables found in database:', extraTables.join(', '));
    }

    // Verify migrations table exists (tracked by node-pg-migrate)
    const migrationsTableResult = await client.query(`
      SELECT EXISTS (
        SELECT 1 FROM pg_tables WHERE tablename = 'pgmigrations' AND schemaname = 'sunseve'
      )
    `);

    if (!migrationsTableResult.rows[0].exists) {
      console.error('Schema drift detected: migrations table (pgmigrations) not found in sunseve schema');
      process.exit(1);
    }

    console.log('Schema OK: All expected tables present');
    console.log(`Tables in sunseve schema: ${currentTables.join(', ')}`);
    console.log(`Migrations tracked in: sunseve.pgmigrations`);

    await client.release();
    process.exit(0);
  } catch (error) {
    console.error('Schema check failed:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

checkSchemaDrift();
