import type { Settings } from '../runtime/config.js';
import {
  checkDecision,
  checkDelegation,
  evaluateAccess,
  heldUntil,
  isActiveAt,
  type AccessState,
  type HeldUntil,
  type StoredPeriod,
} from '../core/index.js';
import { Rejection, type RbacErrorCode } from '../errors.js';
import { hasNotEnded, periodBounds } from '../core/instants.js';
import { filterPermissions, isEmptySet, mergePermissions, type PermissionSet } from '../core/permissions.js';
import { invalidField, readFields, readId, readOneOf } from '../core/parse.js';
import { isVisible, resolveState, type Registry } from '../runtime/state.js';
import type { ActorKind, AssignmentRecord, AuditEntry, RoleRecord, ScopeTx, UserRecord } from '../storage.js';

/** Who makes a change. For work that runs later, pass the `actor` of `rbac.asJob(...)`. */
export interface ActorContext {
  readonly actorId: string;
  /** The person that a job acts for. The guards apply to this person (DEC-11). */
  readonly onBehalfOf?: string;
  readonly kind?: 'user' | 'job';
  /** Links the audit entry to your request log (LOG-4). */
  readonly requestId?: string;
}

/** A user ID, or a context with more detail. `null` and `undefined` mean that nobody is signed in. */
export type Actor = string | ActorContext | null | undefined;

export interface ParsedActor {
  /** The person whose access counts. */
  readonly subjectId: string;
  readonly actorId: string;
  readonly onBehalfOf: string | null;
  readonly kind: ActorKind;
  readonly requestId: string | null;
}

export function parseActor(actor: Actor): ParsedActor {
  if (actor === null || actor === undefined || actor === '') throw new Rejection('UNAUTHENTICATED');
  if (typeof actor === 'string') {
    const id = readId(actor, 'actorId');
    return { subjectId: id, actorId: id, onBehalfOf: null, kind: 'user', requestId: null };
  }
  const input = readFields(actor, ['actorId', 'onBehalfOf', 'kind', 'requestId']);
  const actorId = readId(input.actorId, 'actorId');
  const onBehalfOf = input.onBehalfOf === undefined ? null : readId(input.onBehalfOf, 'onBehalfOf');
  const kind = input.kind === undefined ? 'user' : readOneOf(input.kind, 'kind', ['user', 'job'] as const);
  if (onBehalfOf !== null && kind !== 'job') throw invalidField('onBehalfOf');
  const requestId = input.requestId === undefined ? null : readId(input.requestId, 'requestId');
  return { subjectId: onBehalfOf ?? actorId, actorId, onBehalfOf, kind, requestId };
}

export function machineActor(actorId: string): ParsedActor {
  return { subjectId: actorId, actorId, onBehalfOf: null, kind: 'setup', requestId: null };
}

export interface AuditDetails {
  readonly operation: string;
  readonly target: AuditEntry['target'];
  readonly before?: unknown;
  readonly after?: unknown;
  readonly reason?: string | null;
}

export function newAuditEntry(tx: ScopeTx, actor: ParsedActor, at: string, details: AuditDetails): AuditEntry {
  return {
    id: crypto.randomUUID(),
    at,
    actorId: actor.actorId,
    actorKind: actor.kind,
    onBehalfOf: actor.onBehalfOf,
    tenantId: tx.scope.kind === 'tenant' ? tx.scope.tenantId : null,
    operation: details.operation,
    target: details.target,
    before: details.before ?? null,
    after: details.after ?? null,
    reason: details.reason ?? null,
    result: 'success',
    requestId: actor.requestId,
  };
}

function rank(held: HeldUntil): number {
  if (held === 'not-held') return -Infinity;
  return held === 'forever' ? Infinity : held;
}

/** One guarded change in one scope: the actor, the moment, and every rule of 03-administration.md. */
export class Change {
  readonly tx: ScopeTx;
  readonly registry: Registry;
  readonly settings: Settings;
  readonly now: Date;
  readonly at: string;
  readonly actor: ParsedActor;
  readonly actorState: AccessState;
  readonly #isVisible: (featureKey: string) => boolean;

  private constructor(
    tx: ScopeTx,
    registry: Registry,
    settings: Settings,
    now: Date,
    actor: ParsedActor,
    actorState: AccessState,
    isFeatureVisible: (featureKey: string) => boolean,
  ) {
    this.tx = tx;
    this.registry = registry;
    this.settings = settings;
    this.now = now;
    this.at = now.toISOString();
    this.actor = actor;
    this.actorState = actorState;
    this.#isVisible = isFeatureVisible;
  }

