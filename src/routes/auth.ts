import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import argon2 from 'argon2';
import { requireUser } from '../auth/authorization.js';
import { sendInviteEmail, sendMagicLinkEmail } from '../auth/mailer.js';
import {
  assertPasswordLength,
  consumeToken,
  isLocalAuthConfigured,
  isValidEmail,
  issueRefreshToken,
  issueToken,
  normalizeEmail,
  revokeAllRefreshTokens,
  revokeRefreshToken,
  RefreshTokenReuseError,
  rotateRefreshToken,
  signLocalAccess,
} from '../auth/tokens.js';
import { config, refreshCookieSecure, requestIsSecure } from '../config.js';
import { withTransaction } from '../db/pool.js';
import { ConflictError, ForbiddenError, RateLimitError, UnauthorizedError, ValidationError } from '../domain/errors.js';
import {
  createUser,
  findUserByEmail,
  getUser,
  markEmailVerified,
  setPasswordHash,
} from '../repositories/users.js';

const REFRESH_COOKIE = 'refresh_token';

const emailBody = { type: 'object', required: ['email'], additionalProperties: false, properties: { email: { type: 'string', format: 'email', maxLength: 320 } } };
const tokenBody = { type: 'object', required: ['token'], additionalProperties: false, properties: { token: { type: 'string', minLength: 1, maxLength: 512 } } };
const passwordBody = { type: 'object', required: ['password'], additionalProperties: false, properties: { password: { type: 'string', minLength: 1, maxLength: 1024 } } };
const loginBody = {
  type: 'object',
  required: ['email', 'password'],
  additionalProperties: false,
  properties: { email: { type: 'string', format: 'email', maxLength: 320 }, password: { type: 'string', minLength: 1, maxLength: 1024 } },
};

// NOTE: throttle state is in-process only (single-instance deployments).
// Multi-instance deployments need a shared store (e.g. Redis) — see handoff.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUESTS = 5;
const throttle = new Map<string, number[]>();

