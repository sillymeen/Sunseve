import { runner } from 'node-pg-migrate';
import { config } from '../config.js';
import { fileURLToPath } from 'url';
import path from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const args = process.argv.slice(2);
const direction = args[0] === 'down' ? 'down' : 'up';
const fileName = args.find((arg) => arg.startsWith('--file='))?.split('=')[1];
const count = args.find((arg) => arg.startsWith('--count='))?.split('=')[1];

async function runMigrations() {
  const migrationsDir = path.join(__dirname, '..', '..', 'migrations');

  try {
    await runner({
      databaseUrl: config.DATABASE_URL,
      dir: migrationsDir,
      direction,
      migrationsTable: 'pgmigrations',
      schema: 'sunseve',
      count: count ? parseInt(count, 10) : undefined,
      file: fileName,
    });

    process.exit(0);
  } catch (error) {
    console.error('Migration failed:', error);
    process.exit(1);
  }
}

runMigrations();
