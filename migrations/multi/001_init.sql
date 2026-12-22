-- Propylon multi-tenant schema, version 1. Running it again changes nothing.
-- Role and sign-in names are unique ignoring case. For letters outside ASCII this needs a UTF-8 locale, not "C".

CREATE TABLE IF NOT EXISTS propylon_scopes (
  tenant_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'suspended', 'closed')),
  owner_id TEXT,
  pending_owner_id TEXT,
  access_revision BIGINT NOT NULL DEFAULT 0 CHECK (access_revision >= 0)
);

CREATE TABLE IF NOT EXISTS propylon_accounts (
  id TEXT PRIMARY KEY,
  sign_in_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended'))
);
CREATE UNIQUE INDEX IF NOT EXISTS propylon_accounts_sign_in_name ON propylon_accounts (lower(sign_in_name));

CREATE TABLE IF NOT EXISTS propylon_members (
  tenant_id TEXT NOT NULL REFERENCES propylon_scopes (tenant_id),
  user_id TEXT NOT NULL REFERENCES propylon_accounts (id),
  status TEXT NOT NULL CHECK (status IN ('active', 'suspended')),
  version INTEGER NOT NULL CHECK (version > 0),
  default_role_pending BOOLEAN NOT NULL,
  PRIMARY KEY (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS propylon_roles (
  tenant_id TEXT NOT NULL REFERENCES propylon_scopes (tenant_id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  is_system BOOLEAN NOT NULL,
  is_default BOOLEAN NOT NULL,
  permissions JSONB NOT NULL CHECK (jsonb_typeof(permissions) = 'object'),
  version INTEGER NOT NULL CHECK (version > 0),
  PRIMARY KEY (tenant_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS propylon_roles_name ON propylon_roles (tenant_id, lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS propylon_roles_one_system ON propylon_roles (tenant_id) WHERE is_system;
CREATE UNIQUE INDEX IF NOT EXISTS propylon_roles_one_default ON propylon_roles (tenant_id) WHERE is_default;

CREATE TABLE IF NOT EXISTS propylon_assignments (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  starts_at TIMESTAMPTZ CHECK (isfinite(starts_at)),
  ends_at TIMESTAMPTZ CHECK (isfinite(ends_at)),
  given_by TEXT NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES propylon_members (tenant_id, user_id),
  FOREIGN KEY (tenant_id, role_id) REFERENCES propylon_roles (tenant_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS propylon_assignments_one_live
  ON propylon_assignments (tenant_id, user_id, role_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS propylon_assignments_role ON propylon_assignments (tenant_id, role_id);

CREATE TABLE IF NOT EXISTS propylon_grants (
  tenant_id TEXT NOT NULL,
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
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES propylon_members (tenant_id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS propylon_grants_one_live
  ON propylon_grants (tenant_id, user_id, feature_key, action) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS propylon_features (
  tenant_id TEXT NOT NULL REFERENCES propylon_scopes (tenant_id),
  key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('on', 'internal', 'off')),
  version INTEGER NOT NULL CHECK (version > 0),
  PRIMARY KEY (tenant_id, key)
);

-- Give the app only SELECT and INSERT on this table.
CREATE TABLE IF NOT EXISTS propylon_audit_log (
  tenant_id TEXT NOT NULL REFERENCES propylon_scopes (tenant_id),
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
  PRIMARY KEY (tenant_id, sequence)
);

CREATE TABLE IF NOT EXISTS propylon_platform_features (
  key TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('on', 'internal', 'off')),
  version INTEGER NOT NULL CHECK (version > 0),
  preview_tenants JSONB NOT NULL CHECK (jsonb_typeof(preview_tenants) = 'array'),
  default_tenant_status TEXT NOT NULL CHECK (default_tenant_status IN ('on', 'internal', 'off'))
);

CREATE TABLE IF NOT EXISTS propylon_entitlements (
  tenant_id TEXT NOT NULL REFERENCES propylon_scopes (tenant_id),
  id TEXT NOT NULL,
  feature_key TEXT NOT NULL,
  starts_at TIMESTAMPTZ CHECK (isfinite(starts_at)),
  ends_at TIMESTAMPTZ CHECK (isfinite(ends_at)),
  origin TEXT NOT NULL,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS propylon_support_sessions (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  staff_id TEXT NOT NULL REFERENCES propylon_accounts (id),
  role_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'ended')),
  approved_by TEXT,
  starts_at TIMESTAMPTZ CHECK (isfinite(starts_at)),
  ends_at TIMESTAMPTZ NOT NULL CHECK (isfinite(ends_at)),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, role_id) REFERENCES propylon_roles (tenant_id, id)
);
CREATE INDEX IF NOT EXISTS propylon_support_sessions_staff ON propylon_support_sessions (tenant_id, staff_id);

-- Holds only a hash of the secret.
CREATE TABLE IF NOT EXISTS propylon_invitations (
  tenant_id TEXT NOT NULL REFERENCES propylon_scopes (tenant_id),
  id TEXT NOT NULL,
  sign_in_name TEXT NOT NULL,
  role_id TEXT,
  starts_at TIMESTAMPTZ CHECK (isfinite(starts_at)),
  ends_at TIMESTAMPTZ CHECK (isfinite(ends_at)),
  secret_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL CHECK (isfinite(expires_at)),
  invited_by TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'revoked')),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, role_id) REFERENCES propylon_roles (tenant_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS propylon_invitations_secret ON propylon_invitations (tenant_id, secret_hash);
