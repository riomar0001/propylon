import { hasNotEnded, parseInstant } from '../core/instants.js';
import {
  assertScope,
  scopeKey,
  PLATFORM_SCOPE,
  type AccountStatus,
  type AssignmentRecord,
  type AtomicResult,
  type AuditEntry,
  type AuditFilter,
  type DecisionSnapshot,
  type EntitlementRecord,
  type FeatureRecord,
  type GrantRecord,
  type InvitationRecord,
  type MultiTenantStorageAdapter,
  type PlatformFeatureRecord,
  type PlatformTx,
  type Revisions,
  type RoleRecord,
  type Scope,
  type ScopeRecord,
  type ScopeTx,
  type StorageAdapter,
  type StoredAuditEntry,
  type SupportSessionRecord,
  type Tenancy,
  type TenantRecord,
  type TenantStatus,
  type UserRecord,
} from '../storage.js';

type Member = Omit<UserRecord, 'signInName'>;

interface Account {
  readonly id: string;
  readonly signInName: string;
  readonly status: AccountStatus;
}

interface ScopeState {
  revision: number;
  owner: ScopeRecord;
  tenant: TenantRecord | null;
  readonly members: Map<string, Member>;
  readonly roles: Map<string, RoleRecord>;
  readonly assignments: Map<string, AssignmentRecord>;
  readonly grants: Map<string, GrantRecord>;
  readonly features: Map<string, FeatureRecord>;
  readonly platformFeatures: Map<string, PlatformFeatureRecord>;
  readonly entitlements: Map<string, EntitlementRecord>;
  readonly supportSessions: Map<string, SupportSessionRecord>;
  readonly invitations: Map<string, InvitationRecord>;
}

/** Replaced as a whole at each commit and never changed in place, so a reader keeps one consistent state. */
interface Database {
  readonly scopes: ReadonlyMap<string, Readonly<ScopeState>>;
  readonly accounts: ReadonlyMap<string, Account>;
}

const PLATFORM_KEY = scopeKey(PLATFORM_SCOPE);

function emptyScope(tenant: TenantRecord | null): ScopeState {
  return {
    revision: 0,
    owner: { ownerId: null, pendingOwnerId: null },
    tenant,
    members: new Map(),
    roles: new Map(),
    assignments: new Map(),
    grants: new Map(),
    features: new Map(),
    platformFeatures: new Map(),
    entitlements: new Map(),
    supportSessions: new Map(),
    invitations: new Map(),
  };
}

/** The store refuses the write. Becomes `CONFLICT`. */
class ConstraintViolation extends Error {
  override readonly name = 'ConstraintViolation';
}

/** Thrown by the crash hook. */
export class SimulatedCrash extends Error {
  override readonly name = 'SimulatedCrash';
}

/** Test hooks (LIB-32). Each one acts once and then clears itself. */
export interface MemoryFaults {
  failNextRead(error?: Error): void;
  failNextWrite(error?: Error): void;
  /** The next `times` changes run and then lose against a concurrent one. */
  conflictNext(times?: number): void;
  /**
   * Stops the next change after `writes` writes. With `persistPartial` those writes stay, as in a store without
   * transactions; otherwise they are rolled back.
   */
  crashAfterWrites(writes: number, options?: { readonly persistPartial?: boolean }): void;
}

export interface MemoryAdapter extends StorageAdapter {
  readonly tenancy: 'single';
  readonly faults: MemoryFaults;
}

export interface MultiTenantMemoryAdapter extends MultiTenantStorageAdapter {
  readonly faults: MemoryFaults;
}

class FaultQueue implements MemoryFaults {
  #read: Error | null = null;
  #write: Error | null = null;
  #conflicts = 0;
  #crash: { readonly writes: number; readonly persistPartial: boolean } | null = null;

  failNextRead(error = new Error('simulated read failure')): void {
    this.#read = error;
  }

  failNextWrite(error = new Error('simulated write failure')): void {
    this.#write = error;
  }

  conflictNext(times = 1): void {
    this.#conflicts = times;
  }

  crashAfterWrites(writes: number, options: { readonly persistPartial?: boolean } = {}): void {
    this.#crash = { writes, persistPartial: options.persistPartial === true };
  }

