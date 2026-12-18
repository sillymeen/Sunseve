import { pool, withTransaction } from '../db/pool.js';
import type pg from 'pg';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../domain/errors.js';
import type { ConstraintSet, DatatypeVersion, JsonValue } from '../domain/types.js';
import { validateConstraintOverrides } from '../validation/constraints.js';
import { resolveBaseKind } from '../validation/datatype.js';

export async function listFamilies(): Promise<unknown[]> {
  const result = await pool.query('SELECT id, key, display_name AS "displayName", kind, base_kind AS "baseKind", created_by AS "createdBy", created_at AS "createdAt", retired_at AS "retiredAt" FROM sunseve.datatype_families WHERE retired_at IS NULL ORDER BY key');
  return result.rows;
}

type Queryable = Pick<pg.Pool, 'query'>;

export async function findVersion(id: string, client: Queryable = pool): Promise<DatatypeVersion> {
  const result = await client.query<DatatypeVersion>('SELECT id, datatype_family_id AS "datatypeFamilyId", version, definition, default_constraints AS "defaultConstraints" FROM sunseve.datatype_versions WHERE id = $1', [id]);
  if (!result.rows[0]) throw new NotFoundError('datatype version not found');
  return result.rows[0];
}

export async function listVersions(familyId: string): Promise<unknown[]> {
  const result = await pool.query('SELECT id, version, definition, default_constraints AS "defaultConstraints", created_at AS "createdAt" FROM sunseve.datatype_versions WHERE datatype_family_id = $1 ORDER BY version', [familyId]);
  return result.rows;
}

export async function createFamily(input: { key: string; displayName: string; baseKind: string; createdBy: string; definition?: object; defaultConstraints?: object }): Promise<unknown> {
  const definition = { ...(input.definition ?? {}), baseKind: input.baseKind } as Record<string, JsonValue>;
  resolveBaseKind(definition);
  if ((input.definition as { baseKind?: JsonValue } | undefined)?.baseKind !== undefined && (input.definition as { baseKind?: JsonValue }).baseKind !== input.baseKind) {
    throw new ValidationError('definition baseKind must match the family baseKind');
  }
  const defaultConstraints: ConstraintSet = validateConstraintOverrides(input.defaultConstraints ?? {});
  return withTransaction(async (client) => {
    try {
      const family = await client.query('INSERT INTO sunseve.datatype_families (key, display_name, kind, base_kind, created_by) VALUES ($1, $2, \'custom\', $3, $4) RETURNING id, key, display_name AS "displayName", kind, base_kind AS "baseKind", created_by AS "createdBy"', [input.key, input.displayName, input.baseKind, input.createdBy]);
      const version = await client.query('INSERT INTO sunseve.datatype_versions (datatype_family_id, version, definition, default_constraints) VALUES ($1, 1, $2, $3) RETURNING id, version, definition, default_constraints AS "defaultConstraints"', [family.rows[0].id, definition, defaultConstraints]);
      return { ...family.rows[0], versions: [version.rows[0]] };
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new ConflictError('datatype key already exists');
      throw error;
    }
  });
}

// Retiring hides a family from `GET /datatypes` and keeps existing fields and
// versions usable. Only the creator or an admin may retire it.
export async function retireFamily(familyId: string, actor: { id: string; isAdmin?: boolean }): Promise<unknown> {
  return withTransaction(async (client) => {
    const found = await client.query<{ created_by: string | null; retired_at: Date | null }>('SELECT created_by, retired_at FROM sunseve.datatype_families WHERE id = $1 FOR UPDATE', [familyId]);
    const row = found.rows[0];
    if (!row) throw new NotFoundError('datatype family not found');
    if (row.created_by !== actor.id && !actor.isAdmin) throw new ForbiddenError('only the creator or an admin can retire a datatype family');
    if (row.retired_at) throw new ConflictError('datatype family is already retired');
    const result = await client.query('UPDATE sunseve.datatype_families SET retired_at = now() WHERE id = $1 RETURNING id, key, display_name AS "displayName", kind, base_kind AS "baseKind", created_by AS "createdBy", created_at AS "createdAt", retired_at AS "retiredAt"', [familyId]);
    return result.rows[0];
  });
}

export async function createVersion(familyId: string, definition: object, defaultConstraints: object): Promise<unknown> {
  resolveBaseKind(definition as Record<string, JsonValue>);
  const constraints: ConstraintSet = validateConstraintOverrides(defaultConstraints);
  return withTransaction(async (client) => {
    // Lock the family row so concurrent version creation cannot compute the
    // same MAX(version) + 1 and hit the unique index.
    const family = await client.query('SELECT id FROM sunseve.datatype_families WHERE id = $1 FOR UPDATE', [familyId]);
    if (!family.rows[0]) throw new NotFoundError('datatype family not found');
    const result = await client.query('INSERT INTO sunseve.datatype_versions (datatype_family_id, version, definition, default_constraints) SELECT $1, COALESCE(MAX(version), 0) + 1, $2, $3 FROM sunseve.datatype_versions WHERE datatype_family_id = $1 RETURNING id, version, definition, default_constraints AS "defaultConstraints"', [familyId, definition, constraints]);
    return result.rows[0];
  });
}