  /** `withSupport` counts a support session. Use it for reading only (MT-21). */
  static async open(
    tx: ScopeTx,
    registry: Registry,
    settings: Settings,
    now: Date,
    actor: ParsedActor,
    withSupport = false,
  ): Promise<Change> {
    const snapshot = await tx.loadDecisionSnapshot(actor.subjectId);
    const isTenant = tx.scope.kind === 'tenant';
    const state = resolveState(snapshot, registry, now, { isTenant, withSupport });
    return new Change(tx, registry, settings, now, actor, state, (key) => isVisible(snapshot, registry, isTenant, key));
  }

  get isSystemAdmin(): boolean {
    return evaluateAccess(this.actorState, this.now).isSystemAdmin;
  }

  requireSignedIn(): void {
    if (this.actorState.userStatus === 'suspended') throw new Rejection('ACCOUNT_SUSPENDED');
    if (this.actorState.userStatus !== 'active') throw new Rejection('MISSING_PERMISSIONS');
  }

  requirePermissions(required: PermissionSet): void {
    const decision = checkDecision(this.actorState, required, this.now);
    if (!decision.allowed) throw this.#reject(decision.code, decision.missing);
  }

  requireSystemAdmin(): void {
    this.requireSignedIn();
    if (!this.isSystemAdmin) throw new Rejection('SYSTEM_ROLE_RESTRICTED');
  }

  audit(details: AuditDetails): Promise<void> {
    return this.tx.appendAudit(newAuditEntry(this.tx, this.actor, this.at, details));
  }

  /** Stored access of another person, without support sessions. */
  async stateOf(userId: string): Promise<AccessState> {
    const snapshot = await this.tx.loadDecisionSnapshot(userId);
    return resolveState(snapshot, this.registry, this.now, {
      isTenant: this.tx.scope.kind === 'tenant',
      withSupport: false,
    });
  }

  async mustGetUser(userId: string): Promise<UserRecord> {
    const user = await this.tx.getUser(userId);
    if (user === null) throw new Rejection('NOT_FOUND');
    return user;
  }

  async mustGetRole(roleId: string): Promise<RoleRecord> {
    const role = await this.tx.getRole(roleId);
    if (role === null) throw new Rejection('NOT_FOUND');
    return role;
  }

  isLive(record: StoredPeriod): boolean {
    return hasNotEnded(record, this.now.getTime());
  }

  /** ADM-10. */
  ensureNotSelf(userId: string): void {
    if (userId === this.actor.subjectId || userId === this.actor.actorId) throw new Rejection('SELF_MODIFICATION');
  }

  /** ADM-1 to ADM-3 and ADM-5. Pass `newlyAdded` when a part of the permissions is already saved. */
  ensureCanGive(permissions: PermissionSet, endsAt: string | null, newlyAdded: PermissionSet = permissions): void {
    this.#delegate({ permissions, newlyAdded, endsAt, systemRole: false });
  }

  /** ADM-4 and ADM-12. `userId` is `null` when the receiver is not known yet. */
  async ensureCanGiveRole(role: RoleRecord, endsAt: string | null, userId: string | null): Promise<void> {
    if (!role.isSystem) {
      this.ensureCanGive(role.permissions, endsAt, {});
      return;
    }
    this.#delegate({ permissions: {}, newlyAdded: {}, endsAt, systemRole: true });
    if (this.settings.ownerPolicy !== 'sole') return;
    const { ownerId } = await this.tx.getScope();
    if (userId === null || ownerId !== userId) throw new Rejection('OWNER_PROTECTED');
  }

