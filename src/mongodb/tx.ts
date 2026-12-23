import type { Db } from 'mongodb';
import type { PermissionSet } from '../core/permissions.js';
import {
  assertScope,
  type AccountStatus,
  type AssignmentRecord,
  type AuditEntry,
  type DecisionSnapshot,
  type EntitlementRecord,
  type FeatureRecord,
  type GrantRecord,
  type InvitationRecord,
  type PlatformFeatureRecord,
  type PlatformTx,
  type RoleRecord,
  type Scope,
  type ScopeRecord,
  type ScopeTx,
  type SupportSessionRecord,
  type TenantRecord,
  type TenantStatus,
  type UserRecord,
} from '../storage.js';
import { collection, nameOf, type CollectionName } from './collections.js';
import { decode, encode, nameKey, toDate, where, type Row } from './records.js';
import { PLATFORM_ID, type OperationOptions, type Send, type Session } from './session.js';

export function scopeIdOf(scope: Scope): string {
  if (scope.kind === 'tenant') return scope.tenantId;
  return scope.kind === 'platform' ? PLATFORM_ID : '@app';
}

function toUser(member: Row | undefined, account: Row | undefined): UserRecord | null {
  if (member === undefined || account === undefined) return null;
  return { ...decode<Omit<UserRecord, 'signInName'>>(member), signInName: String(account['signInName']) };
}

function toTenant(scope: Row): TenantRecord {
  return { id: String(scope['_id']), name: String(scope['name']), status: scope['status'] as TenantStatus };
}

const byId = (a: { readonly id: string }, b: { readonly id: string }): number => (a.id < b.id ? -1 : 1);

/**
 * Everything about one person in one query, so that a snapshot always shows one moment. It starts at a document that the
 * setup creates, and joins the rest. A transaction allows `$lookup`, but not `$unionWith` or `$facet`.
 */
export async function readSnapshot(send: Send, scope: Scope, userId: string): Promise<DecisionSnapshot> {
  const scopeId = scopeIdOf(scope);
  const isMulti = scope.kind !== 'app';
  const isTenant = scope.kind === 'tenant';
  const join = (as: string, name: CollectionName, filter: Row, ...then: readonly Row[]): Row => ({
    $lookup: { from: nameOf(name), pipeline: [{ $match: filter }, ...then], as },
  });
  const itsRole: Row = {
    $lookup: {
      from: nameOf('roles'),
      localField: 'roleId',
      foreignField: 'id',
      pipeline: [{ $match: where({ scopeId }) }],
      as: 'role',
    },
  };
  const own = { ...where({ scopeId, userId }), revokedAt: null };
  const pipeline = [
    { $match: where({ _id: isMulti ? PLATFORM_ID : scopeId }) },
    { $project: { revision: 1 } },
    join('scope', 'scopes', where({ _id: scopeId })),
    join('account', 'accounts', where({ _id: userId })),
    join('member', 'members', where({ scopeId, id: userId })),
    join('features', 'features', where({ scopeId })),
    join('assignments', 'assignments', own, itsRole),
    join('grants', 'grants', own),
    ...(isMulti
      ? [
          join('staff', 'members', where({ scopeId: PLATFORM_ID, id: userId, status: 'active' })),
          join('sessions', 'support_sessions', where({ scopeId, staffId: userId, status: 'approved' }), itsRole),
        ]
      : []),
    ...(isTenant
      ? [join('platformFeatures', 'platform_features', {}), join('entitlements', 'entitlements', where({ scopeId }))]
      : []),
  ];
  const [found] = await send((db, options) => collection(db, 'scopes').aggregate(pipeline, options).toArray());

  const rowsOf = (part: string): readonly Row[] => (found?.[part] as readonly Row[] | undefined) ?? [];
  const recordsOf = <T extends { readonly id: string }>(rows: readonly Row[]): T[] => rows.map(decode<T>).sort(byId);
  const featuresOf = <T extends FeatureRecord>(part: string): T[] =>
    rowsOf(part)
      .map(decode<T>)
      .sort((a, b) => (a.key < b.key ? -1 : 1));
  const roles = new Map<string, RoleRecord>();
  const takeRoles = (rows: readonly Row[]): readonly Row[] =>
    rows.map(({ role, ...row }) => {
      for (const record of (role as readonly Row[]).map(decode<RoleRecord>)) roles.set(record.id, record);
      return row;
    });

  const [scopeRow] = rowsOf('scope');
  const [account] = rowsOf('account');
  const isActiveStaff = rowsOf('staff').length > 0;
  return {
    scopeRevision: Number(scopeRow?.['revision'] ?? 0),
    platformRevision: isMulti ? Number(found?.['revision'] ?? 0) : null,
    tenant: isTenant && scopeRow !== undefined ? toTenant(scopeRow) : null,
    user: toUser(rowsOf('member')[0], account),
    accountStatus: isMulti ? ((account?.['status'] as AccountStatus | undefined) ?? null) : null,
    features: featuresOf('features'),
    platformFeatures: featuresOf('platformFeatures'),
    entitlements: recordsOf(rowsOf('entitlements')),
    assignments: recordsOf(takeRoles(rowsOf('assignments'))),
    grants: recordsOf(rowsOf('grants')),
    supportSessions: isActiveStaff ? recordsOf(takeRoles(rowsOf('sessions'))) : [],
    roles: [...roles.values()].sort(byId),
  };
}

