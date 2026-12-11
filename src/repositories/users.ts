import type pg from 'pg';
import { pool } from '../db/pool.js';
import { UnauthorizedError } from '../domain/errors.js';
import type { AuthenticatedUser } from '../domain/types.js';

type Queryable = Pick<pg.Pool, 'query'> | pg.PoolClient;

export interface UserRow {
  id: string;
  email: string;
  displayName: string | null;
  retiredAt: Date | null;
  emailVerifiedAt: Date | null;
  isAdmin: boolean;
  hasPassword: boolean;
}

function toUserRow(row: Record<string, unknown>): UserRow {
  return {
    id: row.id as string,
    email: row.email as string,
    displayName: (row.display_name as string | null) ?? null,
    retiredAt: (row.retired_at as Date | null) ?? null,
    emailVerifiedAt: (row.email_verified_at as Date | null) ?? null,
    isAdmin: Boolean(row.is_admin),
    hasPassword: Boolean(row.password_hash),
  };
}

export async function resolveExternalUser(provider: string, subject: string, client?: pg.PoolClient): Promise<AuthenticatedUser> {
  const db = client ?? pool;
  const result = await db.query<{ id: string; retired_at: Date | null; email: string | null; is_admin: boolean | null }>(
    `SELECT u.id, u.retired_at, u.email, u.is_admin FROM sunseve.external_auth_mappings m JOIN sunseve.users u ON u.id = m.user_id WHERE m.provider = $1 AND m.subject = $2`,
    [provider, subject],
  );
  const row = result.rows[0];
  if (!row || row.retired_at) throw new UnauthorizedError('external identity is not mapped to an active user');
  await db.query('UPDATE sunseve.external_auth_mappings SET last_seen_at = now() WHERE provider = $1 AND subject = $2', [provider, subject]);
  return { id: row.id, provider, subject, email: row.email ?? undefined, isAdmin: Boolean(row.is_admin) };
}

export async function getUser(id: string, client?: Queryable): Promise<UserRow | null> {
  const db = client ?? pool;
  const result = await db.query('SELECT id, email, display_name, retired_at, email_verified_at, is_admin, password_hash FROM sunseve.users WHERE id = $1', [id]);
  const row = result.rows[0];
  return row ? toUserRow(row as Record<string, unknown>) : null;
}

/** Resolve a local user for the auth plugin (active users only). */
export async function getActiveLocalUser(id: string): Promise<AuthenticatedUser | null> {
  const user = await getUser(id);
  if (!user || user.retiredAt) return null;
  return { id: user.id, provider: 'local', subject: user.id, email: user.email, isAdmin: user.isAdmin };
}

export async function findUserByEmail(email: string, client?: Queryable): Promise<(UserRow & { passwordHash: string | null }) | null> {
  const db = client ?? pool;
  const result = await db.query('SELECT id, email, display_name, retired_at, email_verified_at, is_admin, password_hash FROM sunseve.users WHERE lower(email) = lower($1)', [email]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return { ...toUserRow(row), passwordHash: (row.password_hash as string | null) ?? null };
}

export async function createUser(email: string, client?: Queryable): Promise<UserRow> {
  const db = client ?? pool;
  const result = await db.query(
    'INSERT INTO sunseve.users (email) VALUES ($1) RETURNING id, email, display_name, retired_at, email_verified_at, is_admin, password_hash',
    [email],
  );
  return toUserRow(result.rows[0] as Record<string, unknown>);
}

export async function setPasswordHash(userId: string, hash: string, client?: Queryable): Promise<void> {
  const db = client ?? pool;
  await db.query('UPDATE sunseve.users SET password_hash = $2 WHERE id = $1', [userId, hash]);
}

export async function markEmailVerified(userId: string, client?: Queryable): Promise<void> {
  const db = client ?? pool;
  await db.query('UPDATE sunseve.users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1', [userId]);
}

export async function touchUserLastSeen(userId: string, client?: Queryable): Promise<void> {
  // No last_seen_at column on users in 001/002 (external mappings track their
  // own); kept as a deliberate no-op so callers can touch uniformly.
  void userId; void client;
}

export async function setUserAdmin(userId: string, isAdmin: boolean, client?: Queryable): Promise<void> {
  const db = client ?? pool;
  await db.query('UPDATE sunseve.users SET is_admin = $2 WHERE id = $1', [userId, isAdmin]);
}
