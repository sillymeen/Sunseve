import { pool, withTransaction } from '../db/pool.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../domain/errors.js';
import { extractReferences } from '../validation/references.js';
import { findVersion } from './datatypes.js';
import { validateRequiredValue, validateValue } from '../validation/datatype.js';
import type { JsonValue } from '../domain/types.js';

export async function listFields(eventId: string, actorId: string): Promise<unknown[]> {
  const result = await pool.query(`SELECT f.id, f.event_id AS "eventId", f.field_key AS "fieldKey", f.label, f.datatype_version_id AS "datatypeVersionId", f.constraint_overrides AS "constraintOverrides", f.position, v.value, (v.event_field_id IS NOT NULL) AS "hasValue" FROM sunseve.event_fields f JOIN sunseve.events e ON e.id = f.event_id LEFT JOIN sunseve.event_field_values v ON v.event_field_id = f.id WHERE f.event_id = $1 AND e.state <> 'soft_deleted' AND (e.owner_id = $2 OR e.visibility = 'public') ORDER BY f.position, f.field_key`, [eventId, actorId]);
  return result.rows;
}

export async function createField(eventId: string, actorId: string, input: { fieldKey: string; label?: string; datatypeVersionId: string; constraintOverrides?: unknown; position?: number; value?: JsonValue }): Promise<unknown> {
  return withTransaction(async (client) => {
    const event = await client.query<{ owner_id: string; state: string }>('SELECT owner_id, state FROM sunseve.events WHERE id = $1', [eventId]);
    if (!event.rows[0]) throw new NotFoundError('event not found');
    if (event.rows[0].owner_id !== actorId) throw new ForbiddenError();
    if (event.rows[0].state === 'soft_deleted') throw new ConflictError('event is soft-deleted');
    const version = await findVersion(input.datatypeVersionId, client);
    const value = input.value === undefined ? validateRequiredValue(version, input.constraintOverrides, undefined) : (validateValue(version, input.constraintOverrides, input.value), input.value);
    const field = await client.query('INSERT INTO sunseve.event_fields (event_id, field_key, label, datatype_version_id, constraint_overrides, position) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, event_id AS "eventId", field_key AS "fieldKey", label, datatype_version_id AS "datatypeVersionId", constraint_overrides AS "constraintOverrides", position', [eventId, input.fieldKey, input.label ?? null, input.datatypeVersionId, input.constraintOverrides ?? {}, input.position ?? 0]);
    if (value !== undefined) await writeValue(client, field.rows[0].id, value);
    return { ...field.rows[0], value: value ?? null, hasValue: value !== undefined };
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
    validateValue(version, result.rows[0].constraint_overrides, value);
    await writeValue(client, fieldId, value);
  });
}

async function writeValue(client: import('pg').PoolClient, fieldId: string, value: JsonValue): Promise<void> {
  await client.query(`INSERT INTO sunseve.event_field_values (event_field_id, value) VALUES ($1, $2) ON CONFLICT (event_field_id) DO UPDATE SET value = EXCLUDED.value`, [fieldId, JSON.stringify(value)]);
  await client.query('DELETE FROM sunseve.event_reference_index WHERE event_field_id = $1', [fieldId]);
  for (const ref of extractReferences(value)) await client.query('INSERT INTO sunseve.event_reference_index (event_field_id, array_index, target_kind, target_id, value_fragment) VALUES ($1, $2, $3, $4, $5)', [fieldId, ref.arrayIndex, ref.targetKind, ref.targetId, JSON.stringify(ref.valueFragment)]);
}
