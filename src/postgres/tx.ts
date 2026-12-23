import { parseInstant } from '../core/instants.js';
import type { PermissionSet } from '../core/permissions.js';
import {
  assertScope,
  type AccountStatus,
  type AssignmentRecord,
  type AuditEntry,
  type DecisionSnapshot,
  type EntitlementRecord,
  type GrantRecord,
  type InvitationRecord,
  type PlatformFeatureRecord,
  type PlatformTx,
  type RoleRecord,
  type Scope,
  type ScopeRecord,
  type ScopeTx,
  type SupportSessionRecord,
  type Tenancy,
  type TenantRecord,
  type TenantStatus,
  type UserRecord,
} from '../storage.js';
import {
  ASSIGNMENT,
  ENTITLEMENT,
  FEATURE,
  GRANT,
  INVITATION,
  listOf,
  oneOf,
  PLATFORM_FEATURE,
  record,
  ROLE,
  SUPPORT_SESSION,
  TENANT,
  USER,
} from './records.js';
import { PLATFORM_ID, type ScopeColumn, type Session } from './session.js';

const PLATFORM_FEATURES = listOf(PLATFORM_FEATURE, 'propylon_platform_features', 'key');
const USERS = 'propylon_members m JOIN propylon_accounts a ON a.id = m.user_id';

export function scopeColumnOf(tenancy: Tenancy): ScopeColumn {
  return tenancy === 'single' ? 'scope_id' : 'tenant_id';
}

export function scopeIdOf(scope: Scope): string {
  if (scope.kind === 'tenant') return scope.tenantId;
  return scope.kind === 'platform' ? PLATFORM_ID : 'app';
}

/** PostgreSQL also reads `now`, `infinity` and dates without an offset, so the text is parsed here first. */
function toInstant(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const instant = parseInstant(value);
  if (instant === null) throw new TypeError('propylon: a stored instant must be ISO 8601 text with an offset');
  return new Date(instant).toISOString();
}

function toJson(value: unknown): string | null {
  return value === null || value === undefined ? null : JSON.stringify(value);
}

function snapshotQuery(tenancy: Tenancy, isTenant: boolean): string {
  const s = scopeColumnOf(tenancy);
  const isMulti = tenancy === 'multi';
  const one = (json: string, source: string) => `(SELECT ${json} FROM ${source})`;
  const list = (json: string, source: string, order: string) => `(${listOf(json, source, order)})::json`;
  const live = (table: string) => `propylon_${table} WHERE ${s} = $1 AND user_id = $2 AND revoked_at IS NULL`;
  const revision = (id: string) => `coalesce(${one('access_revision', `propylon_scopes WHERE ${s} = ${id}`)}, 0)`;
  const sessions = `propylon_support_sessions WHERE tenant_id = $1 AND staff_id = $2 AND status = 'approved'
    AND EXISTS (SELECT FROM propylon_members WHERE tenant_id = '${PLATFORM_ID}' AND user_id = $2 AND status = 'active')`;
  const roleIds = [live('assignments'), ...(isMulti ? [sessions] : [])].map(
    (source) => `SELECT role_id FROM ${source}`,
  );
  const none = `'[]'::json`;
  const fields = {
    scopeRevision: revision('$1'),
    platformRevision: isMulti ? revision(`'${PLATFORM_ID}'`) : 'null',
    tenant: isTenant ? one(TENANT, 'propylon_scopes WHERE tenant_id = $1') : 'null',
    user: one(USER, `${USERS} WHERE m.${s} = $1 AND m.user_id = $2`),
    accountStatus: isMulti ? one('status', 'propylon_accounts WHERE id = $2') : 'null',
    features: list(FEATURE, `propylon_features WHERE ${s} = $1`, 'key'),
    platformFeatures: isTenant ? `(${PLATFORM_FEATURES})::json` : none,
    entitlements: isTenant ? list(ENTITLEMENT, 'propylon_entitlements WHERE tenant_id = $1', 'id') : none,
    assignments: list(ASSIGNMENT, live('assignments'), 'id'),
    grants: list(GRANT, live('grants'), 'id'),
    supportSessions: isMulti ? list(SUPPORT_SESSION, sessions, 'id') : none,
    roles: list(ROLE, `propylon_roles WHERE ${s} = $1 AND id IN (${roleIds.join(' UNION ')})`, 'id'),
  } satisfies Record<keyof DecisionSnapshot, string>;
  return `SELECT ${record(fields)}::text AS json`;
}

