import type pg from 'pg';
import { ValidationError } from '../domain/errors.js';
import type { ReferenceIndexEntry } from '../domain/types.js';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ADR 0009: strict references are checked in the write transaction. Target ids
 * are not foreign keys, so historical values survive target removal, but a new
 * value must point at a target that exists now. An event target must also be
 * visible to the actor, so a private event of another user cannot be referenced.
 * Loose mode (constraint `looseReferences`) skips this check.
 */
export async function assertReferencesExist(client: pg.PoolClient, refs: ReferenceIndexEntry[], actorId: string): Promise<void> {
  const ids = (kind: string): string[] => [...new Set(refs.filter((ref) => ref.targetKind === kind).map((ref) => ref.targetId))];
  const userIds = ids('user');
  const eventIds = ids('event');
  for (const id of [...userIds, ...eventIds]) {
    if (!UUID_PATTERN.test(id)) throw new ValidationError(`reference target is not a valid id: ${id}`);
  }
  if (userIds.length > 0) {
    const found = await client.query<{ id: string }>('SELECT id FROM sunseve.users WHERE id = ANY($1::uuid[]) AND retired_at IS NULL', [userIds]);
    assertAllFound(userIds, found.rows, 'user');
  }
  if (eventIds.length > 0) {
    const found = await client.query<{ id: string }>('SELECT id FROM sunseve.events WHERE id = ANY($1::uuid[]) AND state <> \'soft_deleted\' AND (owner_id = $2 OR visibility = \'public\')', [eventIds, actorId]);
    assertAllFound(eventIds, found.rows, 'event');
  }
}

function assertAllFound(ids: string[], rows: { id: string }[], kind: string): void {
  const found = new Set(rows.map((row) => row.id));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length > 0) throw new ValidationError(`unknown ${kind} reference: ${missing.join(', ')}`);
}
