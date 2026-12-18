import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { refreshCookieSecure } from '../../src/config.js';
import type { AppConfig } from '../../src/config.js';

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

describe('refreshCookieSecure', () => {
  it('defaults secure outside development/test', () => {
    expect(refreshCookieSecure(baseConfig({ NODE_ENV: 'production' }))).toBe(true);
  });
  it('defaults insecure in development/test', () => {
    expect(refreshCookieSecure(baseConfig({ NODE_ENV: 'development' }))).toBe(false);
    expect(refreshCookieSecure(baseConfig({ NODE_ENV: 'test' }))).toBe(false);
  });
  it('explicit COOKIE_SECURE wins', () => {
    expect(refreshCookieSecure(baseConfig({ NODE_ENV: 'production', COOKIE_SECURE: false }))).toBe(false);
    expect(refreshCookieSecure(baseConfig({ NODE_ENV: 'development', COOKIE_SECURE: true }))).toBe(true);
  });
});

describe('security headers', () => {
  it('drops upgrade-insecure-requests, HSTS, COOP and Origin-Agent-Cluster so plain-http LAN works', async () => {
    const app = await buildApp();
    await app.ready();
    const res = await app.inject({ method: 'GET', url: '/version' });
    expect(res.statusCode).toBe(200);
    const csp = res.headers['content-security-policy'] as string;
    expect(csp).not.toContain('upgrade-insecure-requests');
    expect(res.headers['strict-transport-security']).toBeUndefined();
    expect(res.headers['cross-origin-opener-policy']).toBeUndefined();
    expect(res.headers['origin-agent-cluster']).toBeUndefined();
    // Remaining hardening stays.
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(csp).toContain("default-src 'self'");
    await app.close();
  });
});
