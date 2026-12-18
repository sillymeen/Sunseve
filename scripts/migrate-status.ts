import pg from 'pg';
import { config } from '../src/config.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const migrationsDir = path.join(__dirname, '..', 'migrations');
const databaseUrl = config.DATABASE_URL;

function getMigrationFiles(): string[] {
  const files = fs.readdirSync(migrationsDir);
  return files
    .filter((f) => f.endsWith('.sql') && /^\d+_/.test(f))
    .sort();
}

async function getAppliedMigrations(): Promise<string[]> {
  const pool = new pg.Pool({ connectionString: databaseUrl });

  try {
    const client = await pool.connect();

    // Check if migrations table exists
    const tableResult = await client.query(`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_name = 'pgmigrations' AND table_schema = 'sunseve'
      )
    `);

    if (!tableResult.rows[0].exists) {
      client.release();
      return [];
    }

    const result = await client.query(`
      SELECT name
      FROM sunseve.pgmigrations
      ORDER BY name
    `);

    client.release();
    return result.rows.map((r) => String(r.name));
  } catch (error) {
    await pool.end();
    throw error;
  } finally {
    await pool.end();
  }
}

// node-pg-migrate stores the name without the .sql suffix ("001_initial"),
// while the directory listing has it ("001_initial.sql").
function migrationName(file: string): string {
  return file.replace(/\.sql$/, '');
}

async function showStatus(): Promise<void> {
  const migrationFiles = getMigrationFiles();
  const appliedMigrations = await getAppliedMigrations();
  const appliedNames = new Set(appliedMigrations.map(migrationName));

  console.log('Migration Status\n');

  // Migrations in directory
  console.log('Migrations directory:', migrationsDir);
  console.log(`Found ${migrationFiles.length} migration files\n`);

  // Applied migrations
  console.log('Applied migrations:', appliedMigrations.length);
  appliedMigrations.forEach((m) => console.log(`  [done] ${m}`));

  // Status of each file
  console.log('\nMigration Status:');
  for (const file of migrationFiles) {
    const isApplied = appliedNames.has(migrationName(file));
    const status = isApplied ? '[✓] applied' : '[ ] pending';
    console.log(`  ${status} ${file}`);
  }

  const pending = migrationFiles.filter((f) => !appliedNames.has(migrationName(f)));
  const orphans = [...appliedNames].filter((name) => !migrationFiles.some((f) => migrationName(f) === name));
  if (orphans.length > 0) {
    console.log(`\nApplied but no migration file: ${orphans.join(', ')}`);
  }
  if (pending.length > 0) {
    console.log(`\nPending: ${pending.length} migration(s)`);
    console.log('Run: npm run migrate:up');
  } else {
    console.log('\nDatabase is up to date.');
  }

  process.exit(0);
}

showStatus().catch((error) => {
  console.error('Error checking migration status:', error);
  process.exit(1);
});
