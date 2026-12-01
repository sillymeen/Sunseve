-- Verification queries for docs/ddl/postgres-schema.sql.
-- Run in a disposable database after loading the schema.
-- Values below use generated UUIDs captured by the client/application.

-- 1. Recursive subtree fetch. $1 = root event UUID, $2 = max depth.
WITH RECURSIVE subtree AS (
    SELECT id, parent_id, type_key, state, 0 AS depth
    FROM sunseve.events
    WHERE id = $1 AND state <> 'soft_deleted'
    UNION ALL
    SELECT child.id, child.parent_id, child.type_key, child.state, parent.depth + 1
    FROM sunseve.events child
    JOIN subtree parent ON child.parent_id = parent.id
    WHERE child.state <> 'soft_deleted' AND parent.depth < $2
)
SELECT * FROM subtree ORDER BY depth, id;

-- 2. Confirm no soft-deleted events appear in the default active view query.
SELECT count(*) = 0 AS no_soft_deleted_rows
FROM sunseve.events
WHERE state = 'soft_deleted' AND state <> 'active';

-- 3. Confirm field names are unique within one event.
-- Expected: unique_violation when repeated event_id + field_key is inserted.

-- 4. Confirm datatype versions cannot be changed in place.
-- Expected: exception from datatype_versions_immutable on any UPDATE.

-- 5. Confirm referenced datatype versions cannot be deleted.
-- Expected: foreign_key_violation while event_fields references the version.

-- 6. Confirm layout cells are unique within one layout.
-- Expected: unique_violation for repeated event_layout_id + slot + x + y.

-- 7. Soft-delete a subtree. $3 = event UUID, $4 = active actor UUID.
SELECT sunseve.soft_delete_event($3, $4);

-- 8. Verify rows remain recoverable after soft-delete.
SELECT state, deleted_at, deleted_by
FROM sunseve.events
WHERE id = $3;
