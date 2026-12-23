import type { PermissionSet } from './core/permissions.js';
import { parseTenantId } from './core/parse.js';

export type Tenancy = 'single' | 'multi';

/** The boundary that access lives in: the app, one tenant, or the platform team of a multi-tenant app. */
export type Scope =
  { readonly kind: 'app' } | { readonly kind: 'platform' } | { readonly kind: 'tenant'; readonly tenantId: string };

export const APP_SCOPE: Scope = Object.freeze({ kind: 'app' });
export const PLATFORM_SCOPE: Scope = Object.freeze({ kind: 'platform' });

export type AccountStatus = 'active' | 'suspended';
export type TenantStatus = 'active' | 'suspended' | 'closed';

/** Instants are UTC ISO 8601 text. A value that cannot be read makes its record inactive (MOD-18). */
export type Instant = string;

export interface ScopeRecord {
  readonly ownerId: string | null;
  readonly pendingOwnerId: string | null;
}

export interface TenantRecord {
  readonly id: string;
  readonly name: string;
  readonly status: TenantStatus;
}

/** A user of the app, or a member of the tenant or platform scope. */
export interface UserRecord {
  readonly id: string;
  readonly signInName: string;
  /** The status in this scope. */
  readonly status: AccountStatus;
  readonly version: number;
  /** The default role was not given yet (ST-5). */
  readonly defaultRolePending: boolean;
}

export interface RoleRecord {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly isSystem: boolean;
  readonly isDefault: boolean;
  readonly permissions: PermissionSet;
  readonly version: number;
}

export interface AssignmentRecord {
  readonly id: string;
  readonly userId: string;
  readonly roleId: string;
  readonly startsAt: Instant | null;
  readonly endsAt: Instant | null;
  readonly givenBy: string;
  readonly revokedAt: Instant | null;
  readonly revokedBy: string | null;
}

export interface GrantRecord {
  readonly id: string;
  readonly userId: string;
  readonly featureKey: string;
  readonly action: string;
  readonly startsAt: Instant | null;
  readonly endsAt: Instant | null;
  readonly reason: string;
  readonly givenBy: string;
  readonly revokedAt: Instant | null;
  readonly revokedBy: string | null;
}

/** The status of a feature in one scope. The catalog in code holds everything else. */
export interface FeatureRecord {
  readonly key: string;
  readonly status: string;
  readonly version: number;
}

export interface PlatformFeatureRecord extends FeatureRecord {
  readonly previewTenants: readonly string[];
  readonly defaultTenantStatus: string;
}

export interface EntitlementRecord {
  readonly id: string;
  readonly tenantId: string;
  readonly featureKey: string;
  readonly startsAt: Instant | null;
  readonly endsAt: Instant | null;
  /** The plan, trial or contract that it comes from. */
  readonly origin: string;
}

export interface SupportSessionRecord {
  readonly id: string;
  readonly tenantId: string;
  readonly staffId: string;
  readonly roleId: string;
  readonly reason: string;
  readonly status: 'pending' | 'approved' | 'ended';
  readonly approvedBy: string | null;
  readonly startsAt: Instant | null;
  readonly endsAt: Instant;
}

export interface InvitationRecord {
  readonly id: string;
  readonly signInName: string;
  readonly roleId: string | null;
  /** The period of the role, not of the invitation. */
  readonly startsAt: Instant | null;
  readonly endsAt: Instant | null;
  readonly secretHash: string;
  readonly expiresAt: Instant;
  readonly invitedBy: string;
  readonly status: 'pending' | 'accepted' | 'revoked';
}

export type ActorKind = 'user' | 'support' | 'job' | 'setup';

/** One successful change (ADM-14, LOG-4). The library never puts a secret in an entry (ADM-17). */
export interface AuditEntry {
  readonly id: string;
  readonly at: Instant;
  readonly actorId: string;
  readonly actorKind: ActorKind;
  readonly onBehalfOf: string | null;
  readonly tenantId: string | null;
  readonly operation: string;
  readonly target: { readonly type: string; readonly id: string };
  readonly before: unknown;
  readonly after: unknown;
  readonly reason: string | null;
  readonly result: 'success';
  readonly requestId: string | null;
}

export interface AuditFilter {
  readonly actorId?: string;
  readonly operation?: string;
  readonly targetId?: string;
  /** Returns entries older than this sequence number. */
  readonly beforeSequence?: number;
  readonly limit: number;
}

export interface StoredAuditEntry extends AuditEntry {
  readonly sequence: number;
}

