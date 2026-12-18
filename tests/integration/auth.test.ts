// Import setup first to configure environment
import './setup.js';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

// Capture the links the mailer would send. The raw magic-link token never comes
// back in an API response, so the test reads it from the captured email.
const { sent } = vi.hoisted(() => ({ sent: [] as Array<{ to: string; url: string; purpose: string }> }));
vi.mock('../../src/auth/mailer.js', () => ({
  sendMagicLinkEmail: vi.fn(async (input: { to: string; url: string; purpose: string }) => {
    sent.push(input);
  }),
  sendInviteEmail: vi.fn(async (input: { to: string; url: string; purpose: string }) => {
    sent.push(input);
  }),
}));

import { buildApp } from '../../src/app.js';
import { signLocalAccess } from '../../src/auth/tokens.js';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/sunseve_test';
const EMAIL_PREFIX = 'auth-test-';

const testPool = new Pool({
  connectionString: TEST_DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 10000,
  application_name: 'sunseve-auth-test',
});

describe('Local auth flows', () => {
  let app: FastifyInstance;

  async function insertUser(email: string, options: { admin?: boolean; verified?: boolean } = {}): Promise<string> {
    const id = randomUUID();
    await testPool.query(
      `INSERT INTO sunseve.users (id, email, display_name, email_verified_at, is_admin)
       VALUES ($1, $2, 'Auth Test', $3, $4)`,
      [id, email, options.verified === false ? null : new Date(), options.admin ?? false],
    );
    return id;
  }

  function tokenFromUrl(url: string): string {
    const token = new URL(url).searchParams.get('token');
    if (!token) throw new Error(`no token in mail url: ${url}`);
    return token;
  }

  function refreshCookie(response: { cookies: Array<{ name: string; value: string }> }): string | undefined {
    return response.cookies.find((cookie) => cookie.name === 'refresh_token')?.value;
  }

  function inject(options: any) {
    return app.inject(options);
  }

  async function startSession(email: string): Promise<{ accessToken: string; refresh: string; user: any }> {
    await insertUser(email);
    sent.length = 0;
    expect((await inject({ method: 'POST', url: '/auth/magic-link', payload: { email } })).statusCode).toBe(202);
    const token = tokenFromUrl(sent[0].url);
    const verified = await inject({ method: 'POST', url: '/auth/verify', payload: { token } });
    expect(verified.statusCode).toBe(200);
    const body = JSON.parse(verified.payload);
    const refresh = refreshCookie(verified as any);
    expect(refresh).toBeTruthy();
    return { accessToken: body.accessToken, refresh: refresh as string, user: body.user };
  }

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await testPool.query(`DELETE FROM sunseve.users WHERE email LIKE $1`, [`${EMAIL_PREFIX}%`]);
    await app.close();
    await testPool.end();
  });

  beforeEach(async () => {
    sent.length = 0;
  });

  it('creates a session from a magic link and consumes the token once', async () => {
    const email = `${EMAIL_PREFIX}${randomUUID()}@example.test`;
    const { accessToken } = await startSession(email);
    expect(sent).toHaveLength(1);
    expect(sent[0].purpose).toBe('login');

    const me = await inject({ method: 'GET', url: '/auth/me', headers: { authorization: `Bearer ${accessToken}` } });
    expect(me.statusCode).toBe(200);
    expect(JSON.parse(me.payload).email).toBe(email);

    const token = tokenFromUrl(sent[0].url);
    const reused = await inject({ method: 'POST', url: '/auth/verify', payload: { token } });
    expect(reused.statusCode).toBe(401);
  });

  it('rotates refresh tokens and revokes the family when a revoked token is reused', async () => {
    const email = `${EMAIL_PREFIX}${randomUUID()}@example.test`;
    const { refresh } = await startSession(email);

    const first = await inject({ method: 'POST', url: '/auth/refresh', headers: { cookie: `refresh_token=${refresh}` } });
    expect(first.statusCode).toBe(200);
    const rotated = refreshCookie(first as any);
    expect(rotated).toBeTruthy();
    expect(rotated).not.toBe(refresh);

    // Reuse of the old token is treated as theft and revokes every token.
    const reuse = await inject({ method: 'POST', url: '/auth/refresh', headers: { cookie: `refresh_token=${refresh}` } });
    expect(reuse.statusCode).toBe(401);

    const afterRevoke = await inject({ method: 'POST', url: '/auth/refresh', headers: { cookie: `refresh_token=${rotated}` } });
    expect(afterRevoke.statusCode).toBe(401);
  });

  it('answers 202 and sends nothing for an unknown email while registration is closed', async () => {
    const response = await inject({ method: 'POST', url: '/auth/magic-link', payload: { email: `${EMAIL_PREFIX}unknown-${randomUUID()}@example.test` } });
    expect(response.statusCode).toBe(202);
    expect(JSON.parse(response.payload)).toEqual({ ok: true });
    expect(sent).toHaveLength(0);

    const users = await testPool.query(`SELECT count(*)::int AS count FROM sunseve.users WHERE email LIKE $1`, [`${EMAIL_PREFIX}unknown-%`]);
    expect(users.rows[0].count).toBe(0);
  });

  it('lets an admin invite a user, and the invite link verifies the email', async () => {
    const adminEmail = `${EMAIL_PREFIX}admin-${randomUUID()}@example.test`;
    const adminId = await insertUser(adminEmail, { admin: true });
    const adminToken = await signLocalAccess(adminId, adminEmail);

    const invitee = `${EMAIL_PREFIX}invitee-${randomUUID()}@example.test`;
    const invited = await inject({
      method: 'POST',
      url: '/auth/invite',
      payload: { email: invitee },
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(invited.statusCode).toBe(202);
    expect(sent).toHaveLength(1);
    expect(sent[0].purpose).toBe('invite');

    const verified = await inject({ method: 'POST', url: '/auth/verify', payload: { token: tokenFromUrl(sent[0].url) } });
    expect(verified.statusCode).toBe(200);
    const body = JSON.parse(verified.payload);
    expect(body.user.emailVerifiedAt).toBeTruthy();
    expect(body.user.isAdmin).toBe(false);
  });

  it('rejects an invite from a non-admin', async () => {
    const email = `${EMAIL_PREFIX}plain-${randomUUID()}@example.test`;
    const { accessToken } = await startSession(email);
    const response = await inject({
      method: 'POST',
      url: '/auth/invite',
      payload: { email: `${EMAIL_PREFIX}target-${randomUUID()}@example.test` },
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(response.statusCode).toBe(403);
  });

  it('sets a password, logs in with it, and logout revokes the refresh token', async () => {
    const email = `${EMAIL_PREFIX}password-${randomUUID()}@example.test`;
    const { accessToken, refresh } = await startSession(email);

    const set = await inject({
      method: 'POST',
      url: '/auth/password/set',
      payload: { password: 'correct-horse-1' },
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(set.statusCode).toBe(200);

    const wrong = await inject({ method: 'POST', url: '/auth/password/login', payload: { email, password: 'not-the-password' } });
    expect(wrong.statusCode).toBe(401);

    const login = await inject({ method: 'POST', url: '/auth/password/login', payload: { email, password: 'correct-horse-1' } });
    expect(login.statusCode).toBe(200);
    expect(JSON.parse(login.payload).accessToken).toBeTruthy();
    expect(JSON.parse(login.payload).user.passwordHash).toBeUndefined();

    const logout = await inject({
      method: 'POST',
      url: '/auth/logout',
      headers: { authorization: `Bearer ${accessToken}`, cookie: `refresh_token=${refresh}` },
    });
    expect(logout.statusCode).toBe(204);

    const afterLogout = await inject({ method: 'POST', url: '/auth/refresh', headers: { cookie: `refresh_token=${refresh}` } });
    expect(afterLogout.statusCode).toBe(401);
  });

  it('rejects a password shorter than the minimum', async () => {
    const email = `${EMAIL_PREFIX}short-${randomUUID()}@example.test`;
    const { accessToken } = await startSession(email);
    const response = await inject({
      method: 'POST',
      url: '/auth/password/set',
      payload: { password: 'short' },
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(response.statusCode).toBe(422);
  });
});
