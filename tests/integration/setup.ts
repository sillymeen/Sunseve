// Setup test environment variables before any imports
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Also clear the config cache if it exists
delete (global as any).configCache;

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/sunseve_test';
process.env.AUTH_DEV_USER_ID = '00000000-0000-0000-0000-000000000001';
// Local auth (magic link, password, refresh) needs an HS256 secret. Tests sign
// real access tokens with it, so no dev bypass header is used.
process.env.AUTH_SECRET = process.env.AUTH_SECRET || 'test-secret-0123456789abcdef0123456789abcdef';
process.env.JWT_ISSUER = '';
process.env.JWT_AUDIENCE = '';
process.env.LOG_LEVEL = 'error';
// Asset bytes never touch a developer's ./data directory during tests, and a
// small cap makes the 413 path cheap to exercise.
process.env.ASSET_STORAGE_PATH = process.env.ASSET_STORAGE_PATH || mkdtempSync(path.join(os.tmpdir(), 'sunseve-test-assets-'));
process.env.ASSET_MAX_BYTES = process.env.ASSET_MAX_BYTES || String(4096);