function checkThrottle(key: string): boolean {
  const now = Date.now();
  const hits = (throttle.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (hits.length >= MAX_REQUESTS) {
    throttle.set(key, hits);
    return false;
  }
  hits.push(now);
  throttle.set(key, hits);
  return true;
}

function clientIp(request: FastifyRequest): string {
  return request.ip ?? 'unknown';
}

// Precomputed dummy hash so password login timing does not leak whether an
// account exists / has a password.
const DUMMY_PASSWORD_HASH = '$argon2id$v=19$m=65536,t=3,p=4$K5jbeQE5tpLdgUkgHOiZvw$5ru8oFf5WPCkRRgB9ykwSifHkONH3NdvIjn7zf7sghc';

function setRefreshCookie(request: FastifyRequest, reply: FastifyReply, raw: string): void {
  // Secure cookies are dropped by browsers over plain http://<LAN-IP> (only
  // localhost is a trustworthy exception). When the same origin must also
  // work over http, COOKIE_SECURE=false keeps the cookie usable; behind the
  // TLS proxy the forwarded scheme may be https even though this hop is http,
  // and that also means the cookie will be stored.
  reply.setCookie(REFRESH_COOKIE, raw, {
    httpOnly: true,
    path: '/auth',
    sameSite: 'lax',
    secure: refreshCookieSecure(config) && (config.NODE_ENV === 'production' || requestIsSecure(request)),
    maxAge: 30 * 24 * 60 * 60,
  });
}

async function establishSession(request: FastifyRequest, reply: FastifyReply, userId: string, email?: string) {
  const accessToken = await signLocalAccess(userId, email);
  const refreshToken = await issueRefreshToken(userId);
  setRefreshCookie(request, reply, refreshToken);
  return accessToken;
}

function readEmailBody(request: FastifyRequest): string {
  const body = request.body as { email?: unknown } | undefined;
  if (typeof body?.email !== 'string') throw new ValidationError('email is required');
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) throw new ValidationError('invalid email');
  return email;
}

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.get('/auth/me', { preHandler: app.authenticate }, async (request) => {
    const user = requireUser(request.user);
    return getUser(user.id);
  });

  // Magic link: single flow for login, password reset, and (open registration
  // when enabled) signup. Always 202 generic — no account enumeration.
  app.post('/auth/magic-link', { schema: { body: emailBody } }, async (request, reply) => {
    const email = readEmailBody(request);
    const key = `magic:${email}:${clientIp(request)}`;
    if (!checkThrottle(key)) return reply.code(202).send({ ok: true });
    if (!isLocalAuthConfigured()) return reply.code(202).send({ ok: true });

    const existing = await findUserByEmail(email);
    let userId = existing?.id;
    if (!userId) {
      if (!config.ALLOW_REGISTRATION) return reply.code(202).send({ ok: true });
      const created = await createUser(email);
      userId = created.id;
    } else if (existing?.retiredAt) {
      return reply.code(202).send({ ok: true });
    }

    const raw = await issueToken(userId, 'login', 15);
    const url = `${config.APP_BASE_URL}/auth/verify?token=${encodeURIComponent(raw)}`;
    await sendMagicLinkEmail({ to: email, url, purpose: 'login' });
    return reply.code(202).send({ ok: true });
  });

  app.post('/auth/verify', { schema: { body: tokenBody } }, async (request, reply) => {
    const body = request.body as { token?: unknown } | undefined;
    if (typeof body?.token !== 'string' || !body.token) throw new ValidationError('token is required');
    const consumed = await consumeToken(body.token);
    const user = await getUser(consumed.userId);
    if (!user || user.retiredAt) throw new UnauthorizedError('invalid or expired token');
    // Re-read after the invite marks the address verified, so the response does
    // not carry a stale `emailVerifiedAt`.
    let sessionUser = user;
    if (consumed.purpose === 'invite') {
      await markEmailVerified(user.id);
      sessionUser = (await getUser(user.id)) ?? user;
    }
    const accessToken = await establishSession(request, reply, sessionUser.id, sessionUser.email);
    return { accessToken, user: sessionUser };
  });

  app.post('/auth/password/login', { schema: { body: loginBody } }, async (request, reply) => {
    const body = request.body as { email?: unknown; password?: unknown } | undefined;
    if (typeof body?.email !== 'string' || typeof body?.password !== 'string' || !body.password) {
      throw new UnauthorizedError('invalid credentials');
    }
    const email = normalizeEmail(body.email);
    if (!checkThrottle(`pwlogin:${email}:${clientIp(request)}`)) throw new RateLimitError();

    const user = await findUserByEmail(email);
    const hash = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
    let ok = false;
    try { ok = await argon2.verify(hash, body.password); } catch { ok = false; }
    if (!user || user.retiredAt || !user.passwordHash || !ok) throw new UnauthorizedError('invalid credentials');

    const { passwordHash: _pw, ...publicUser } = user;
    void _pw;
    const accessToken = await establishSession(request, reply, user.id, user.email);
    return { accessToken, user: publicUser };
  });

  app.post('/auth/password/set', { preHandler: app.authenticate, schema: { body: passwordBody } }, async (request) => {
    const user = requireUser(request.user);
    const body = request.body as { password?: unknown } | undefined;
    if (typeof body?.password !== 'string' || !body.password) throw new ValidationError('password is required');
    try {
      assertPasswordLength(body.password);
    } catch (error) {
      throw new ValidationError(error instanceof Error ? error.message : 'invalid password');
    }
    const hash = await argon2.hash(body.password, { type: argon2.argon2id });
    await setPasswordHash(user.id, hash);
    return { ok: true };
  });

  app.post('/auth/refresh', async (request, reply) => {
    const raw = request.cookies?.[REFRESH_COOKIE];
    if (!raw) throw new UnauthorizedError('refresh token required');
    let rotated: { userId: string; refreshToken: string };
    try {
      rotated = await withTransaction((client) => rotateRefreshToken(raw, client));
    } catch (error) {
      // The rotation transaction rolls back, so revocation on token theft has to
      // run on its own connection to persist.
      if (error instanceof RefreshTokenReuseError) await revokeAllRefreshTokens(error.userId);
      throw error;
    }
    const user = await getUser(rotated.userId);
    if (!user || user.retiredAt) throw new UnauthorizedError('invalid refresh token');
    const accessToken = await signLocalAccess(user.id, user.email);
    setRefreshCookie(request, reply, rotated.refreshToken);
    return { accessToken, user };
  });

  app.post('/auth/logout', { preHandler: app.authenticate }, async (request, reply) => {
    requireUser(request.user);
    const raw = request.cookies?.[REFRESH_COOKIE];
    if (raw) await revokeRefreshToken(raw);
    reply.clearCookie(REFRESH_COOKIE, { path: '/auth' });
    return reply.code(204).send();
  });

  app.post('/auth/invite', { preHandler: app.authenticate, schema: { body: emailBody } }, async (request, reply) => {
    const actor = requireUser(request.user);
    if (!actor.isAdmin) throw new ForbiddenError('admin required');
    const email = readEmailBody(request);
    if (!checkThrottle(`invite:${email}:${clientIp(request)}`)) throw new RateLimitError();

    const existing = await findUserByEmail(email);
    if (existing?.retiredAt) throw new ConflictError('user is retired');
    if (existing && existing.emailVerifiedAt) throw new ConflictError('user already exists');

    const userId = existing?.id ?? (await createUser(email)).id;
    const raw = await issueToken(userId, 'invite', 7 * 24 * 60);
    const url = `${config.APP_BASE_URL}/auth/verify?token=${encodeURIComponent(raw)}`;
    await sendInviteEmail({ to: email, url, purpose: 'invite' });
    return reply.code(202).send({ ok: true });
  });
};
