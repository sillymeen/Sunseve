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
      await client.release();
      return [];
    }

    const result = await client.query(`
      SELECT name
      FROM sunseve.pgmigrations
      ORDER BY name
    `);

    await client.release();
    return result.rows.map((r) => r.name);
  } catch (error) {
    await pool.end();
    throw error;
  } finally {
    await pool.end();
  }
}

async function showStatus(): Promise<void> {
  const migrationFiles = getMigrationFiles();
  const appliedMigrations = await getAppliedMigrations();

  console.log('Migration Status\n');

  // Migrations in directory
  console.log('Migrations directory:', migrationsDir);
  console.log(`Found ${migrationFiles.length} migration files\n`);

  // Applied migrations
  console.log('Applied migrations:', appliedMigrations.length);
  appliedMigrations.forEach((m) => console.log(`  [✓] ${m}`));

  // Status of each file
  console.log('\nMigration Status:');
  for (const file of migrationFiles) {
    const isApplied = appliedMigrations.includes(file);
    const status = isApplied ? '[✓] applied' : '[ ] pending';
    console.log(`  ${status} ${file}`);
  }

  const pending = migrationFiles.filter((f) => !appliedMigrations.includes(f));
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
