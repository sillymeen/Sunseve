-- 003: subtree restore (ADR 0005 promises recovery) plus a search-path fix for
-- the delete function from 001.
--
-- Fix: `soft_delete_event` referred to `events` and `users` without a schema.
-- PL/pgSQL resolves those names at run time with the caller's search_path,
-- which for the app is not `sunseve`, so every DELETE /events/:id failed with
-- `relation "events" does not exist`. The function below is the same logic with
-- qualified names.
--
-- Restore: one cascade stamps every row it touches with the same `deleted_at`,
-- because `now()` is fixed for the transaction. Restore uses that value as the
-- marker of the delete: it returns the root and exactly the descendants of that
-- cascade. Descendants that were already soft-deleted before the cascade keep
-- their older `deleted_at` and stay deleted.

-- Up Migration

CREATE OR REPLACE FUNCTION sunseve.soft_delete_event(p_event_id uuid, p_actor_id uuid)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
    changed_count integer;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM sunseve.events WHERE id = p_event_id) THEN
        RAISE EXCEPTION 'event % does not exist', p_event_id;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM sunseve.users WHERE id = p_actor_id AND retired_at IS NULL) THEN
        RAISE EXCEPTION 'actor % is not an active user', p_actor_id;
    END IF;

    WITH RECURSIVE subtree(id) AS (
        SELECT id FROM sunseve.events WHERE id = p_event_id
        UNION ALL
        SELECT child.id
        FROM sunseve.events child
        JOIN subtree parent ON child.parent_id = parent.id
    )
    UPDATE sunseve.events e
       SET state = 'soft_deleted', deleted_at = COALESCE(e.deleted_at, now()), deleted_by = p_actor_id
     WHERE e.id IN (SELECT id FROM subtree)
       AND e.state <> 'soft_deleted';

    GET DIAGNOSTICS changed_count = ROW_COUNT;
    RETURN changed_count;
END;
$$;

CREATE OR REPLACE FUNCTION sunseve.restore_event(p_event_id uuid)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
    target_deleted_at timestamptz;
    changed_count integer;
BEGIN
    SELECT deleted_at INTO target_deleted_at
    FROM sunseve.events
    WHERE id = p_event_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'event % does not exist', p_event_id;
    END IF;

    -- Nothing to restore: the event is live.
    IF target_deleted_at IS NULL THEN
        RETURN 0;
    END IF;

    WITH RECURSIVE subtree(id) AS (
        SELECT id FROM sunseve.events WHERE id = p_event_id
        UNION ALL
        SELECT child.id
        FROM sunseve.events child
        JOIN subtree parent ON child.parent_id = parent.id
        WHERE child.deleted_at = target_deleted_at
    )
    UPDATE sunseve.events e
       SET state = 'active', deleted_at = NULL, deleted_by = NULL
     WHERE e.id IN (SELECT id FROM subtree)
       AND e.state = 'soft_deleted'
       AND e.deleted_at = target_deleted_at;

    GET DIAGNOSTICS changed_count = ROW_COUNT;
    RETURN changed_count;
END;
$$;

-- Down Migration

DROP FUNCTION IF EXISTS sunseve.restore_event(uuid);

-- Back to the 001 body, unqualified names included.
CREATE OR REPLACE FUNCTION sunseve.soft_delete_event(p_event_id uuid, p_actor_id uuid)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
    changed_count integer;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM events WHERE id = p_event_id) THEN
        RAISE EXCEPTION 'event % does not exist', p_event_id;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_actor_id AND retired_at IS NULL) THEN
        RAISE EXCEPTION 'actor % is not an active user', p_actor_id;
    END IF;

    WITH RECURSIVE subtree(id) AS (
        SELECT id FROM events WHERE id = p_event_id
        UNION ALL
        SELECT child.id
        FROM events child
        JOIN subtree parent ON child.parent_id = parent.id
    )
    UPDATE events e
       SET state = 'soft_deleted', deleted_at = COALESCE(e.deleted_at, now()), deleted_by = p_actor_id
     WHERE e.id IN (SELECT id FROM subtree)
       AND e.state <> 'soft_deleted';

    GET DIAGNOSTICS changed_count = ROW_COUNT;
    RETURN changed_count;
END;
$$;
