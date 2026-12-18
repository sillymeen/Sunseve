-- Sunseve reference PostgreSQL schema. This file is the full current schema:
-- migrations 001 (initial), 002 (local auth), and 003 (restore + fix) applied
-- together, kept in sync by hand. It is a reference binding, not a migration;
-- the app applies schema only from `migrations/` (see `npm run migrate:up`).
-- PostgreSQL 15+ recommended.
-- Dynamic datatype validation runs in the service transaction; JSONB is not a substitute
-- for validating the pinned datatype definition.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS sunseve;
SET search_path = sunseve, public;

CREATE TABLE users (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email           text NOT NULL UNIQUE,
    display_name    text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    retired_at      timestamptz,
    -- Added by migration 002 (local magic-link auth).
    password_hash      text,
    email_verified_at  timestamptz,
    is_admin           boolean NOT NULL DEFAULT false
);

CREATE TABLE external_auth_mappings (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    provider    text NOT NULL CHECK (length(btrim(provider)) > 0),
    subject     text NOT NULL CHECK (length(btrim(subject)) > 0),
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at  timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (provider, subject)
);

CREATE INDEX external_auth_mappings_user_idx ON external_auth_mappings(user_id);

-- Added by migration 002: one-time magic-link tokens (login/invite/reset).
CREATE TABLE auth_tokens (
    id          uuid PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose     text NOT NULL CHECK (purpose IN ('login', 'invite', 'password_reset')),
    token_hash  text NOT NULL UNIQUE,
    expires_at  timestamptz NOT NULL,
    consumed_at timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX auth_tokens_user_id_idx ON auth_tokens(user_id);

-- Added by migration 002: opaque refresh tokens, hashed at rest, rotated.
CREATE TABLE refresh_tokens (
    id           uuid PRIMARY KEY,
    user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash   text NOT NULL UNIQUE,
    expires_at   timestamptz NOT NULL,
    revoked_at   timestamptz,
    replaced_by  uuid,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX refresh_tokens_user_id_idx ON refresh_tokens(user_id);

CREATE TABLE datatype_families (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    key             text NOT NULL UNIQUE,
    display_name    text NOT NULL,
    kind            text NOT NULL CHECK (kind IN ('generic', 'custom')),
    base_kind       text NOT NULL CHECK (base_kind IN (
        'boolean', 'number', 'text', 'long_text', 'datetime', 'duration',
        'interval', 'coordinates', 'markdown', 'file', 'image', 'array',
        'object', 'entity_reference', 'array_of_objects'
    )),
    created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    retired_at      timestamptz,
    CHECK (kind = 'generic' OR created_by IS NOT NULL)
);

CREATE TABLE datatype_versions (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    datatype_family_id   uuid NOT NULL REFERENCES datatype_families(id) ON DELETE RESTRICT,
    version             integer NOT NULL CHECK (version > 0),
    definition          jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(definition) = 'object'),
    default_constraints jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(default_constraints) = 'object'),
    created_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (datatype_family_id, version)
);

-- Version rows are append-only. A new definition gets a new version number.
CREATE OR REPLACE FUNCTION prevent_datatype_version_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'datatype_versions are immutable; insert a new version instead';
END;
$$;

CREATE TRIGGER datatype_versions_immutable
BEFORE UPDATE ON datatype_versions
FOR EACH ROW EXECUTE FUNCTION prevent_datatype_version_mutation();

CREATE TABLE events (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_id       uuid REFERENCES events(id) ON DELETE RESTRICT,
    type_key        text NOT NULL CHECK (length(btrim(type_key)) > 0),
    owner_id        uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    visibility      text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
    state           text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'archived', 'soft_deleted')),
    deleted_at      timestamptz,
    deleted_by      uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CHECK ((state = 'soft_deleted') = (deleted_at IS NOT NULL)),
    CHECK (state <> 'soft_deleted' OR deleted_by IS NOT NULL)
);

CREATE TABLE event_fields (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id              uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    field_key             text NOT NULL CHECK (length(btrim(field_key)) > 0),
    label                 text,
    datatype_version_id   uuid NOT NULL REFERENCES datatype_versions(id) ON DELETE RESTRICT,
    constraint_overrides  jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(constraint_overrides) = 'object'),
    position              integer NOT NULL DEFAULT 0 CHECK (position >= 0),
    created_at            timestamptz NOT NULL DEFAULT now(),
    updated_at            timestamptz NOT NULL DEFAULT now(),
    UNIQUE (event_id, field_key),
    UNIQUE (event_id, id)
);

