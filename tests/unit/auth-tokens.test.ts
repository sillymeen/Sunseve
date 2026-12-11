import { describe, expect, it } from 'vitest';
import { assertPasswordLength, generateRawToken, hashToken, isValidEmail, normalizeEmail } from '../../src/auth/tokens.js';
import { validateAuthConfig } from '../../src/config.js';
import type { AppConfig } from '../../src/config.js';
import { RateLimitError } from '../../src/domain/errors.js';

describe('token hashing', () => {
  it('hashToken is deterministic sha256 hex', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'));
    expect(hashToken('abc')).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken('abc')).not.toBe(hashToken('abd'));
  });
  it('generateRawToken produces distinct url-safe tokens', () => {
    const a = generateRawToken();
    const b = generateRawToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(hashToken(a)).not.toBe(a);
  });
});

describe('email helpers', () => {
  it('normalizes case and whitespace', () => expect(normalizeEmail('  Foo@Example.COM ')).toBe('foo@example.com'));
  it('validates shape', () => {
    expect(isValidEmail('a@b.co')).toBe(true);
    expect(isValidEmail('nope')).toBe(false);
    expect(isValidEmail('a@b')).toBe(false);
  });
});

describe('password policy', () => {
  it('rejects passwords shorter than 10 chars', () => expect(() => assertPasswordLength('short')).toThrow(/at least 10/));
  it('accepts passwords of 10+ chars', () => expect(() => assertPasswordLength('0123456789')).not.toThrow());
});

function baseConfig(overrides: Partial<AppConfig>): AppConfig {
  return {
    NODE_ENV: 'test',
    PORT: 3000,
    HOST: '127.0.0.1',
    DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/sunseve',
    LOG_LEVEL: 'info',
    MAX_SUBTREE_DEPTH: 100,
    MAX_SUBTREE_NODES: 10_000,
    AUTH_SECRET: undefined,
    ALLOW_REGISTRATION: false,
    APP_BASE_URL: 'http://localhost:5173',
    SMTP_PORT: 587,
    SMTP_FROM: 'Sunseve <no-reply@localhost>',
    SMTP_SECURE: false,
    ...overrides,
  } as AppConfig;
}

describe('auth config guard', () => {
  it('allows dev with neither JWKS nor AUTH_SECRET', () => expect(() => validateAuthConfig(baseConfig({}))).not.toThrow());
  it('allows production with AUTH_SECRET only', () => expect(() => validateAuthConfig(baseConfig({ NODE_ENV: 'production', AUTH_SECRET: 'x'.repeat(32) }))).not.toThrow());
  it('allows production with complete JWKS trio, no AUTH_SECRET', () =>
    expect(() => validateAuthConfig(baseConfig({ NODE_ENV: 'production', JWKS_URL: 'https://idp.example.com/jwks', JWT_ISSUER: 'https://idp.example.com', JWT_AUDIENCE: 'sunseve' }))).not.toThrow());
  it('rejects production with neither auth method', () => expect(() => validateAuthConfig(baseConfig({ NODE_ENV: 'production' }))).toThrow(/production requires/));
  it('rejects partial JWKS config in any env', () => expect(() => validateAuthConfig(baseConfig({ JWKS_URL: 'https://idp.example.com/jwks' }))).toThrow(/must be set together/));
});

describe('RateLimitError', () => {
  it('maps to 429 rate_limited', () => {
    const error = new RateLimitError();
    expect(error.statusCode).toBe(429);
    expect(error.code).toBe('rate_limited');
  });
});