/** One statement for each kind of scope, so that a snapshot always shows one moment. */
const SNAPSHOT_QUERIES = {
  app: snapshotQuery('single', false),
  platform: snapshotQuery('multi', false),
  tenant: snapshotQuery('multi', true),
} as const;

export function readSnapshot(session: Session, scope: Scope, userId: string): Promise<DecisionSnapshot> {
  return session.readJson(scopeIdOf(scope), SNAPSHOT_QUERIES[scope.kind], [scopeIdOf(scope), userId]);
}

export class PostgresTx implements ScopeTx, PlatformTx {
  readonly scope: Scope;
  readonly platform: PlatformTx | null;
  readonly #session: Session;
  readonly #id: string;
  /** The name of the scope column. It is one of two constants, and never input. */
  readonly #s: ScopeColumn;

  constructor(session: Session, scope: Scope) {
    this.scope = scope;
    this.platform = scope.kind === 'platform' ? this : null;
    this.#session = session;
    this.#id = scopeIdOf(scope);
    this.#s = scopeColumnOf(scope.kind === 'app' ? 'single' : 'multi');
  }

  /** Reads for this scope, which is `$1`. */
  #read<T>(text: string, ...values: readonly unknown[]): Promise<T> {
    return this.#session.readJson<T>(this.#id, text, [this.#id, ...values]);
  }

  /** Writes for this scope, which is `$1`. */
  #write(text: string, ...values: readonly unknown[]): Promise<number> {
    return this.#session.write(this.#id, text, [this.#id, ...values]);
  }

  async #writeOne(text: string, ...values: readonly unknown[]): Promise<void> {
    if ((await this.#write(text, ...values)) !== 1) {
      throw new Error('propylon: the record does not exist in this scope');
    }
  }

  async getScope(): Promise<ScopeRecord> {
    const json = record({ ownerId: 'owner_id', pendingOwnerId: 'pending_owner_id' });
    const scope = await this.#read<ScopeRecord | null>(oneOf(json, `propylon_scopes WHERE ${this.#s} = $1`));
    return scope ?? { ownerId: null, pendingOwnerId: null };
  }

  loadDecisionSnapshot(userId: string): Promise<DecisionSnapshot> {
    return readSnapshot(this.#session, this.scope, userId);
  }

  getUser(userId: string): Promise<UserRecord | null> {
    return this.#read(oneOf(USER, `${USERS} WHERE m.${this.#s} = $1 AND m.user_id = $2`), userId);
  }

  findIdentities(userId: string, signInName: string): Promise<readonly { id: string; signInName: string }[]> {
    const json = record({ id: 'id', signInName: 'sign_in_name' });
    const source = 'propylon_accounts WHERE id = $1 OR lower(sign_in_name) = lower($2)';
    return this.#session.readJson(this.#id, listOf(json, source, 'id'), [userId, signInName]);
  }

  listRoles(): Promise<readonly RoleRecord[]> {
    return this.#read(listOf(ROLE, `propylon_roles WHERE ${this.#s} = $1`, 'lower(name)'));
  }

  getRole(roleId: string): Promise<RoleRecord | null> {
    return this.#read(oneOf(ROLE, `propylon_roles WHERE ${this.#s} = $1 AND id = $2`), roleId);
  }

  listAssignments(filter: {
    userId?: string;
    roleId?: string;
    givenBy?: string;
  }): Promise<readonly AssignmentRecord[]> {
    const source = `propylon_assignments WHERE ${this.#s} = $1 AND revoked_at IS NULL
      AND ($2::text IS NULL OR user_id = $2) AND ($3::text IS NULL OR role_id = $3)
      AND ($4::text IS NULL OR given_by = $4)`;
    const { userId = null, roleId = null, givenBy = null } = filter;
    return this.#read(listOf(ASSIGNMENT, source, 'id'), userId, roleId, givenBy);
  }

  listGrants(filter: { userId?: string; givenBy?: string }): Promise<readonly GrantRecord[]> {
    const source = `propylon_grants WHERE ${this.#s} = $1 AND revoked_at IS NULL
      AND ($2::text IS NULL OR user_id = $2) AND ($3::text IS NULL OR given_by = $3)`;
    return this.#read(listOf(GRANT, source, 'id'), filter.userId ?? null, filter.givenBy ?? null);
  }

  getGrant(grantId: string): Promise<GrantRecord | null> {
    return this.#read(oneOf(GRANT, `propylon_grants WHERE ${this.#s} = $1 AND id = $2`), grantId);
  }

  setOwner({ ownerId, pendingOwnerId }: ScopeRecord): Promise<void> {
    const text = `UPDATE propylon_scopes SET owner_id = $2, pending_owner_id = $3 WHERE ${this.#s} = $1`;
    return this.#writeOne(text, ownerId, pendingOwnerId);
  }

  async insertUser(user: UserRecord): Promise<void> {
    const account = 'INSERT INTO propylon_accounts (id, sign_in_name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING';
    await this.#session.write(this.#id, account, [user.id, user.signInName]);
    await this.#write(
      `INSERT INTO propylon_members (${this.#s}, user_id, status, version, default_role_pending)
       VALUES ($1, $2, $3, $4, $5)`,
      user.id,
      user.status,
      user.version,
      user.defaultRolePending,
    );
  }

  async updateUser(
    userId: string,
    patch: { signInName?: string; status?: AccountStatus; defaultRolePending?: boolean },
  ): Promise<void> {
    await this.#writeOne(
      `UPDATE propylon_members SET status = coalesce($3, status),
         default_role_pending = coalesce($4, default_role_pending), version = version + 1
       WHERE ${this.#s} = $1 AND user_id = $2`,
      userId,
      patch.status ?? null,
      patch.defaultRolePending ?? null,
    );
    if (patch.signInName === undefined) return;
    const text = 'UPDATE propylon_accounts SET sign_in_name = $2 WHERE id = $1';
    await this.#session.write(this.#id, text, [userId, patch.signInName]);
  }

  async removeUser(userId: string): Promise<void> {
    for (const table of ['assignments', 'grants', 'members'] as const) {
      await this.#write(`DELETE FROM propylon_${table} WHERE ${this.#s} = $1 AND user_id = $2`, userId);
    }
  }

  async insertRole(role: RoleRecord): Promise<void> {
    await this.#write(
      `INSERT INTO propylon_roles (${this.#s}, id, name, description, is_system, is_default, permissions, version)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
      role.id,
      role.name,
      role.description,
      role.isSystem,
      role.isDefault,
      toJson(role.permissions),
      role.version,
    );
  }

  updateRole(
    roleId: string,
    patch: { name?: string; description?: string; permissions?: PermissionSet; isDefault?: boolean },
  ): Promise<void> {
    return this.#writeOne(
      `UPDATE propylon_roles SET name = coalesce($3, name), description = coalesce($4, description),
         permissions = coalesce($5::jsonb, permissions), is_default = coalesce($6, is_default), version = version + 1
       WHERE ${this.#s} = $1 AND id = $2`,
      roleId,
      patch.name ?? null,
      patch.description ?? null,
      toJson(patch.permissions),
      patch.isDefault ?? null,
    );
  }

  /** A live record stays, and its foreign key then refuses the last statement. */
  async deleteRole(roleId: string, now: string): Promise<void> {
    const at = toInstant(now);
    const ofRole = `WHERE ${this.#s} = $1 AND role_id = $2`;
    const hasEnded = 'ends_at <= $3::timestamptz';
    await this.#write(
      `DELETE FROM propylon_assignments ${ofRole} AND (revoked_at IS NOT NULL OR ${hasEnded})`,
      roleId,
      at,
    );
    if (this.scope.kind !== 'app') {
      await this.#write(
        `DELETE FROM propylon_support_sessions ${ofRole} AND (status = 'ended' OR ${hasEnded})`,
        roleId,
        at,
      );
      await this.#write(`DELETE FROM propylon_invitations ${ofRole}`, roleId);
    }
    await this.#write(`DELETE FROM propylon_roles WHERE ${this.#s} = $1 AND id = $2`, roleId);
  }

  async insertAssignment(assignment: AssignmentRecord): Promise<void> {
    await this.#write(
      `INSERT INTO propylon_assignments
         (${this.#s}, id, user_id, role_id, starts_at, ends_at, given_by, revoked_at, revoked_by)
       VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7, $8::timestamptz, $9)`,
      assignment.id,
      assignment.userId,
      assignment.roleId,
      toInstant(assignment.startsAt),
      toInstant(assignment.endsAt),
      assignment.givenBy,
      toInstant(assignment.revokedAt),
      assignment.revokedBy,
    );
  }

  async updateAssignmentPeriod(id: string, period: { startsAt: string | null; endsAt: string | null }): Promise<void> {
    await this.#writeOne(
      `UPDATE propylon_assignments SET starts_at = $3::timestamptz, ends_at = $4::timestamptz
       WHERE ${this.#s} = $1 AND id = $2`,
      id,
      toInstant(period.startsAt),
      toInstant(period.endsAt),
    );
  }

  revokeAssignment(id: string, at: string, by: string): Promise<void> {
    return this.#revoke('assignments', id, at, by);
  }

  async insertGrant(grant: GrantRecord): Promise<void> {
    await this.#write(
      `INSERT INTO propylon_grants (${this.#s}, id, user_id, feature_key, action, starts_at, ends_at, reason, given_by,
         revoked_at, revoked_by)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $8, $9, $10::timestamptz, $11)`,
      grant.id,
      grant.userId,
      grant.featureKey,
      grant.action,
      toInstant(grant.startsAt),
      toInstant(grant.endsAt),
      grant.reason,
      grant.givenBy,
      toInstant(grant.revokedAt),
      grant.revokedBy,
    );
  }

  revokeGrant(id: string, at: string, by: string): Promise<void> {
    return this.#revoke('grants', id, at, by);
  }

  async #revoke(table: 'assignments' | 'grants', id: string, at: string, by: string): Promise<void> {
    const text = `UPDATE propylon_${table} SET revoked_at = $3::timestamptz, revoked_by = $4
      WHERE ${this.#s} = $1 AND id = $2`;
    await this.#writeOne(text, id, toInstant(at), by);
  }

  async setFeatureStatus(key: string, status: string): Promise<void> {
    await this.#write(
      `INSERT INTO propylon_features AS f (${this.#s}, key, status, version) VALUES ($1, $2, $3, 1)
       ON CONFLICT (${this.#s}, key) DO UPDATE SET status = excluded.status, version = f.version + 1`,
      key,
      status,
    );
  }

  /** Two changes that take the same number at once collide on the primary key, and one of them is repeated. */
  async appendAudit(entry: AuditEntry): Promise<void> {
    await this.#write(
      `INSERT INTO propylon_audit_log (${this.#s}, sequence, id, at, actor_id, actor_kind, on_behalf_of, operation,
         target_type, target_id, before, after, reason, result, request_id)
       VALUES ($1, (SELECT coalesce(max(sequence), 0) + 1 FROM propylon_audit_log WHERE ${this.#s} = $1), $2,
         $3::timestamptz, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12, $13, $14)`,
      entry.id,
      toInstant(entry.at),
      entry.actorId,
      entry.actorKind,
      entry.onBehalfOf,
      entry.operation,
      entry.target.type,
      entry.target.id,
      toJson(entry.before),
      toJson(entry.after),
      entry.reason,
      entry.result,
      entry.requestId,
    );
  }

  async listSupportSessions(filter: { id?: string; roleId?: string }): Promise<readonly SupportSessionRecord[]> {
    if (this.scope.kind === 'app') return [];
    const source = `propylon_support_sessions WHERE tenant_id = $1
      AND ($2::text IS NULL OR id = $2) AND ($3::text IS NULL OR role_id = $3)`;
    return this.#read(listOf(SUPPORT_SESSION, source, 'id'), filter.id ?? null, filter.roleId ?? null);
  }

  /** Not a part of `ScopeTx`. Only the adapter method with the same purpose calls it. */
  async insertSupportSession(session: SupportSessionRecord): Promise<void> {
    await this.#write(
      `INSERT INTO propylon_support_sessions
         (tenant_id, id, staff_id, role_id, reason, status, approved_by, starts_at, ends_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9::timestamptz)`,
      session.id,
      session.staffId,
      session.roleId,
      session.reason,
      session.status,
      session.approvedBy,
      toInstant(session.startsAt),
      toInstant(session.endsAt),
    );
  }

  async updateSupportSession(
    id: string,
    patch: { status: 'approved' | 'ended'; approvedBy?: string; startsAt?: string },
  ): Promise<void> {
    await this.#writeOne(
      `UPDATE propylon_support_sessions SET status = $3, approved_by = coalesce($4, approved_by),
         starts_at = coalesce($5::timestamptz, starts_at)
       WHERE tenant_id = $1 AND id = $2`,
      id,
      patch.status,
      patch.approvedBy ?? null,
      toInstant(patch.startsAt),
    );
  }

  getInvitation(id: string): Promise<InvitationRecord | null> {
    return this.#read(oneOf(INVITATION, 'propylon_invitations WHERE tenant_id = $1 AND id = $2'), id);
  }

  findPendingInvitation(secretHash: string): Promise<InvitationRecord | null> {
    const source = `propylon_invitations WHERE tenant_id = $1 AND secret_hash = $2 AND status = 'pending'`;
    return this.#read(oneOf(INVITATION, source), secretHash);
  }

  async insertInvitation(invitation: InvitationRecord): Promise<void> {
    await this.#write(
      `INSERT INTO propylon_invitations
         (tenant_id, id, sign_in_name, role_id, starts_at, ends_at, secret_hash, expires_at, invited_by, status)
       VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7, $8::timestamptz, $9, $10)`,
      invitation.id,
      invitation.signInName,
      invitation.roleId,
      toInstant(invitation.startsAt),
      toInstant(invitation.endsAt),
      invitation.secretHash,
      toInstant(invitation.expiresAt),
      invitation.invitedBy,
      invitation.status,
    );
  }

  revokeInvitation(id: string): Promise<void> {
    return this.setInvitationStatus(id, 'revoked');
  }

  setInvitationStatus(id: string, status: InvitationRecord['status']): Promise<void> {
    return this.#writeOne('UPDATE propylon_invitations SET status = $3 WHERE tenant_id = $1 AND id = $2', id, status);
  }

  /** The same transaction, for another tenant. Every platform method below names its tenant through this. */
  #forTenant(tenantId: string): PostgresTx {
    const scope: Scope = { kind: 'tenant', tenantId };
    assertScope(scope, 'multi');
    return new PostgresTx(this.#session, scope);
  }

  async forTenant(tenantId: string): Promise<PostgresTx | null> {
    return (await this.getTenant(tenantId)) === null ? null : this.#forTenant(tenantId);
  }

  async getTenant(tenantId: string): Promise<TenantRecord | null> {
    return this.#forTenant(tenantId).#read(oneOf(TENANT, 'propylon_scopes WHERE tenant_id = $1'));
  }

  async setTenantStatus(tenantId: string, status: TenantStatus): Promise<void> {
    await this.#forTenant(tenantId).#writeOne('UPDATE propylon_scopes SET status = $2 WHERE tenant_id = $1', status);
  }

  listPlatformFeatures(): Promise<readonly PlatformFeatureRecord[]> {
    return this.#session.readJson(this.#id, PLATFORM_FEATURES, []);
  }

  async setPlatformFeature(feature: Omit<PlatformFeatureRecord, 'version'>): Promise<void> {
    await this.#session.write(
      this.#id,
      `INSERT INTO propylon_platform_features AS f (key, status, version, preview_tenants, default_tenant_status)
       VALUES ($1, $2, 1, $3::jsonb, $4)
       ON CONFLICT (key) DO UPDATE SET status = excluded.status, version = f.version + 1,
         preview_tenants = excluded.preview_tenants, default_tenant_status = excluded.default_tenant_status`,
      [feature.key, feature.status, toJson(feature.previewTenants), feature.defaultTenantStatus],
    );
  }

  async listEntitlements(tenantId: string): Promise<readonly EntitlementRecord[]> {
    return this.#forTenant(tenantId).#read(listOf(ENTITLEMENT, 'propylon_entitlements WHERE tenant_id = $1', 'id'));
  }

  async insertEntitlement(entitlement: EntitlementRecord): Promise<void> {
    await this.#forTenant(entitlement.tenantId).#write(
      `INSERT INTO propylon_entitlements (tenant_id, id, feature_key, starts_at, ends_at, origin)
       VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, $6)`,
      entitlement.id,
      entitlement.featureKey,
      toInstant(entitlement.startsAt),
      toInstant(entitlement.endsAt),
      entitlement.origin,
    );
  }

  async removeEntitlement(tenantId: string, entitlementId: string): Promise<void> {
    const text = 'DELETE FROM propylon_entitlements WHERE tenant_id = $1 AND id = $2';
    await this.#forTenant(tenantId).#write(text, entitlementId);
  }

  getAccountStatus(userId: string): Promise<AccountStatus | null> {
    return this.#session.readJson(this.#id, oneOf('to_json(status)', 'propylon_accounts WHERE id = $1'), [userId]);
  }

  async setAccountStatus(userId: string, status: AccountStatus): Promise<void> {
    const text = 'UPDATE propylon_accounts SET status = $2 WHERE id = $1';
    if ((await this.#session.write(this.#id, text, [userId, status])) !== 1) {
      throw new Error('propylon: the account does not exist');
    }
  }
}
