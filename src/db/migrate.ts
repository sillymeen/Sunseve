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

import { existsSync } from 'fs';

async function runMigrations() {
  // From source (src/db/) this is <root>/migrations; from the compiled
  // output (dist/src/db/) it is <root>/dist/migrations, which does not
  // exist -- the compiled layout is one level deeper. Pick the first
  // candidate that exists so the same script works in both layouts.
  const candidates = [
    path.join(__dirname, '..', '..', 'migrations'),
    path.join(__dirname, '..', '..', '..', 'migrations'),
  ];
  const migrationsDir = candidates.find((dir) => existsSync(dir)) ?? candidates[candidates.length - 1];

  try {
    await runner({
      databaseUrl: config.DATABASE_URL,
      dir: migrationsDir,
      direction,
      migrationsTable: 'pgmigrations',
      schema: 'sunseve',
      // Create the sunseve schema on a fresh database, before the migrations
      // table is ensured there.
      createSchema: true,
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
