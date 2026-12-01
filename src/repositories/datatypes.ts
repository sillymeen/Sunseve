import { pool, withTransaction } from '../db/pool.js';
import type pg from 'pg';
import { ConflictError, NotFoundError } from '../domain/errors.js';
import type { DatatypeVersion } from '../domain/types.js';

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
  return withTransaction(async (client) => {
    try {
      const family = await client.query('INSERT INTO sunseve.datatype_families (key, display_name, kind, base_kind, created_by) VALUES ($1, $2, \'custom\', $3, $4) RETURNING id, key, display_name AS "displayName", kind, base_kind AS "baseKind", created_by AS "createdBy"', [input.key, input.displayName, input.baseKind, input.createdBy]);
      const version = await client.query('INSERT INTO sunseve.datatype_versions (datatype_family_id, version, definition, default_constraints) VALUES ($1, 1, $2, $3) RETURNING id, version, definition, default_constraints AS "defaultConstraints"', [family.rows[0].id, input.definition ?? { baseKind: input.baseKind }, input.defaultConstraints ?? {}]);
      return { ...family.rows[0], versions: [version.rows[0]] };
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new ConflictError('datatype key already exists');
      throw error;
    }
  });
}

export async function createVersion(familyId: string, definition: object, defaultConstraints: object): Promise<unknown> {
  return withTransaction(async (client) => {
    const current = await client.query<{ max: number | null }>('SELECT MAX(version)::int AS max FROM sunseve.datatype_versions WHERE datatype_family_id = $1', [familyId]);
    if (current.rows[0].max === null) throw new NotFoundError('datatype family not found');
    const result = await client.query('INSERT INTO sunseve.datatype_versions (datatype_family_id, version, definition, default_constraints) VALUES ($1, $2, $3, $4) RETURNING id, version, definition, default_constraints AS "defaultConstraints"', [familyId, current.rows[0].max + 1, definition, defaultConstraints]);
    return result.rows[0];
  });
}
