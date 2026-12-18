-- 002: local magic-link auth (hybrid with optional external OIDC/JWKS).
-- Additive only; does not alter 001 tables beyond new columns on users.

-- Up Migration

ALTER TABLE sunseve.users ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE sunseve.users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
ALTER TABLE sunseve.users ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;

-- One-time magic-link tokens: login, invite, password_reset share the same flow.
-- Only SHA-256 hashes are stored; raw token exists solely in the emailed link.
CREATE TABLE IF NOT EXISTS sunseve.auth_tokens (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES sunseve.users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('login', 'invite', 'password_reset')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_tokens_user_id_idx ON sunseve.auth_tokens (user_id);

-- Opaque refresh tokens, hashed at rest, rotated on every use.
CREATE TABLE IF NOT EXISTS sunseve.refresh_tokens (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES sunseve.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  replaced_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS refresh_tokens_user_id_idx ON sunseve.refresh_tokens (user_id);

-- Down Migration

DROP TABLE IF EXISTS sunseve.refresh_tokens;
DROP TABLE IF EXISTS sunseve.auth_tokens;

ALTER TABLE sunseve.users DROP COLUMN IF EXISTS is_admin;
ALTER TABLE sunseve.users DROP COLUMN IF EXISTS email_verified_at;
ALTER TABLE sunseve.users DROP COLUMN IF EXISTS password_hash;
