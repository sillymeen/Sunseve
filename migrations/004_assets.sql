-- 004: binary assets (file/image field values).
--
-- Metadata lives in PostgreSQL; the bytes live on local disk under
-- ASSET_STORAGE_PATH behind an opaque storage key. Field values store only the
-- asset id plus {name, mediaType, size}, so swapping the disk driver for an
-- S3-compatible one later does not change the API.
--
-- An asset is owned by its uploader and may optionally be attached to one
-- event for read access: any signed-in user can read an asset whose event is
-- public and live. Deleting an event keeps the asset (event_id -> NULL).

-- Up Migration

CREATE TABLE IF NOT EXISTS sunseve.assets (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id        uuid NOT NULL REFERENCES sunseve.users(id) ON DELETE RESTRICT,
    event_id        uuid REFERENCES sunseve.events(id) ON DELETE SET NULL,
    name            text NOT NULL CHECK (length(btrim(name)) > 0 AND length(name) <= 255),
    media_type      text NOT NULL CHECK (length(btrim(media_type)) > 0 AND length(media_type) <= 255),
    size_bytes      bigint NOT NULL CHECK (size_bytes >= 0),
    checksum_sha256 text NOT NULL CHECK (checksum_sha256 ~ '^[0-9a-f]{64}$'),
    -- `<first 2 hex>/<next 2 hex>/<uuid>`: shards the directory so one folder
    -- does not hold every file.
    storage_key     text NOT NULL UNIQUE CHECK (storage_key ~ '^[0-9a-f]{2}/[0-9a-f]{2}/[0-9a-f-]{36}$'),
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS assets_owner_idx ON sunseve.assets(owner_id);
CREATE INDEX IF NOT EXISTS assets_event_idx ON sunseve.assets(event_id);

-- Down Migration

DROP TABLE IF EXISTS sunseve.assets;
