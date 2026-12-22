-- Optional second barrier between tenants (MT-4). Run it after multi/001_init.sql. Running it again changes nothing.
-- The adapter sets app.tenant_id in every transaction, so it needs no option. Connect the app as a role that is not a
-- superuser and has no BYPASSRLS, because those roles ignore policies.
-- propylon_accounts and propylon_platform_features belong to the whole platform and have no policy.

ALTER TABLE propylon_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE propylon_scopes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS propylon_own_rows ON propylon_scopes;
CREATE POLICY propylon_own_rows ON propylon_scopes
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE propylon_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE propylon_members FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS propylon_own_rows ON propylon_members;
CREATE POLICY propylon_own_rows ON propylon_members
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE propylon_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE propylon_roles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS propylon_own_rows ON propylon_roles;
CREATE POLICY propylon_own_rows ON propylon_roles
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE propylon_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE propylon_assignments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS propylon_own_rows ON propylon_assignments;
CREATE POLICY propylon_own_rows ON propylon_assignments
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE propylon_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE propylon_grants FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS propylon_own_rows ON propylon_grants;
CREATE POLICY propylon_own_rows ON propylon_grants
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE propylon_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE propylon_features FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS propylon_own_rows ON propylon_features;
CREATE POLICY propylon_own_rows ON propylon_features
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE propylon_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE propylon_audit_log FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS propylon_own_rows ON propylon_audit_log;
CREATE POLICY propylon_own_rows ON propylon_audit_log
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE propylon_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE propylon_entitlements FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS propylon_own_rows ON propylon_entitlements;
CREATE POLICY propylon_own_rows ON propylon_entitlements
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE propylon_support_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE propylon_support_sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS propylon_own_rows ON propylon_support_sessions;
CREATE POLICY propylon_own_rows ON propylon_support_sessions
  USING (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE propylon_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE propylon_invitations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS propylon_own_rows ON propylon_invitations;
CREATE POLICY propylon_own_rows ON propylon_invitations
  USING (tenant_id = current_setting('app.tenant_id', true));

-- A decision about a tenant also reads the platform revision and checks that a support person is still staff.
DROP POLICY IF EXISTS propylon_read_platform ON propylon_scopes;
CREATE POLICY propylon_read_platform ON propylon_scopes FOR SELECT USING (tenant_id = '@platform');
DROP POLICY IF EXISTS propylon_read_platform ON propylon_members;
CREATE POLICY propylon_read_platform ON propylon_members FOR SELECT USING (tenant_id = '@platform');

-- A tenant change locks the platform row with FOR SHARE, which needs an UPDATE policy. It can never write the row.
DROP POLICY IF EXISTS propylon_lock_platform ON propylon_scopes;
CREATE POLICY propylon_lock_platform ON propylon_scopes FOR UPDATE USING (tenant_id = '@platform') WITH CHECK (false);
