// Setup test environment variables before any imports
// Also clear the config cache if it exists
delete (global as any).configCache;

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/sunseve_test';
process.env.AUTH_DEV_USER_ID = '00000000-0000-0000-0000-000000000001';
process.env.JWT_ISSUER = '';
process.env.JWT_AUDIENCE = '';
process.env.LOG_LEVEL = 'error';