-- No row means absent. JSON null is an explicit value and is validated by the service.
CREATE TABLE event_field_values (
    event_field_id uuid PRIMARY KEY REFERENCES event_fields(id) ON DELETE CASCADE,
    value          jsonb NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE event_layouts (
    event_id   uuid PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE event_layout_items (
    event_layout_id uuid NOT NULL REFERENCES event_layouts(event_id) ON DELETE CASCADE,
    event_field_id  uuid PRIMARY KEY,
    FOREIGN KEY (event_layout_id, event_field_id)
        REFERENCES event_fields(event_id, id) ON DELETE CASCADE,
    slot            text NOT NULL CHECK (slot IN ('header', 'body', 'footer')),
    x               integer NOT NULL CHECK (x >= 0),
    y               integer NOT NULL CHECK (y >= 0),
    z_index         integer NOT NULL DEFAULT 0,
    UNIQUE (event_layout_id, slot, x, y)
);

-- Lookup/index rows for references embedded in JSON values. target_id is deliberately
-- not an FK: historical values survive target retirement/deletion. The service validates
-- strict references before inserting these rows.
CREATE TABLE event_reference_index (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_field_id   uuid NOT NULL REFERENCES event_fields(id) ON DELETE CASCADE,
    array_index      integer,
    target_kind      text NOT NULL CHECK (length(btrim(target_kind)) > 0),
    target_id        text NOT NULL CHECK (length(btrim(target_id)) > 0),
    value_fragment   jsonb NOT NULL CHECK (jsonb_typeof(value_fragment) = 'object'),
    UNIQUE (event_field_id, array_index, target_kind, target_id)
);

-- Binary assets (file/image values). Metadata only; the bytes live on disk
-- behind storage_key (migration 004).
CREATE TABLE assets (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id        uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    event_id        uuid REFERENCES events(id) ON DELETE SET NULL,
    name            text NOT NULL CHECK (length(btrim(name)) > 0 AND length(name) <= 255),
    media_type      text NOT NULL CHECK (length(btrim(media_type)) > 0 AND length(media_type) <= 255),
    size_bytes      bigint NOT NULL CHECK (size_bytes >= 0),
    checksum_sha256 text NOT NULL CHECK (checksum_sha256 ~ '^[0-9a-f]{64}$'),
    storage_key     text NOT NULL UNIQUE CHECK (storage_key ~ '^[0-9a-f]{2}/[0-9a-f]{2}/[0-9a-f-]{36}$'),
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX events_parent_id_idx ON events(parent_id);
CREATE INDEX events_parent_state_idx ON events(parent_id, state);
CREATE INDEX events_owner_state_idx ON events(owner_id, state);
CREATE INDEX events_type_key_idx ON events(type_key);
CREATE INDEX event_fields_event_position_idx ON event_fields(event_id, position, field_key);
CREATE INDEX event_fields_datatype_version_idx ON event_fields(datatype_version_id);
CREATE INDEX event_layout_items_layout_idx ON event_layout_items(event_layout_id, slot, y, x, z_index);
CREATE INDEX event_reference_target_idx ON event_reference_index(target_kind, target_id);
CREATE INDEX assets_owner_idx ON assets(owner_id);
CREATE INDEX assets_event_idx ON assets(event_id);
CREATE INDEX datatype_versions_family_idx ON datatype_versions(datatype_family_id, version);

-- Useful for existence/containment queries when the service has a proven need.
CREATE INDEX event_field_values_jsonb_idx ON event_field_values USING gin (value jsonb_path_ops);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER events_set_updated_at
BEFORE UPDATE ON events
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER event_fields_set_updated_at
BEFORE UPDATE ON event_fields
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER event_field_values_set_updated_at
BEFORE UPDATE ON event_field_values
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER event_layouts_set_updated_at
BEFORE UPDATE ON event_layouts
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Call this function inside the authorization transaction. It soft-deletes the root
-- and every descendant, preserves all rows, and never re-parents children.
-- Names must be schema-qualified: PL/pgSQL resolves them at run time with the
-- caller's search_path, which is not `sunseve` for the app (migration 003).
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

-- Restore counterpart of soft_delete_event (migration 003). One cascade marks
-- every row with the same deleted_at, so restore returns exactly that cascade.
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

-- Standalone seed for generic families. Custom versions are created by the service.
INSERT INTO datatype_families (key, display_name, kind, base_kind)
VALUES
    ('boolean', 'Boolean', 'generic', 'boolean'),
    ('number', 'Number', 'generic', 'number'),
    ('text', 'Text', 'generic', 'text'),
    ('long_text', 'Long text', 'generic', 'long_text'),
    ('datetime', 'Date and time', 'generic', 'datetime'),
    ('duration', 'Duration', 'generic', 'duration'),
    ('interval', 'Interval', 'generic', 'interval'),
    ('coordinates', 'Coordinates', 'generic', 'coordinates'),
    ('markdown', 'Markdown', 'generic', 'markdown'),
    ('file', 'File', 'generic', 'file'),
    ('image', 'Image', 'generic', 'image'),
    ('array', 'Array', 'generic', 'array'),
    ('object', 'Object', 'generic', 'object'),
    ('entity_reference', 'Entity reference', 'generic', 'entity_reference'),
    ('array_of_objects', 'Array of objects', 'generic', 'array_of_objects')
ON CONFLICT (key) DO NOTHING;

INSERT INTO datatype_versions (datatype_family_id, version, definition, default_constraints)
SELECT id, 1, jsonb_build_object('baseKind', base_kind), '{}'::jsonb
FROM datatype_families
WHERE kind = 'generic'
ON CONFLICT (datatype_family_id, version) DO NOTHING;

-- Example subtree read, with a caller-provided depth cap:
-- WITH RECURSIVE subtree AS (
--     SELECT id, parent_id, type_key, state, 0 AS depth
--     FROM events WHERE id = $1 AND state <> 'soft_deleted'
--     UNION ALL
--     SELECT child.id, child.parent_id, child.type_key, child.state, parent.depth + 1
--     FROM events child
--     JOIN subtree parent ON child.parent_id = parent.id
--     WHERE child.state <> 'soft_deleted' AND parent.depth < $2
-- ) SELECT * FROM subtree ORDER BY depth, id;
