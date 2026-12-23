-- Optional second barrier between tenants (MT-4). Run it after multi/001_init.sql. Running it again changes nothing.
-- The adapter sets app.tenant_id in every transaction, so it needs no option. Connect the app as a role that is not a
-- superuser and has no BYPASSRLS, because those roles ignore policies.
-- rbac_accounts and rbac_platform_features belong to the whole platform and have no policy.

ALTER TABLE rbac_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE rbac_scopes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rbac_own_rows ON rbac_scopes;
CREATE POLICY rbac_own_rows ON rbac_scopes
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE rbac_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE rbac_members FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rbac_own_rows ON rbac_members;
CREATE POLICY rbac_own_rows ON rbac_members
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE rbac_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE rbac_roles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rbac_own_rows ON rbac_roles;
CREATE POLICY rbac_own_rows ON rbac_roles
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE rbac_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE rbac_assignments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rbac_own_rows ON rbac_assignments;
CREATE POLICY rbac_own_rows ON rbac_assignments
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE rbac_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE rbac_grants FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rbac_own_rows ON rbac_grants;
CREATE POLICY rbac_own_rows ON rbac_grants
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE rbac_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE rbac_features FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rbac_own_rows ON rbac_features;
CREATE POLICY rbac_own_rows ON rbac_features
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE rbac_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE rbac_audit_log FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rbac_own_rows ON rbac_audit_log;
CREATE POLICY rbac_own_rows ON rbac_audit_log
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE rbac_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE rbac_entitlements FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rbac_own_rows ON rbac_entitlements;
CREATE POLICY rbac_own_rows ON rbac_entitlements
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE rbac_support_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE rbac_support_sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rbac_own_rows ON rbac_support_sessions;
CREATE POLICY rbac_own_rows ON rbac_support_sessions
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE rbac_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE rbac_invitations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rbac_own_rows ON rbac_invitations;
CREATE POLICY rbac_own_rows ON rbac_invitations
  USING (tenant_id = current_setting('app.tenant_id', true));

-- A decision about a tenant also reads the platform revision and checks that a support person is still staff.
DROP POLICY IF EXISTS rbac_read_platform ON rbac_scopes;
CREATE POLICY rbac_read_platform ON rbac_scopes FOR SELECT USING (tenant_id = '@platform');
DROP POLICY IF EXISTS rbac_read_platform ON rbac_members;
CREATE POLICY rbac_read_platform ON rbac_members FOR SELECT USING (tenant_id = '@platform');

-- A tenant change locks the platform row with FOR SHARE, which needs an UPDATE policy. It can never write the row.
DROP POLICY IF EXISTS rbac_lock_platform ON rbac_scopes;
CREATE POLICY rbac_lock_platform ON rbac_scopes FOR UPDATE USING (tenant_id = '@platform') WITH CHECK (false);