  onRead(): void {
    const error = this.#read;
    this.#read = null;
    if (error !== null) throw error;
  }

  onWrite(writesBefore: number, persist: () => void): void {
    const error = this.#write;
    this.#write = null;
    if (error !== null) throw error;
    const crash = this.#crash;
    if (crash === null || writesBefore < crash.writes) return;
    this.#crash = null;
    if (crash.persistPartial) persist();
    throw new SimulatedCrash(`stopped after ${crash.writes} writes`);
  }

  takeConflict(): boolean {
    if (this.#conflicts === 0) return false;
    this.#conflicts -= 1;
    return true;
  }
}

function assertReadableDates(record: { startsAt?: string | null; endsAt?: string | null }): void {
  for (const instant of [record.startsAt, record.endsAt]) {
    if (instant !== undefined && instant !== null && parseInstant(instant) === null) {
      throw new TypeError('propylon: a stored instant must be ISO 8601 text with an offset');
    }
  }
}

function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function defined<T extends object>(patch: T): Partial<T> {
  return Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as Partial<T>;
}

function readUser(db: Database, state: Readonly<ScopeState>, userId: string): UserRecord | null {
  const member = state.members.get(userId);
  const account = db.accounts.get(userId);
  if (member === undefined || account === undefined) return null;
  return structuredClone({ ...member, signInName: account.signInName });
}

function readSnapshot(db: Database, scope: Scope, tenancy: Tenancy, userId: string): DecisionSnapshot {
  const state = db.scopes.get(scopeKey(scope)) ?? emptyScope(null);
  const platform = db.scopes.get(PLATFORM_KEY);
  const isTenant = scope.kind === 'tenant';
  const user = readUser(db, state, userId);
  const accountStatus = tenancy === 'multi' ? (db.accounts.get(userId)?.status ?? null) : null;

  const own = <T extends { readonly userId: string; readonly revokedAt: string | null }>(
    records: Map<string, T>,
  ): T[] =>
    user === null
      ? []
      : [...records.values()].filter((record) => record.userId === userId && record.revokedAt === null);
  const assignments = own(state.assignments);
  const isActiveStaff = platform?.members.get(userId)?.status === 'active';
  const supportSessions = isActiveStaff
    ? [...state.supportSessions.values()].filter((s) => s.staffId === userId && s.status === 'approved')
    : [];
  const roleIds = new Set([...assignments, ...supportSessions].map((source) => source.roleId));

  return structuredClone({
    scopeRevision: state.revision,
    platformRevision: tenancy === 'multi' ? (platform?.revision ?? 0) : null,
    tenant: state.tenant,
    user,
    accountStatus,
    features: [...state.features.values()],
    platformFeatures: isTenant ? [...(platform?.platformFeatures.values() ?? [])] : [],
    entitlements: isTenant ? [...state.entitlements.values()] : [],
    assignments,
    grants: own(state.grants),
    supportSessions,
    roles: [...state.roles.values()].filter((role) => roleIds.has(role.id)),
  });
}

class Change {
  readonly #commit: (change: Change) => void;
  readonly faults: FaultQueue;
  readonly tenancy: Tenancy;
  readonly base: Database;
  readonly scopes = new Map<string, ScopeState>();
  readonly accounts = new Map<string, Account>();
  readonly audit: { readonly key: string; readonly entry: AuditEntry }[] = [];
  #writes = 0;

  constructor(base: Database, tenancy: Tenancy, faults: FaultQueue, commit: (change: Change) => void) {
    this.base = base;
    this.tenancy = tenancy;
    this.faults = faults;
    this.#commit = commit;
  }

  get hasWrites(): boolean {
    return this.#writes > 0;
  }

  read(): Database {
    this.faults.onRead();
    if (this.scopes.size === 0 && this.accounts.size === 0) return this.base;
    return {
      scopes: this.scopes.size === 0 ? this.base.scopes : new Map([...this.base.scopes, ...this.scopes]),
      accounts: this.accounts.size === 0 ? this.base.accounts : new Map([...this.base.accounts, ...this.accounts]),
    };
  }

