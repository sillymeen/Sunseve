import { createHash, randomBytes } from 'node:crypto';
import type pg from 'pg';
import { pool } from '../db/pool.js';
import { UnauthorizedError } from '../domain/errors.js';
import { config } from '../config.js';

// --- Pure helpers (unit-testable without DB) ---

export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export function generateRawToken(): string {
  return randomBytes(32).toString('base64url');
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return email.length <= 254 && EMAIL_RE.test(email);
}

export const MIN_PASSWORD_LENGTH = 10;

export function assertPasswordLength(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
}

// --- Magic-link / invite / reset tokens (DB-backed, hashed at rest) ---

export type TokenPurpose = 'login' | 'invite' | 'password_reset';

export async function issueToken(
  userId: string,
  purpose: TokenPurpose,
  ttlMinutes = 15,
  client: Pick<pg.Pool, 'query'> | pg.PoolClient = pool,
): Promise<string> {
  const raw = generateRawToken();
  await client.query(
    'INSERT INTO sunseve.auth_tokens (id, user_id, purpose, token_hash, expires_at) VALUES (gen_random_uuid(), $1, $2, $3, now() + ($4::int * interval \'1 minute\'))',
    [userId, purpose, hashToken(raw), ttlMinutes],
  );
  return raw;
}

/**
 * Atomically consume a one-time token. The UPDATE ... WHERE consumed_at IS NULL
 * guard makes concurrent double-spend impossible (race-safe single-use).
 */
export async function consumeToken(
  raw: string,
  client: Pick<pg.Pool, 'query'> | pg.PoolClient = pool,
): Promise<{ userId: string; purpose: TokenPurpose }> {
  const result = await client.query<{ user_id: string; purpose: TokenPurpose }>(
    `UPDATE sunseve.auth_tokens SET consumed_at = now()
     WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > now()
     RETURNING user_id, purpose`,
    [hashToken(raw)],
  );
  const row = result.rows[0];
  if (!row) throw new UnauthorizedError('invalid or expired token');
  return { userId: row.user_id, purpose: row.purpose };
}

// --- Local access JWT (HS256, 15 min) ---

import { SignJWT, jwtVerify, type JWTPayload } from 'jose';

const LOCAL_ISSUER = 'sunseve-local';

function localKey(): Uint8Array {
  if (!config.AUTH_SECRET) throw new UnauthorizedError('local authentication is not configured');
  return new TextEncoder().encode(config.AUTH_SECRET);
}

export async function signLocalAccess(userId: string, email?: string): Promise<string> {
  return new SignJWT(email ? { email } : {})
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(LOCAL_ISSUER)
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(localKey());
}

export async function verifyLocalAccess(token: string): Promise<{ userId: string; email?: string; claims: JWTPayload }> {
  try {
    const { payload } = await jwtVerify(token, localKey(), { algorithms: ['HS256'], issuer: LOCAL_ISSUER });
    if (!payload.sub) throw new UnauthorizedError('token has no subject');
    return { userId: payload.sub, email: typeof payload.email === 'string' ? payload.email : undefined, claims: payload };
  } catch (error) {
    if (error instanceof UnauthorizedError) throw error;
    throw new UnauthorizedError('invalid local token');
  }
}

export function isLocalAuthConfigured(): boolean {
  return Boolean(config.AUTH_SECRET);
}

// --- Refresh tokens (opaque, hashed, rotating, reuse = theft) ---

const REFRESH_TTL_DAYS = 30;

export async function issueRefreshToken(
  userId: string,
  client: Pick<pg.Pool, 'query'> | pg.PoolClient = pool,
): Promise<string> {
  const raw = generateRawToken();
  await client.query(
    'INSERT INTO sunseve.refresh_tokens (id, user_id, token_hash, expires_at) VALUES (gen_random_uuid(), $1, $2, now() + ($3::int * interval \'1 day\'))',
    [userId, hashToken(raw), REFRESH_TTL_DAYS],
  );
  return raw;
}

export async function revokeRefreshToken(raw: string): Promise<void> {
  await pool.query('UPDATE sunseve.refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [hashToken(raw)]);
}

// Reuse of a rotated token means the token leaked. The caller must revoke every
// refresh token for the user outside the rolled-back rotation transaction.
export class RefreshTokenReuseError extends UnauthorizedError {
  constructor(public readonly userId: string) {
    super('refresh token reuse detected');
  }
}

export async function revokeAllRefreshTokens(userId: string): Promise<void> {
  await pool.query('UPDATE sunseve.refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
}

/**
 * Rotate a refresh token. Revoked-token reuse signals theft: revoke every
 * refresh token for the user, then reject.
 */
export async function rotateRefreshToken(
  raw: string,
  client: Pick<pg.Pool, 'query'> | pg.PoolClient = pool,
): Promise<{ userId: string; refreshToken: string }> {
  const hash = hashToken(raw);
  const existing = await client.query<{ id: string; user_id: string; revoked_at: Date | null; expires_at: Date }>(
    'SELECT id, user_id, revoked_at, expires_at FROM sunseve.refresh_tokens WHERE token_hash = $1',
    [hash],
  );
  const row = existing.rows[0];
  if (!row) throw new UnauthorizedError('invalid refresh token');
  if (row.revoked_at) throw new RefreshTokenReuseError(row.user_id);
  if (new Date(row.expires_at).getTime() <= Date.now()) throw new UnauthorizedError('refresh token expired');

  const nextRaw = generateRawToken();
  const rotated = await client.query<{ id: string }>(
    `UPDATE sunseve.refresh_tokens SET revoked_at = now()
     WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
     RETURNING id`,
    [hash],
  );
  if (!rotated.rows[0]) throw new UnauthorizedError('invalid refresh token');
  const inserted = await client.query<{ id: string }>(
    'INSERT INTO sunseve.refresh_tokens (id, user_id, token_hash, expires_at) VALUES (gen_random_uuid(), $1, $2, now() + ($3::int * interval \'1 day\')) RETURNING id',
    [row.user_id, hashToken(nextRaw), REFRESH_TTL_DAYS],
  );
  await client.query('UPDATE sunseve.refresh_tokens SET replaced_by = $1 WHERE id = $2', [inserted.rows[0].id, rotated.rows[0].id]);
  return { userId: row.user_id, refreshToken: nextRaw };
}
