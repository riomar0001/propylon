-- Propylon single-tenant schema, version 1. Running it again changes nothing.
-- Role and sign-in names are unique ignoring case. For letters outside ASCII this needs a UTF-8 locale, not "C".

CREATE TABLE IF NOT EXISTS propylon_scopes (
  scope_id TEXT PRIMARY KEY,
  owner_id TEXT,
  pending_owner_id TEXT,
  access_revision BIGINT NOT NULL DEFAULT 0 CHECK (access_revision >= 0)
);

CREATE TABLE IF NOT EXISTS propylon_accounts (
  id TEXT PRIMARY KEY,
  sign_in_name TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS propylon_accounts_sign_in_name ON propylon_accounts (lower(sign_in_name));

CREATE TABLE IF NOT EXISTS propylon_members (
  scope_id TEXT NOT NULL REFERENCES propylon_scopes (scope_id),
  user_id TEXT NOT NULL REFERENCES propylon_accounts (id),
  status TEXT NOT NULL CHECK (status IN ('active', 'suspended')),
  version INTEGER NOT NULL CHECK (version > 0),
  default_role_pending BOOLEAN NOT NULL,
  PRIMARY KEY (scope_id, user_id)
);

CREATE TABLE IF NOT EXISTS propylon_roles (
  scope_id TEXT NOT NULL REFERENCES propylon_scopes (scope_id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  is_system BOOLEAN NOT NULL,
  is_default BOOLEAN NOT NULL,
  permissions JSONB NOT NULL CHECK (jsonb_typeof(permissions) = 'object'),
  version INTEGER NOT NULL CHECK (version > 0),
  PRIMARY KEY (scope_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS propylon_roles_name ON propylon_roles (scope_id, lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS propylon_roles_one_system ON propylon_roles (scope_id) WHERE is_system;
CREATE UNIQUE INDEX IF NOT EXISTS propylon_roles_one_default ON propylon_roles (scope_id) WHERE is_default;

CREATE TABLE IF NOT EXISTS propylon_assignments (
  scope_id TEXT NOT NULL,
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  starts_at TIMESTAMPTZ CHECK (isfinite(starts_at)),
  ends_at TIMESTAMPTZ CHECK (isfinite(ends_at)),
  given_by TEXT NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT,
  PRIMARY KEY (scope_id, id),
  FOREIGN KEY (scope_id, user_id) REFERENCES propylon_members (scope_id, user_id),
  FOREIGN KEY (scope_id, role_id) REFERENCES propylon_roles (scope_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS propylon_assignments_one_live
  ON propylon_assignments (scope_id, user_id, role_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS propylon_assignments_role ON propylon_assignments (scope_id, role_id);

CREATE TABLE IF NOT EXISTS propylon_grants (
  scope_id TEXT NOT NULL,
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  feature_key TEXT NOT NULL,
  action TEXT NOT NULL,
  starts_at TIMESTAMPTZ CHECK (isfinite(starts_at)),
  ends_at TIMESTAMPTZ CHECK (isfinite(ends_at)),
  reason TEXT NOT NULL,
  given_by TEXT NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT,
  PRIMARY KEY (scope_id, id),
  FOREIGN KEY (scope_id, user_id) REFERENCES propylon_members (scope_id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS propylon_grants_one_live
  ON propylon_grants (scope_id, user_id, feature_key, action) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS propylon_features (
  scope_id TEXT NOT NULL REFERENCES propylon_scopes (scope_id),
  key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('on', 'internal', 'off')),
  version INTEGER NOT NULL CHECK (version > 0),
  PRIMARY KEY (scope_id, key)
);

-- Give the app only SELECT and INSERT on this table.
CREATE TABLE IF NOT EXISTS propylon_audit_log (
  scope_id TEXT NOT NULL REFERENCES propylon_scopes (scope_id),
  sequence BIGINT NOT NULL CHECK (sequence > 0),
  id TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL,
  actor_id TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  on_behalf_of TEXT,
  operation TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  before JSONB,
  after JSONB,
  reason TEXT,
  result TEXT NOT NULL,
  request_id TEXT,
  PRIMARY KEY (scope_id, sequence)
);