/** Everything that a decision about one user reads, from one consistent moment. Periods stay raw (STO-9). */
export interface DecisionSnapshot {
  readonly scopeRevision: number;
  /** `null` in a single-tenant app. */
  readonly platformRevision: number | null;
  /** `null` outside a tenant scope, or when the tenant does not exist. */
  readonly tenant: TenantRecord | null;
  readonly user: UserRecord | null;
  /** Multi-tenant only: the platform-wide status, also for a person who is not a member of this scope. */
  readonly accountStatus: AccountStatus | null;
  readonly features: readonly FeatureRecord[];
  readonly platformFeatures: readonly PlatformFeatureRecord[];
  readonly entitlements: readonly EntitlementRecord[];
  /** Non-revoked assignments and grants. */
  readonly assignments: readonly AssignmentRecord[];
  readonly grants: readonly GrantRecord[];
  /** Approved sessions of this person while they are active platform staff (MT-20). */
  readonly supportSessions: readonly SupportSessionRecord[];
  /** The roles that the assignments and support sessions name. */
  readonly roles: readonly RoleRecord[];
}

export interface Revisions {
  readonly scopeRevision: number;
  readonly platformRevision: number | null;
}

/**
 * Reads and writes inside one atomic change. Every read sees the state that the change is checked against (STO-2).
 * Call the methods one after another, not in parallel.
 */
export interface ScopeTx {
  readonly scope: Scope;
  /** Platform-wide access. `null` outside the platform scope, so a tenant can never raise its own limits (MT-12). */
  readonly platform: PlatformTx | null;

  getScope(): Promise<ScopeRecord>;
  loadDecisionSnapshot(userId: string): Promise<DecisionSnapshot>;
  getUser(userId: string): Promise<UserRecord | null>;
  /** People whose ID or sign-in name (ignoring case) matches. Multi-tenant: any account, also a non-member. */
  findIdentities(userId: string, signInName: string): Promise<readonly { id: string; signInName: string }[]>;
  listRoles(): Promise<readonly RoleRecord[]>;
  getRole(roleId: string): Promise<RoleRecord | null>;
  /** Non-revoked only. */
  listAssignments(filter: { userId?: string; roleId?: string; givenBy?: string }): Promise<readonly AssignmentRecord[]>;
  /** Non-revoked only. */
  listGrants(filter: { userId?: string; givenBy?: string }): Promise<readonly GrantRecord[]>;
  /** Also returns a revoked grant. */
  getGrant(grantId: string): Promise<GrantRecord | null>;

  setOwner(owner: ScopeRecord): Promise<void>;
  /** Multi-tenant: creates the account when it does not exist. */
  insertUser(user: UserRecord): Promise<void>;
  /** Writes only the given fields and raises `version` (STO-6). */
  updateUser(
    userId: string,
    patch: { signInName?: string; status?: AccountStatus; defaultRolePending?: boolean },
  ): Promise<void>;
  /** Removes the user from this scope with their assignments and grants. */
  removeUser(userId: string): Promise<void>;
  insertRole(role: RoleRecord): Promise<void>;
  /** Writes only the given fields and raises `version`. */
  updateRole(
    roleId: string,
    patch: { name?: string; description?: string; permissions?: PermissionSet; isDefault?: boolean },
  ): Promise<void>;
  /** Also removes revoked and ended records that point to the role. Fails while a live one does. */
  deleteRole(roleId: string, now: Instant): Promise<void>;
  insertAssignment(assignment: AssignmentRecord): Promise<void>;
  updateAssignmentPeriod(
    assignmentId: string,
    period: { startsAt: Instant | null; endsAt: Instant | null },
  ): Promise<void>;
  revokeAssignment(assignmentId: string, at: Instant, by: string): Promise<void>;
  insertGrant(grant: GrantRecord): Promise<void>;
  revokeGrant(grantId: string, at: Instant, by: string): Promise<void>;
  /** Creates the record when the scope has none, and raises `version`. */
  setFeatureStatus(key: string, status: string): Promise<void>;
  appendAudit(entry: AuditEntry): Promise<void>;

  listSupportSessions(filter: { id?: string; roleId?: string }): Promise<readonly SupportSessionRecord[]>;
  updateSupportSession(
    sessionId: string,
    patch: { status: 'approved' | 'ended'; approvedBy?: string; startsAt?: Instant },
  ): Promise<void>;
  getInvitation(invitationId: string): Promise<InvitationRecord | null>;
  revokeInvitation(invitationId: string): Promise<void>;
}

