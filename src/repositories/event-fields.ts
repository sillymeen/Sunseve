import { pool, withTransaction } from '../db/pool.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../domain/errors.js';
import { cursorPair, slicePage } from '../domain/pagination.js';
import { dedupeReferences, extractReferences } from '../validation/references.js';
import { findVersion } from './datatypes.js';
import { effectiveConstraints, validateRequiredValue, validateValue } from '../validation/datatype.js';
import { validateConstraintOverrides } from '../validation/constraints.js';
import { assertReferencesExist } from './references.js';
import type { ConstraintSet, JsonValue } from '../domain/types.js';

// Shared projection so every field response has the same shape.
const fieldSelect = `SELECT f.id, f.event_id AS "eventId", f.field_key AS "fieldKey", f.label, f.datatype_version_id AS "datatypeVersionId", f.constraint_overrides AS "constraintOverrides", f.position, v.value, (v.event_field_id IS NOT NULL) AS "hasValue" FROM sunseve.event_fields f JOIN sunseve.events e ON e.id = f.event_id LEFT JOIN sunseve.event_field_values v ON v.event_field_id = f.id`;

// `ownerOnly` hides public events that the actor does not own, for routes that
// only serve owners.
export async function getField(fieldId: string, actorId: string, ownerOnly = false): Promise<unknown> {
  const result = await pool.query(`${fieldSelect} WHERE f.id = $1 AND e.state <> 'soft_deleted' AND (e.owner_id = $2 OR (NOT $3 AND e.visibility = 'public'))`, [fieldId, actorId, ownerOnly]);
  return result.rows[0] ?? null;
}

// Ordered by (position, field_key); both are in the cursor. field_key is unique
// per event, so the order is total without a third key.
export async function listFields(eventId: string, actorId: string, page: { limit: number; cursor: Array<string | number> | null }): Promise<{ items: unknown[]; nextCursor: string | null }> {
  const cursor = cursorPair(page.cursor);
  const result = await pool.query(
    `${fieldSelect} WHERE f.event_id = $1 AND e.state <> 'soft_deleted' AND (e.owner_id = $2 OR e.visibility = 'public') AND ($3::integer IS NULL OR (f.position, f.field_key) > ($3::integer, $4::text)) ORDER BY f.position, f.field_key LIMIT $5`,
    [eventId, actorId, cursor?.[0] ?? null, cursor?.[1] ?? null, page.limit + 1],
  );
  return slicePage(result.rows, page.limit, (row: { position: number; fieldKey: string }) => [row.position, row.fieldKey]);
}

export async function createField(eventId: string, actorId: string, input: { fieldKey: string; label?: string; datatypeVersionId: string; constraintOverrides?: unknown; position?: number; value?: JsonValue }): Promise<unknown> {
  return withTransaction(async (client) => {
    const event = await client.query<{ owner_id: string; state: string }>('SELECT owner_id, state FROM sunseve.events WHERE id = $1', [eventId]);
    if (!event.rows[0]) throw new NotFoundError('event not found');
    if (event.rows[0].owner_id !== actorId) throw new ForbiddenError();
    if (event.rows[0].state === 'soft_deleted') throw new ConflictError('event is soft-deleted');
    const version = await findVersion(input.datatypeVersionId, client);
    const constraints = effectiveConstraints(version, input.constraintOverrides);
    const value = input.value === undefined ? validateRequiredValue(version, input.constraintOverrides, undefined) : (validateValue(version, input.constraintOverrides, input.value), input.value);
    const field = await client.query('INSERT INTO sunseve.event_fields (event_id, field_key, label, datatype_version_id, constraint_overrides, position) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, event_id AS "eventId", field_key AS "fieldKey", label, datatype_version_id AS "datatypeVersionId", constraint_overrides AS "constraintOverrides", position', [eventId, input.fieldKey, input.label ?? null, input.datatypeVersionId, input.constraintOverrides ?? {}, input.position ?? 0]);
    if (value !== undefined) await writeValue(client, field.rows[0].id, value, constraints, actorId);
    return { ...field.rows[0], value: value ?? null, hasValue: value !== undefined };
  });
}

