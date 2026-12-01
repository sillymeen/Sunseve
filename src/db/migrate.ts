import { runner } from 'node-pg-migrate';
import { config } from '../config.js';

await runner({
  databaseUrl: config.DATABASE_URL,
  dir: 'migrations',
  direction: process.argv[2] === 'down' ? 'down' : 'up',
  count: process.argv[2] === 'down' ? 1 : undefined,
  migrationsTable: 'pgmigrations',
  schema: 'sunseve',
});
