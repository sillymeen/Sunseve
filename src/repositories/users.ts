import type pg from 'pg';
import { pool } from '../db/pool.js';
import { UnauthorizedError } from '../domain/errors.js';
import type { AuthenticatedUser } from '../domain/types.js';

export async function resolveExternalUser(provider: string, subject: string, client?: pg.PoolClient): Promise<AuthenticatedUser> {
  const db = client ?? pool;
  const result = await db.query<{ id: string; retired_at: Date | null }>(
    `SELECT u.id, u.retired_at FROM sunseve.external_auth_mappings m JOIN sunseve.users u ON u.id = m.user_id WHERE m.provider = $1 AND m.subject = $2`,
    [provider, subject],
  );
  const row = result.rows[0];
  if (!row || row.retired_at) throw new UnauthorizedError('external identity is not mapped to an active user');
  await db.query('UPDATE sunseve.external_auth_mappings SET last_seen_at = now() WHERE provider = $1 AND subject = $2', [provider, subject]);
  return { id: row.id, provider, subject };
}

export async function getUser(id: string, client?: pg.PoolClient): Promise<{ id: string; email: string; displayName: string | null; retiredAt: Date | null } | null> {
  const db = client ?? pool;
  const result = await db.query('SELECT id, email, display_name, retired_at FROM sunseve.users WHERE id = $1', [id]);
  const row = result.rows[0];
  return row ? { id: row.id, email: row.email, displayName: row.display_name, retiredAt: row.retired_at } : null;
}