  #delegate(request: {
    permissions: PermissionSet;
    newlyAdded: PermissionSet;
    endsAt: string | null;
    systemRole: boolean;
  }): void {
    const result = checkDelegation({ ...request, actor: this.actorState, now: this.now });
    if (result.ok) return;
    throw this.#reject(result.code, result.permissions);
  }

  /** Names only features that the scope may know about, and nothing to a person outside it (API-8, MT-6). */
  #reject(code: RbacErrorCode, permissions: PermissionSet = {}): Rejection {
    const isInside = this.actorState.userStatus !== null;
    const missing = filterPermissions(permissions, (key) => isInside && this.#isVisible(key));
    return new Rejection(code, isEmptySet(missing) ? undefined : { missing });
  }

  /** ADM-6 and ADM-7. */
  ensureCanRemoveFrom(target: AccessState, lost: PermissionSet): void {
    const isTargetAdmin = target.assignments.some(
      (assignment) =>
        this.isLive(assignment) && target.roles.some((role) => role.id === assignment.roleId && role.isSystem),
    );
    if (isTargetAdmin && !this.isSystemAdmin) throw new Rejection('SYSTEM_ROLE_RESTRICTED');
    this.ensureHolds(lost);
  }

  /** ADM-7: with `strict`, people remove only what they hold. */
  ensureHolds(lost: PermissionSet): void {
    if (this.settings.removalPolicy === 'open') return;
    const missing = filterPermissions(
      lost,
      (feature, action) => heldUntil(this.actorState, { feature, action }, this.now) === 'not-held',
    );
    if (!isEmptySet(missing)) throw this.#reject('MISSING_PERMISSIONS', missing);
  }

  /**
   * The part of `permissions` that a person holds for a shorter time after the change. Closed features count as open,
   * so that nobody removes access that somebody prepared for later.
   */
  lostPermissions(
    before: AccessState,
    after: AccessState,
    permissions: PermissionSet,
    period: StoredPeriod,
  ): PermissionSet {
    const open = (state: AccessState): AccessState => ({
      ...state,
      userStatus: 'active',
      features: state.features.map((feature) => ({ ...feature, gate: 'on' })),
    });
    const start = periodBounds(period)?.start ?? -Infinity;
    const from = new Date(Math.max(this.now.getTime(), start));
    const [old, next] = [open(before), open(after)];
    return filterPermissions(
      permissions,
      (feature, action) =>
        rank(heldUntil(next, { feature, action }, from)) < rank(heldUntil(old, { feature, action }, from)),
    );
  }

  /** All stored permissions of the live sources of a person, for suspending (ADM-7). */
  liveAccess(state: AccessState): PermissionSet {
    const roles = state.assignments
      .filter((assignment) => this.isLive(assignment))
      .flatMap((assignment) => state.roles.filter((role) => role.id === assignment.roleId && !role.isSystem));
    const grants = state.grants.filter((grant) => this.isLive(grant));
    const all = mergePermissions(
      ...roles.map((role) => role.permissions),
      ...grants.map((grant) => ({ [grant.featureKey]: [grant.action] })),
    );
    return filterPermissions(all, (feature) => Object.hasOwn(this.registry.catalog.features, feature));
  }

  /** ADM-12: call before the owner would lose the system role or the account. */
  async ensureNotOwner(userId: string): Promise<void> {
    if (this.settings.ownerPolicy === 'none') return;
    const { ownerId } = await this.tx.getScope();
    if (ownerId === userId) throw new Rejection('OWNER_PROTECTED');
  }

  /** ADM-11: call before this person stops being a permanent System Admin. */
  async ensureAnotherAdmin(userId: string): Promise<void> {
    const admins = await this.permanentAdmins();
    if (!admins.includes(userId)) return;
    for (const other of admins) {
      if (other !== userId && (await this.stateOf(other)).userStatus === 'active') return;
    }
    throw new Rejection('LAST_ADMIN');
  }

  /** People with the system role now and without an end. Their accounts may be suspended. */
  async permanentAdmins(): Promise<readonly string[]> {
    const systemRole = (await this.tx.listRoles()).find((role) => role.isSystem);
    if (systemRole === undefined) throw new Error('propylon: the scope has no system role. Run the setup first');
    const assignments = await this.tx.listAssignments({ roleId: systemRole.id });
    return assignments
      .filter((assignment) => assignment.endsAt === null && isActiveAt(assignment, this.now.getTime()))
      .map((assignment) => assignment.userId);
  }

  /** Ends old records of the pair first, so that a stop in between leaves less access (STO-1, STO-4). */
  async giveRole(
    userId: string,
    role: RoleRecord,
    period: StoredPeriod,
    options: { readonly givenBy: string; readonly operation: string; readonly reason?: string | null },
  ): Promise<AssignmentRecord> {
    const replaced = await this.tx.listAssignments({ userId, roleId: role.id });
    for (const old of replaced) await this.tx.revokeAssignment(old.id, this.at, options.givenBy);
    const assignment: AssignmentRecord = {
      id: crypto.randomUUID(),
      userId,
      roleId: role.id,
      startsAt: period.startsAt,
      endsAt: period.endsAt,
      givenBy: options.givenBy,
      revokedAt: null,
      revokedBy: null,
    };
    await this.tx.insertAssignment(assignment);
    await this.audit({
      operation: options.operation,
      target: { type: 'user', id: userId },
      after: {
        assignmentId: assignment.id,
        roleId: role.id,
        startsAt: period.startsAt,
        endsAt: period.endsAt,
        replaces: replaced.map((old) => old.id),
      },
      reason: options.reason ?? null,
    });
    return assignment;
  }

  async revokeRoleOf(userId: string, roleId: string, reason: string | null = null): Promise<void> {
    for (const assignment of await this.tx.listAssignments({ userId, roleId })) {
      await this.tx.revokeAssignment(assignment.id, this.at, this.actor.subjectId);
      await this.audit({
        operation: 'revoke_role',
        target: { type: 'user', id: userId },
        before: {
          assignmentId: assignment.id,
          roleId,
          startsAt: assignment.startsAt,
          endsAt: assignment.endsAt,
        },
        reason,
      });
    }
  }
}