export class MongoTx implements ScopeTx, PlatformTx {
  readonly scope: Scope;
  readonly platform: PlatformTx | null;
  readonly #session: Session;
  readonly #id: string;

  constructor(session: Session, scope: Scope) {
    this.scope = scope;
    this.platform = scope.kind === 'platform' ? this : null;
    this.#session = session;
    this.#id = scopeIdOf(scope);
  }

  /** Reads records of this scope. */
  async #list<T>(name: CollectionName, filter: Row, sort: Record<string, 1 | -1> = { id: 1 }, limit = 0): Promise<T[]> {
    const mine = { ...where({ scopeId: this.#id }), ...filter };
    const rows = await this.#session.send((db, options) =>
      collection(db, name)
        .find(mine, { ...options, sort, limit })
        .toArray(),
    );
    return rows.map(decode<T>);
  }

  async #one<T>(name: CollectionName, filter: Row): Promise<T | null> {
    return (await this.#list<T>(name, filter, { id: 1 }, 1))[0] ?? null;
  }

  async #account(userId: string): Promise<Row | null> {
    return this.#session.send((db, options) => collection(db, 'accounts').findOne(where({ _id: userId }), options));
  }

  async #write<T>(operation: (db: Db, options: OperationOptions) => Promise<T>): Promise<T> {
    await this.#session.touch(this.#id);
    return this.#session.send(operation);
  }

  async #insert(name: CollectionName, record: object, extra: Row = {}): Promise<void> {
    const row = { ...encode(record), ...extra, scopeId: this.#id };
    await this.#write((db, options) => collection(db, name).insertOne(row, options));
  }

  /** Changes one record of this scope, which must exist. */
  async #update(name: CollectionName, id: string, change: Row): Promise<void> {
    const mine = where({ scopeId: this.#id, id });
    const { matchedCount } = await this.#write((db, options) => collection(db, name).updateOne(mine, change, options));
    if (matchedCount !== 1) throw new Error('propylon: the record does not exist in this scope');
  }

  async #updateScope(fields: Row): Promise<void> {
    const mine = where({ _id: this.#id });
    await this.#write((db, options) => collection(db, 'scopes').updateOne(mine, { $set: fields }, options));
  }

  async #delete(name: CollectionName, filter: Row): Promise<void> {
    const mine = { ...where({ scopeId: this.#id }), ...filter };
    await this.#write((db, options) => collection(db, name).deleteMany(mine, options));
  }

  /** MongoDB has no foreign keys. A parallel change cannot remove the record: it raises the same revision. */
  async #requireReference(name: 'members' | 'roles', id: string): Promise<void> {
    if ((await this.#one(name, where({ id }))) === null) this.#session.refuse('the record points to nothing');
  }

  async getScope(): Promise<ScopeRecord> {
    const scope = await this.#session.send((db, options) =>
      collection(db, 'scopes').findOne(where({ _id: this.#id }), options),
    );
    const { ownerId = null, pendingOwnerId = null } = (scope ?? {}) as Partial<ScopeRecord>;
    return { ownerId, pendingOwnerId };
  }

  loadDecisionSnapshot(userId: string): Promise<DecisionSnapshot> {
    return readSnapshot(this.#session.send, this.scope, userId);
  }

  async getUser(userId: string): Promise<UserRecord | null> {
    const member = await this.#one<Row>('members', where({ id: userId }));
    if (member === null) return null;
    return toUser(member, (await this.#account(userId)) ?? undefined);
  }

  async findIdentities(userId: string, signInName: string): Promise<readonly { id: string; signInName: string }[]> {
    const either = { $or: [where({ _id: userId }), where({ nameKey: nameKey(signInName) })] };
    const rows = await this.#session.send((db, options) =>
      collection(db, 'accounts')
        .find(either, { ...options, sort: { _id: 1 } })
        .toArray(),
    );
    return rows.map((row) => ({ id: String(row['_id']), signInName: String(row['signInName']) }));
  }

  listRoles(): Promise<readonly RoleRecord[]> {
    return this.#list('roles', {}, { nameKey: 1 });
  }

  getRole(roleId: string): Promise<RoleRecord | null> {
    return this.#one('roles', where({ id: roleId }));
  }

  listAssignments(filter: {
    userId?: string;
    roleId?: string;
    givenBy?: string;
  }): Promise<readonly AssignmentRecord[]> {
    const { userId, roleId, givenBy } = filter;
    return this.#list('assignments', { ...where({ userId, roleId, givenBy }), revokedAt: null });
  }

  listGrants({ userId, givenBy }: { userId?: string; givenBy?: string }): Promise<readonly GrantRecord[]> {
    return this.#list('grants', { ...where({ userId, givenBy }), revokedAt: null });
  }

  getGrant(grantId: string): Promise<GrantRecord | null> {
    return this.#one('grants', where({ id: grantId }));
  }

  setOwner({ ownerId, pendingOwnerId }: ScopeRecord): Promise<void> {
    return this.#updateScope({ ownerId, pendingOwnerId });
  }

  async insertUser({ signInName, ...member }: UserRecord): Promise<void> {
    if ((await this.#account(member.id)) === null) {
      const account: Row = { _id: member.id, signInName, nameKey: nameKey(signInName), status: 'active' };
      await this.#write((db, options) => collection(db, 'accounts').insertOne(account, options));
    }
    await this.#insert('members', member);
  }

  async updateUser(
    userId: string,
    patch: { signInName?: string; status?: AccountStatus; defaultRolePending?: boolean },
  ): Promise<void> {
    const { signInName, status, defaultRolePending } = patch;
    await this.#raiseVersion('members', userId, { status, defaultRolePending });
    if (signInName === undefined) return;
    const change = { $set: { signInName, nameKey: nameKey(signInName) } };
    await this.#write((db, options) => collection(db, 'accounts').updateOne(where({ _id: userId }), change, options));
  }

  async #raiseVersion(name: CollectionName, id: string, patch: Row): Promise<void> {
    const fields = encode(patch);
    const set = Object.keys(fields).length === 0 ? {} : { $set: fields };
    await this.#update(name, id, { ...set, $inc: { version: 1 } });
  }

  async removeUser(userId: string): Promise<void> {
    await this.#delete('assignments', where({ userId }));
    await this.#delete('grants', where({ userId }));
    await this.#delete('members', where({ id: userId }));
  }

  insertRole(role: RoleRecord): Promise<void> {
    return this.#insert('roles', role, { nameKey: nameKey(role.name) });
  }

  updateRole(
    roleId: string,
    patch: { name?: string; description?: string; permissions?: PermissionSet; isDefault?: boolean },
  ): Promise<void> {
    const { name, description, permissions, isDefault } = patch;
    const key = name === undefined ? undefined : nameKey(name);
    return this.#raiseVersion('roles', roleId, { name, nameKey: key, description, permissions, isDefault });
  }

  async deleteRole(roleId: string, now: string): Promise<void> {
    const hasEnded = { endsAt: { $lte: toDate(now) } };
    const ofRole = where({ roleId });
    await this.#delete('assignments', { ...ofRole, $or: [{ revokedAt: { $ne: null } }, hasEnded] });
    if (this.scope.kind !== 'app') {
      await this.#delete('support_sessions', { ...ofRole, $or: [{ status: 'ended' }, hasEnded] });
      await this.#delete('invitations', ofRole);
    }
    const isInUse =
      (await this.#one('assignments', ofRole)) !== null || (await this.listSupportSessions({ roleId })).length > 0;
    if (isInUse) this.#session.refuse('the role is in use');
    await this.#delete('roles', where({ id: roleId }));
  }

  async insertAssignment(assignment: AssignmentRecord): Promise<void> {
    await this.#requireReference('members', assignment.userId);
    await this.#requireReference('roles', assignment.roleId);
    await this.#insert('assignments', assignment);
  }

  updateAssignmentPeriod(
    id: string,
    { startsAt, endsAt }: Pick<AssignmentRecord, 'startsAt' | 'endsAt'>,
  ): Promise<void> {
    return this.#update('assignments', id, { $set: encode({ startsAt, endsAt }) });
  }

  revokeAssignment(id: string, at: string, by: string): Promise<void> {
    return this.#update('assignments', id, { $set: encode({ revokedAt: at, revokedBy: by }) });
  }

  async insertGrant(grant: GrantRecord): Promise<void> {
    await this.#requireReference('members', grant.userId);
    await this.#insert('grants', grant);
  }

  revokeGrant(id: string, at: string, by: string): Promise<void> {
    return this.#update('grants', id, { $set: encode({ revokedAt: at, revokedBy: by }) });
  }

  async setFeatureStatus(key: string, status: string): Promise<void> {
    const change = { $set: { status }, $inc: { version: 1 } };
    await this.#write((db, options) =>
      collection(db, 'features').updateOne(where({ scopeId: this.#id, key }), change, { ...options, upsert: true }),
    );
  }

  async appendAudit(entry: AuditEntry): Promise<void> {
    const [last] = await this.#list<{ sequence: number }>('audit_log', {}, { sequence: -1 }, 1);
    await this.#insert('audit_log', entry, { sequence: (last?.sequence ?? 0) + 1 });
  }

  async listSupportSessions({
    id,
    roleId,
  }: {
    id?: string;
    roleId?: string;
  }): Promise<readonly SupportSessionRecord[]> {
    return this.scope.kind === 'app' ? [] : this.#list('support_sessions', where({ id, roleId }));
  }

  /** Not a part of `ScopeTx`. Only the adapter method with the same purpose calls it. */
  async insertSupportSession(session: SupportSessionRecord): Promise<void> {
    await this.#requireReference('roles', session.roleId);
    if ((await this.#account(session.staffId)) === null) this.#session.refuse('the staff member has no account');
    await this.#insert('support_sessions', session);
  }

  updateSupportSession(
    id: string,
    { status, approvedBy, startsAt }: { status: 'approved' | 'ended'; approvedBy?: string; startsAt?: string },
  ): Promise<void> {
    return this.#update('support_sessions', id, { $set: encode({ status, approvedBy, startsAt }) });
  }

  getInvitation(id: string): Promise<InvitationRecord | null> {
    return this.#one('invitations', where({ id }));
  }

  findPendingInvitation(secretHash: string): Promise<InvitationRecord | null> {
    return this.#one('invitations', where({ secretHash, status: 'pending' }));
  }

  async insertInvitation(invitation: InvitationRecord): Promise<void> {
    if (invitation.roleId !== null) await this.#requireReference('roles', invitation.roleId);
    await this.#insert('invitations', invitation);
  }

  revokeInvitation(id: string): Promise<void> {
    return this.setInvitationStatus(id, 'revoked');
  }

  setInvitationStatus(id: string, status: InvitationRecord['status']): Promise<void> {
    return this.#update('invitations', id, { $set: { status } });
  }

  /** The same transaction, for another tenant. Every platform method below names its tenant through this. */
  #forTenant(tenantId: string): MongoTx {
    const scope: Scope = { kind: 'tenant', tenantId };
    assertScope(scope, 'multi');
    return new MongoTx(this.#session, scope);
  }

  async forTenant(tenantId: string): Promise<MongoTx | null> {
    return (await this.getTenant(tenantId)) === null ? null : this.#forTenant(tenantId);
  }

  async getTenant(tenantId: string): Promise<TenantRecord | null> {
    const mine = where({ _id: this.#forTenant(tenantId).#id });
    const scope = await this.#session.send((db, options) => collection(db, 'scopes').findOne(mine, options));
    return scope === null ? null : toTenant(scope);
  }

  setTenantStatus(tenantId: string, status: TenantStatus): Promise<void> {
    return this.#forTenant(tenantId).#updateScope({ status });
  }

  async listPlatformFeatures(): Promise<readonly PlatformFeatureRecord[]> {
    const rows = await this.#session.send((db, options) =>
      collection(db, 'platform_features')
        .find({}, { ...options, sort: { key: 1 } })
        .toArray(),
    );
    return rows.map(decode<PlatformFeatureRecord>);
  }

  async setPlatformFeature(feature: Omit<PlatformFeatureRecord, 'version'>): Promise<void> {
    const { key, status, previewTenants, defaultTenantStatus } = feature;
    const change = { $set: { key, status, previewTenants, defaultTenantStatus }, $inc: { version: 1 } };
    await this.#write((db, options) =>
      collection(db, 'platform_features').updateOne(where({ _id: key }), change, { ...options, upsert: true }),
    );
  }

  async listEntitlements(tenantId: string): Promise<readonly EntitlementRecord[]> {
    return this.#forTenant(tenantId).#list('entitlements', {});
  }

  insertEntitlement(entitlement: EntitlementRecord): Promise<void> {
    return this.#forTenant(entitlement.tenantId).#insert('entitlements', entitlement);
  }

  removeEntitlement(tenantId: string, entitlementId: string): Promise<void> {
    return this.#forTenant(tenantId).#delete('entitlements', where({ id: entitlementId }));
  }

  async getAccountStatus(userId: string): Promise<AccountStatus | null> {
    return ((await this.#account(userId))?.['status'] as AccountStatus | undefined) ?? null;
  }

  async setAccountStatus(userId: string, status: AccountStatus): Promise<void> {
    const change = { $set: { status } };
    const { matchedCount } = await this.#write((db, options) =>
      collection(db, 'accounts').updateOne(where({ _id: userId }), change, options),
    );
    if (matchedCount !== 1) throw new Error('propylon: the account does not exist');
  }
}