  write(key: string): ScopeState {
    this.faults.onWrite(this.#writes, () => this.#commit(this));
    this.#writes += 1;
    const existing = this.scopes.get(key);
    if (existing !== undefined) return existing;
    const state = this.base.scopes.get(key);
    if (state === undefined) throw new Error('propylon: the scope does not exist. Run the setup first');
    const copy = structuredClone(state) as ScopeState;
    this.scopes.set(key, copy);
    return copy;
  }
}

class MemoryTx implements ScopeTx, PlatformTx {
  readonly scope: Scope;
  readonly platform: PlatformTx | null;
  readonly #change: Change;
  readonly #key: string;

  constructor(change: Change, scope: Scope) {
    this.#change = change;
    this.scope = scope;
    this.#key = scopeKey(scope);
    this.platform = scope.kind === 'platform' ? this : null;
  }

  #state(): Readonly<ScopeState> {
    return this.#change.read().scopes.get(this.#key) ?? emptyScope(null);
  }

  #write(): ScopeState {
    return this.#change.write(this.#key);
  }

  async getScope(): Promise<ScopeRecord> {
    return structuredClone(this.#state().owner);
  }

  async loadDecisionSnapshot(userId: string): Promise<DecisionSnapshot> {
    return readSnapshot(this.#change.read(), this.scope, this.#change.tenancy, userId);
  }

  async getUser(userId: string): Promise<UserRecord | null> {
    return readUser(this.#change.read(), this.#state(), userId);
  }

  async findIdentities(userId: string, signInName: string): Promise<readonly { id: string; signInName: string }[]> {
    return [...this.#change.read().accounts.values()]
      .filter((account) => account.id === userId || sameName(account.signInName, signInName))
      .map((account) => ({ id: account.id, signInName: account.signInName }));
  }

  async listRoles(): Promise<readonly RoleRecord[]> {
    return structuredClone([...this.#state().roles.values()]);
  }

  async getRole(roleId: string): Promise<RoleRecord | null> {
    return structuredClone(this.#state().roles.get(roleId) ?? null);
  }

  async listAssignments(filter: { userId?: string; roleId?: string; givenBy?: string }) {
    return structuredClone(
      [...this.#state().assignments.values()].filter(
        (a) =>
          a.revokedAt === null &&
          (filter.userId === undefined || a.userId === filter.userId) &&
          (filter.roleId === undefined || a.roleId === filter.roleId) &&
          (filter.givenBy === undefined || a.givenBy === filter.givenBy),
      ),
    );
  }

  async listGrants(filter: { userId?: string; givenBy?: string }) {
    return structuredClone(
      [...this.#state().grants.values()].filter(
        (g) =>
          g.revokedAt === null &&
          (filter.userId === undefined || g.userId === filter.userId) &&
          (filter.givenBy === undefined || g.givenBy === filter.givenBy),
      ),
    );
  }

  async getGrant(grantId: string): Promise<GrantRecord | null> {
    return structuredClone(this.#state().grants.get(grantId) ?? null);
  }

  async setOwner(owner: ScopeRecord): Promise<void> {
    this.#write().owner = { ownerId: owner.ownerId, pendingOwnerId: owner.pendingOwnerId };
  }

  async insertUser(user: UserRecord): Promise<void> {
    const state = this.#write();
    const accounts = [...this.#change.read().accounts.values()];
    if (accounts.some((a) => a.id !== user.id && sameName(a.signInName, user.signInName))) {
      throw new ConstraintViolation('sign-in name');
    }
    if (state.members.has(user.id)) throw new ConstraintViolation('user');
    if (!accounts.some((account) => account.id === user.id)) {
      this.#change.accounts.set(user.id, { id: user.id, signInName: user.signInName, status: 'active' });
    }
    const { id, status, version, defaultRolePending } = user;
    state.members.set(id, { id, status, version, defaultRolePending });
  }

  async updateUser(
    userId: string,
    patch: { signInName?: string; status?: AccountStatus; defaultRolePending?: boolean },
  ): Promise<void> {
    const state = this.#write();
    const member = mustGet(state.members, userId);
    const { signInName, ...rest } = patch;
    state.members.set(userId, { ...member, ...defined(rest), version: member.version + 1 });
    if (signInName === undefined) return;
    const { accounts } = this.#change.read();
    if ([...accounts.values()].some((a) => a.id !== userId && sameName(a.signInName, signInName))) {
      throw new ConstraintViolation('sign-in name');
    }
    this.#change.accounts.set(userId, { ...mustGet(accounts, userId), signInName });
  }

  async removeUser(userId: string): Promise<void> {
    const state = this.#write();
    for (const records of [state.assignments, state.grants]) {
      for (const [id, record] of [...records]) if (record.userId === userId) records.delete(id);
    }
    state.members.delete(userId);
  }

  async insertRole(role: RoleRecord): Promise<void> {
    const { roles } = this.#write();
    if (roles.has(role.id)) throw new ConstraintViolation('role');
    this.#assertRoleIsUnique(roles, role);
    roles.set(role.id, structuredClone(role));
  }

  async updateRole(
    roleId: string,
    patch: { name?: string; description?: string; permissions?: RoleRecord['permissions']; isDefault?: boolean },
  ): Promise<void> {
    const { roles } = this.#write();
    const role = mustGet(roles, roleId);
    const next: RoleRecord = { ...role, ...structuredClone(defined(patch)), version: role.version + 1 };
    this.#assertRoleIsUnique(roles, next);
    roles.set(roleId, next);
  }

  #assertRoleIsUnique(roles: ReadonlyMap<string, RoleRecord>, role: RoleRecord): void {
    for (const other of roles.values()) {
      if (other.id === role.id) continue;
      if (sameName(other.name, role.name)) throw new ConstraintViolation('role name');
      if (other.isSystem && role.isSystem) throw new ConstraintViolation('system role');
      if (other.isDefault && role.isDefault) throw new ConstraintViolation('default role');
    }
  }

  async deleteRole(roleId: string, now: string): Promise<void> {
    const state = this.#write();
    const at = parseInstant(now);
    if (at === null) throw new TypeError('propylon: unreadable instant');
    for (const [id, assignment] of [...state.assignments]) {
      if (assignment.roleId !== roleId) continue;
      if (assignment.revokedAt === null && hasNotEnded(assignment, at)) throw new ConstraintViolation('role in use');
      state.assignments.delete(id);
    }
    for (const [id, session] of [...state.supportSessions]) {
      if (session.roleId !== roleId) continue;
      if (session.status !== 'ended' && hasNotEnded(session, at)) throw new ConstraintViolation('role in use');
      state.supportSessions.delete(id);
    }
    for (const [id, invitation] of [...state.invitations]) {
      if (invitation.roleId === roleId) state.invitations.delete(id);
    }
    state.roles.delete(roleId);
  }

  async insertAssignment(assignment: AssignmentRecord): Promise<void> {
    assertReadableDates(assignment);
    const { assignments, members, roles } = this.#write();
    if (!members.has(assignment.userId) || !roles.has(assignment.roleId)) throw new ConstraintViolation('reference');
    const isDuplicate = [...assignments.values()].some(
      (a) => a.revokedAt === null && a.userId === assignment.userId && a.roleId === assignment.roleId,
    );
    if (isDuplicate || assignments.has(assignment.id)) throw new ConstraintViolation('assignment');
    assignments.set(assignment.id, structuredClone(assignment));
  }

  async updateAssignmentPeriod(id: string, period: { startsAt: string | null; endsAt: string | null }): Promise<void> {
    assertReadableDates(period);
    const { assignments } = this.#write();
    const { startsAt, endsAt } = period;
    assignments.set(id, { ...mustGet(assignments, id), startsAt, endsAt });
  }

  async revokeAssignment(id: string, at: string, by: string): Promise<void> {
    const { assignments } = this.#write();
    assignments.set(id, { ...mustGet(assignments, id), revokedAt: at, revokedBy: by });
  }

  async insertGrant(grant: GrantRecord): Promise<void> {
    assertReadableDates(grant);
    const { grants, members } = this.#write();
    if (!members.has(grant.userId)) throw new ConstraintViolation('reference');
    const isDuplicate = [...grants.values()].some(
      (g) =>
        g.revokedAt === null &&
        g.userId === grant.userId &&
        g.featureKey === grant.featureKey &&
        g.action === grant.action,
    );
    if (isDuplicate || grants.has(grant.id)) throw new ConstraintViolation('grant');
    grants.set(grant.id, structuredClone(grant));
  }

  async revokeGrant(id: string, at: string, by: string): Promise<void> {
    const { grants } = this.#write();
    grants.set(id, { ...mustGet(grants, id), revokedAt: at, revokedBy: by });
  }

  async setFeatureStatus(key: string, status: string): Promise<void> {
    const { features } = this.#write();
    features.set(key, { key, status, version: (features.get(key)?.version ?? 0) + 1 });
  }

  async appendAudit(entry: AuditEntry): Promise<void> {
    this.#write();
    this.#change.audit.push({ key: this.#key, entry: structuredClone(entry) });
  }

  async listSupportSessions(filter: { id?: string; roleId?: string }) {
    return structuredClone(
      [...this.#state().supportSessions.values()].filter(
        (s) =>
          (filter.id === undefined || s.id === filter.id) &&
          (filter.roleId === undefined || s.roleId === filter.roleId),
      ),
    );
  }

  async updateSupportSession(
    id: string,
    patch: { status: 'approved' | 'ended'; approvedBy?: string; startsAt?: string },
  ): Promise<void> {
    assertReadableDates(patch);
    const { supportSessions } = this.#write();
    supportSessions.set(id, { ...mustGet(supportSessions, id), ...defined(patch) });
  }

  async getInvitation(id: string): Promise<InvitationRecord | null> {
    return structuredClone(this.#state().invitations.get(id) ?? null);
  }

  async revokeInvitation(id: string): Promise<void> {
    const { invitations } = this.#write();
    invitations.set(id, { ...mustGet(invitations, id), status: 'revoked' });
  }

  async forTenant(tenantId: string): Promise<ScopeTx | null> {
    const scope: Scope = { kind: 'tenant', tenantId };
    assertScope(scope, this.#change.tenancy);
    return this.#change.read().scopes.has(scopeKey(scope)) ? new MemoryTx(this.#change, scope) : null;
  }

  #tenantState(tenantId: string): Readonly<ScopeState> | undefined {
    return this.#change.read().scopes.get(scopeKey({ kind: 'tenant', tenantId }));
  }

  #writeTenant(tenantId: string): ScopeState {
    return this.#change.write(scopeKey({ kind: 'tenant', tenantId }));
  }

  async getTenant(tenantId: string): Promise<TenantRecord | null> {
    return structuredClone(this.#tenantState(tenantId)?.tenant ?? null);
  }

  async setTenantStatus(tenantId: string, status: TenantStatus): Promise<void> {
    const state = this.#writeTenant(tenantId);
    if (state.tenant === null) throw new Error('propylon: the tenant does not exist');
    state.tenant = { ...state.tenant, status };
  }

  async listPlatformFeatures(): Promise<readonly PlatformFeatureRecord[]> {
    return structuredClone([...this.#state().platformFeatures.values()]);
  }

  async setPlatformFeature(feature: Omit<PlatformFeatureRecord, 'version'>): Promise<void> {
    const { platformFeatures } = this.#write();
    const version = (platformFeatures.get(feature.key)?.version ?? 0) + 1;
    platformFeatures.set(feature.key, structuredClone({ ...feature, version }));
  }

  async listEntitlements(tenantId: string): Promise<readonly EntitlementRecord[]> {
    return structuredClone([...(this.#tenantState(tenantId)?.entitlements.values() ?? [])]);
  }

  async insertEntitlement(entitlement: EntitlementRecord): Promise<void> {
    assertReadableDates(entitlement);
    this.#writeTenant(entitlement.tenantId).entitlements.set(entitlement.id, structuredClone(entitlement));
  }

  async removeEntitlement(tenantId: string, entitlementId: string): Promise<void> {
    this.#writeTenant(tenantId).entitlements.delete(entitlementId);
  }

  async getAccountStatus(userId: string): Promise<AccountStatus | null> {
    return this.#change.read().accounts.get(userId)?.status ?? null;
  }

  async setAccountStatus(userId: string, status: AccountStatus): Promise<void> {
    this.#write();
    this.#change.accounts.set(userId, { ...mustGet(this.#change.read().accounts, userId), status });
  }
}

function mustGet<T>(records: ReadonlyMap<string, T>, id: string): T {
  const record = records.get(id);
  if (record === undefined) throw new Error('propylon: the record does not exist in this scope');
  return record;
}

class MemoryStore implements Omit<MultiTenantStorageAdapter, 'tenancy'> {
  readonly tenancy: Tenancy;
  readonly faults = new FaultQueue();
  #db: Database = { scopes: new Map(), accounts: new Map() };
  // shortcut: the audit log is never trimmed. Use a durable adapter for a long-running app.
  readonly #audit = new Map<string, StoredAuditEntry[]>();

  constructor(tenancy: Tenancy) {
    this.tenancy = tenancy;
  }

  async loadDecisionSnapshot(scope: Scope, userId: string): Promise<DecisionSnapshot> {
    assertScope(scope, this.tenancy);
    this.faults.onRead();
    return readSnapshot(this.#db, scope, this.tenancy, userId);
  }

  async getRevisions(scope: Scope): Promise<Revisions> {
    assertScope(scope, this.tenancy);
    this.faults.onRead();
    return {
      scopeRevision: this.#db.scopes.get(scopeKey(scope))?.revision ?? 0,
      platformRevision: this.tenancy === 'multi' ? (this.#db.scopes.get(PLATFORM_KEY)?.revision ?? 0) : null,
    };
  }

  async runAtomicScopeChange<T>(scope: Scope, work: (tx: ScopeTx) => Promise<T>): Promise<AtomicResult<T>> {
    assertScope(scope, this.tenancy);
    return this.#run((change) => work(new MemoryTx(change, scope)));
  }

  async seedScope<T>(scope: Scope, work: (tx: ScopeTx) => Promise<T>): Promise<AtomicResult<T>> {
    assertScope(scope, this.tenancy);
    if (scope.kind === 'tenant') throw new TypeError('propylon: create a tenant with createTenantAtomically');
    return this.#run((change) => {
      const key = scopeKey(scope);
      if (!change.base.scopes.has(key)) change.scopes.set(key, emptyScope(null));
      return work(new MemoryTx(change, scope));
    });
  }

  async readAuditLog(scope: Scope, filter: AuditFilter): Promise<readonly StoredAuditEntry[]> {
    assertScope(scope, this.tenancy);
    this.faults.onRead();
    const log = this.#audit.get(scopeKey(scope)) ?? [];
    const entries: StoredAuditEntry[] = [];
    const end = Math.min(log.length, (filter.beforeSequence ?? Infinity) - 1);
    for (let i = end - 1; i >= 0 && entries.length < filter.limit; i--) {
      const entry = log[i]!;
      if (filter.actorId !== undefined && entry.actorId !== filter.actorId) continue;
      if (filter.operation !== undefined && entry.operation !== filter.operation) continue;
      if (filter.targetId !== undefined && entry.target.id !== filter.targetId) continue;
      entries.push(entry);
    }
    return structuredClone(entries);
  }

  async createTenantAtomically<T>(
    tenant: TenantRecord,
    work: (platformTx: ScopeTx, tenantTx: ScopeTx) => Promise<T>,
  ): Promise<AtomicResult<T>> {
    const scope: Scope = { kind: 'tenant', tenantId: tenant.id };
    assertScope(scope, this.tenancy);
    return this.#run((change) => {
      const key = scopeKey(scope);
      if (change.base.scopes.has(key)) throw new ConstraintViolation('tenant');
      change.scopes.set(key, emptyScope(structuredClone(tenant)));
      return work(new MemoryTx(change, PLATFORM_SCOPE), new MemoryTx(change, scope));
    });
  }

  async createSupportSession(
    tenantId: string,
    prepare: (platformTx: ScopeTx, tenantTx: ScopeTx | null) => Promise<SupportSessionRecord>,
  ): Promise<AtomicResult<SupportSessionRecord>> {
    const scope: Scope = { kind: 'tenant', tenantId };
    assertScope(scope, this.tenancy);
    return this.#run(async (change) => {
      const platformTx = new MemoryTx(change, PLATFORM_SCOPE);
      const session = await prepare(platformTx, await platformTx.forTenant(tenantId));
      assertReadableDates(session);
      const state = change.write(scopeKey(scope));
      if (!state.roles.has(session.roleId)) throw new ConstraintViolation('reference');
      state.supportSessions.set(session.id, structuredClone(session));
      return session;
    });
  }

  async createInvitation(
    tenantId: string,
    prepare: (tx: ScopeTx) => Promise<InvitationRecord>,
  ): Promise<AtomicResult<InvitationRecord>> {
    return this.#runForTenant(tenantId, async (tx, state) => {
      const invitation = await prepare(tx);
      assertReadableDates(invitation);
      const { invitations, roles } = state();
      if (invitation.roleId !== null && !roles.has(invitation.roleId)) throw new ConstraintViolation('reference');
      if ([...invitations.values()].some((other) => other.secretHash === invitation.secretHash)) {
        throw new ConstraintViolation('invitation');
      }
      invitations.set(invitation.id, structuredClone(invitation));
      return invitation;
    });
  }

  async consumeInvitation<T>(
    tenantId: string,
    secretHash: string,
    accept: (tx: ScopeTx, invitation: InvitationRecord | null) => Promise<T>,
  ): Promise<AtomicResult<T>> {
    return this.#runForTenant(tenantId, async (tx, state, read) => {
      const invitation = [...read().invitations.values()].find(
        (candidate) => candidate.secretHash === secretHash && candidate.status === 'pending',
      );
      if (invitation === undefined) return accept(tx, null);
      const result = await accept(tx, structuredClone(invitation));
      state().invitations.set(invitation.id, { ...invitation, status: 'accepted' });
      return result;
    });
  }

  #runForTenant<T>(
    tenantId: string,
    work: (tx: ScopeTx, write: () => ScopeState, read: () => Readonly<ScopeState>) => Promise<T>,
  ): Promise<AtomicResult<T>> {
    const scope: Scope = { kind: 'tenant', tenantId };
    assertScope(scope, this.tenancy);
    const key = scopeKey(scope);
    return this.#run((change) =>
      work(
        new MemoryTx(change, scope),
        () => change.write(key),
        () => change.read().scopes.get(key) ?? emptyScope(null),
      ),
    );
  }

  async #run<T>(work: (change: Change) => Promise<T>): Promise<AtomicResult<T>> {
    const change = new Change(this.#db, this.tenancy, this.faults, (partial) => this.#commit(partial));
    try {
      const data = await work(change);
      if (this.faults.takeConflict()) return { ok: false, code: 'CONFLICT' };
      if (change.hasWrites) this.#commit(change);
      return { ok: true, data };
    } catch (error) {
      if (error instanceof ConstraintViolation) return { ok: false, code: 'CONFLICT' };
      throw error;
    }
  }

  /** Runs without a pause, so nothing can change between the check and the swap. */
  #commit(change: Change): void {
    const current = this.#db;
    // A tenant's guards also read platform data, so the platform must not have changed either.
    for (const key of new Set([...change.scopes.keys(), PLATFORM_KEY])) {
      if (current.scopes.get(key) !== change.base.scopes.get(key)) throw new ConstraintViolation('revision');
    }
    for (const account of change.accounts.values()) {
      const isTaken = [...current.accounts.values()].some(
        (other) => other.id !== account.id && sameName(other.signInName, account.signInName),
      );
      if (isTaken || current.accounts.get(account.id) !== change.base.accounts.get(account.id)) {
        throw new ConstraintViolation('account');
      }
    }
    const committed = [...change.scopes].map(
      ([key, state]) => [key, { ...state, revision: state.revision + 1 }] as const,
    );
    this.#db = {
      scopes: new Map([...current.scopes, ...committed]),
      accounts: change.accounts.size === 0 ? current.accounts : new Map([...current.accounts, ...change.accounts]),
    };
    for (const { key, entry } of change.audit) {
      const log = this.#audit.get(key) ?? [];
      log.push({ ...entry, sequence: log.length + 1 });
      this.#audit.set(key, log);
    }
  }
}

/** An in-memory store for tests and local development. Its data ends with the process. */
export function createMemoryAdapter(options?: { readonly tenancy?: 'single' }): MemoryAdapter;
export function createMemoryAdapter(options: { readonly tenancy: 'multi' }): MultiTenantMemoryAdapter;
export function createMemoryAdapter(
  options: { readonly tenancy?: Tenancy } = {},
): MemoryAdapter | MultiTenantMemoryAdapter {
  return new MemoryStore(options.tenancy ?? 'single') as unknown as MemoryAdapter | MultiTenantMemoryAdapter;
}