// The datatype version is immutable. Owner may change the label, position, or
// constraint overrides; the new overrides must still accept the stored value.
export async function updateField(fieldId: string, actorId: string, patch: { label?: string | null; position?: number; constraintOverrides?: unknown }): Promise<unknown> {
  return withTransaction(async (client) => {
    const current = await client.query<{ datatype_version_id: string; constraint_overrides: ConstraintSet; owner_id: string; state: string; has_value: boolean; stored_value: JsonValue; label: string | null; position: number }>(
      'SELECT f.datatype_version_id, f.constraint_overrides, f.label, f.position, e.owner_id, e.state, v.value AS stored_value, (v.event_field_id IS NOT NULL) AS has_value FROM sunseve.event_fields f JOIN sunseve.events e ON e.id = f.event_id LEFT JOIN sunseve.event_field_values v ON v.event_field_id = f.id WHERE f.id = $1',
      [fieldId],
    );
    const row = current.rows[0];
    if (!row || row.state === 'soft_deleted') throw new NotFoundError('field not found');
    if (row.owner_id !== actorId) throw new ForbiddenError();
    let overrides = row.constraint_overrides;
    if (patch.constraintOverrides !== undefined) {
      overrides = validateConstraintOverrides(patch.constraintOverrides);
      const version = await findVersion(row.datatype_version_id, client);
      // Validate the stored value now, not on next write: a narrower constraint
      // must not leave data that the contract says is invalid.
      if (row.has_value) validateValue(version, overrides, row.stored_value);
      else effectiveConstraints(version, overrides);
    }
    await client.query('UPDATE sunseve.event_fields SET label = $2, position = $3, constraint_overrides = $4 WHERE id = $1', [fieldId, 'label' in patch ? patch.label : row.label, patch.position ?? row.position, overrides]);
    const result = await client.query(`${fieldSelect} WHERE f.id = $1`, [fieldId]);
    return result.rows[0];
  });
}

export async function deleteField(fieldId: string, actorId: string): Promise<void> {
  await withTransaction(async (client) => {
    const found = await client.query<{ owner_id: string; state: string }>('SELECT e.owner_id, e.state FROM sunseve.event_fields f JOIN sunseve.events e ON e.id = f.event_id WHERE f.id = $1', [fieldId]);
    const row = found.rows[0];
    if (!row || row.state === 'soft_deleted') throw new NotFoundError('field not found');
    if (row.owner_id !== actorId) throw new ForbiddenError();
    // Values, reference rows, and layout cells cascade from the foreign keys.
    await client.query('DELETE FROM sunseve.event_fields WHERE id = $1', [fieldId]);
  });
}

export async function setFieldValue(fieldId: string, actorId: string, value: JsonValue | undefined): Promise<void> {
  await withTransaction(async (client) => {
    const result = await client.query<{ owner_id: string; datatype_version_id: string; constraint_overrides: unknown }>('SELECT e.owner_id, f.datatype_version_id, f.constraint_overrides FROM sunseve.event_fields f JOIN sunseve.events e ON e.id = f.event_id WHERE f.id = $1 AND e.state <> \'soft_deleted\'', [fieldId]);
    if (!result.rows[0]) throw new NotFoundError('field not found');
    if (result.rows[0].owner_id !== actorId) throw new ForbiddenError();
    if (value === undefined) {
      await client.query('DELETE FROM sunseve.event_field_values WHERE event_field_id = $1', [fieldId]);
      await client.query('DELETE FROM sunseve.event_reference_index WHERE event_field_id = $1', [fieldId]);
      return;
    }
    const version = await findVersion(result.rows[0].datatype_version_id, client);
    const constraints = validateValue(version, result.rows[0].constraint_overrides, value);
    await writeValue(client, fieldId, value, constraints, actorId);
  });
}

async function writeValue(client: import('pg').PoolClient, fieldId: string, value: JsonValue, constraints: ConstraintSet, actorId: string): Promise<void> {
  await client.query(`INSERT INTO sunseve.event_field_values (event_field_id, value) VALUES ($1, $2) ON CONFLICT (event_field_id) DO UPDATE SET value = EXCLUDED.value`, [fieldId, JSON.stringify(value)]);
  await client.query('DELETE FROM sunseve.event_reference_index WHERE event_field_id = $1', [fieldId]);
  const refs = dedupeReferences(extractReferences(value));
  if (!constraints.looseReferences) await assertReferencesExist(client, refs, actorId);
  for (const ref of refs) await client.query('INSERT INTO sunseve.event_reference_index (event_field_id, array_index, target_kind, target_id, value_fragment) VALUES ($1, $2, $3, $4, $5)', [fieldId, ref.arrayIndex, ref.targetKind, ref.targetId, JSON.stringify(ref.valueFragment)]);
}