export interface PlatformTx {
  /** The same atomic change, seen from one tenant. `null` when the tenant does not exist. */
  forTenant(tenantId: string): Promise<ScopeTx | null>;
  getTenant(tenantId: string): Promise<TenantRecord | null>;
  setTenantStatus(tenantId: string, status: TenantStatus): Promise<void>;
  listPlatformFeatures(): Promise<readonly PlatformFeatureRecord[]>;
  /** Creates the record when there is none, and raises `version`. */
  setPlatformFeature(feature: Omit<PlatformFeatureRecord, 'version'>): Promise<void>;
  listEntitlements(tenantId: string): Promise<readonly EntitlementRecord[]>;
  insertEntitlement(entitlement: EntitlementRecord): Promise<void>;
  removeEntitlement(tenantId: string, entitlementId: string): Promise<void>;
  getAccountStatus(userId: string): Promise<AccountStatus | null>;
  setAccountStatus(userId: string, status: AccountStatus): Promise<void>;
}

/** `CONFLICT`: another change came first, or the store refused a duplicate or a broken reference. Nothing was saved. */
export type AtomicResult<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly code: 'CONFLICT' };

/**
 * What a store must offer.
 *
 * - Refuse a tenant scope without a valid tenant ID before any query: call `assertScope` first (MT-4).
 * - Run `work` against one consistent state. Commit its writes together with `access_revision + 1` only if the revision
 *   did not change since the start, or return `CONFLICT` (STO-2 to STO-4). Without writes, change nothing.
 * - When `work` throws, save nothing and let the error pass.
 * - Enforce the uniqueness rules of STO-1 in the store.
 */
export interface StorageAdapter {
  readonly tenancy: Tenancy;
  loadDecisionSnapshot(scope: Scope, userId: string): Promise<DecisionSnapshot>;
  /** Needed only for the shared cache mode. */
  getRevisions?(scope: Scope): Promise<Revisions>;
  runAtomicScopeChange<T>(scope: Scope, work: (tx: ScopeTx) => Promise<T>): Promise<AtomicResult<T>>;
  /** Newest first. There is no way to change or delete an entry (ADM-16). */
  readAuditLog(scope: Scope, filter: AuditFilter): Promise<readonly StoredAuditEntry[]>;
  /** As `runAtomicScopeChange`, but creates the scope when it does not exist. */
  seedScope<T>(scope: Scope, work: (tx: ScopeTx) => Promise<T>): Promise<AtomicResult<T>>;
}

export interface MultiTenantStorageAdapter extends StorageAdapter {
  readonly tenancy: 'multi';
  /** Creates the tenant and runs `work` in one change. `CONFLICT` when the tenant exists. */
  createTenantAtomically<T>(
    tenant: TenantRecord,
    work: (platformTx: ScopeTx, tenantTx: ScopeTx) => Promise<T>,
  ): Promise<AtomicResult<T>>;
  /** Saves the session that `prepare` returns, in the same change. `tenantTx` is `null` when there is no such tenant. */
  createSupportSession(
    tenantId: string,
    prepare: (platformTx: ScopeTx, tenantTx: ScopeTx | null) => Promise<SupportSessionRecord>,
  ): Promise<AtomicResult<SupportSessionRecord>>;
  /** Saves the invitation that `prepare` returns, in the same change. */
  createInvitation(
    tenantId: string,
    prepare: (tx: ScopeTx) => Promise<InvitationRecord>,
  ): Promise<AtomicResult<InvitationRecord>>;
  /** Runs `accept` with the pending invitation, or `null`, and then marks it as used, in one change (MT-24). */
  consumeInvitation<T>(
    tenantId: string,
    secretHash: string,
    accept: (tx: ScopeTx, invitation: InvitationRecord | null) => Promise<T>,
  ): Promise<AtomicResult<T>>;
}

/** Fails before any query when the scope does not fit the store or has no valid tenant (MT-4). */
export function assertScope(scope: Scope, tenancy: Tenancy): void {
  switch (scope.kind) {
    case 'app':
      if (tenancy !== 'single') throw new TypeError('propylon: a multi-tenant store has no app scope');
      return;
    case 'platform':
      if (tenancy !== 'multi') throw new TypeError('propylon: a single-tenant store has no platform scope');
      return;
    case 'tenant':
      if (tenancy !== 'multi') throw new TypeError('propylon: a single-tenant store has no tenants');
      if (!parseTenantId(scope.tenantId).ok) throw new TypeError('propylon: a data call needs a valid tenant ID');
      return;
    default:
      throw new TypeError('propylon: unknown scope');
  }
}

/** Unambiguous, and different for every scope. */
export function scopeKey(scope: Scope): string {
  return scope.kind === 'tenant' ? `tenant:${scope.tenantId}` : scope.kind;
}
