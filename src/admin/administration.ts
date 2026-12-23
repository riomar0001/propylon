import { GATE_STATES, isNarrower, type CatalogFeature } from '../core/catalog.js';
import { Change, parseActor, type Actor } from './change.js';
import {
  evaluateTenantGate,
  heldUntil,
  isActiveAt,
  type AccessState,
  type GateState,
  type StoredPeriod,
} from '../core/index.js';
import type { Engine } from '../runtime/engine.js';
import { fail, Rejection, succeed, type MutationResult } from '../errors.js';
import { periodBounds } from '../core/instants.js';
import { administrationRequirement, type AdministrationOperation } from '../core/operations.js';
import {
  invalidField,
  parsePermissionSet,
  readBoolean,
  readFields,
  readId,
  readName,
  readNote,
  readOneOf,
  readOptionalReason,
  readPeriod,
  readReason,
  readSignInName,
  readVersion,
  unwrap,
  type Period,
  type PeriodInput,
} from '../core/parse.js';
import {
  isEmptySet,
  listPermissions,
  mergePermissions,
  sortPermissions,
  subtractPermissions,
  type PermissionSet,
} from '../core/permissions.js';
import { isVisible, splitPermissions, tenantFeature, type Registry } from '../runtime/state.js';
import type {
  AccountStatus,
  AssignmentRecord,
  DecisionSnapshot,
  GrantRecord,
  RoleRecord,
  Scope,
  StoredAuditEntry,
  UserRecord,
} from '../storage.js';

export interface MyAccess<F extends string = string, A extends string = string> {
  readonly userId: string;
  readonly isSystemAdmin: boolean;
  /** Open features and supported actions only (API-1). */
  readonly permissions: PermissionSet<F, A>;
  readonly roles: readonly { readonly id: string; readonly name: string; readonly endsAt: string | null }[];
}

export interface FeatureView {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly isCore: boolean;
  readonly status: GateState;
  /** `false` when the tenant is not entitled to the feature now. Always `true` in a single-tenant app. */
  readonly available: boolean;
  /** Features that must be open first. */
  readonly requires: readonly string[];
  /** The features of `requires` that are not `on` now. This feature is never more open than they are. */
  readonly blockedBy: readonly string[];
  readonly supportedActions: readonly string[];
  readonly version: number;
}

export interface RoleView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly isSystem: boolean;
  readonly isDefault: boolean;
  /** Empty for the system role, whose access is computed (MOD-11). */
  readonly permissions: PermissionSet;
  /** Saved permissions that the app does not check. They give nothing (API-2). */
  readonly unusedPermissions: PermissionSet;
  readonly version: number;
}

export interface AssignmentView {
  readonly id: string;
  readonly userId: string;
  readonly roleId: string;
  readonly startsAt: string | null;
  readonly endsAt: string | null;
}

export interface GrantView {
  readonly id: string;
  readonly userId: string;
  readonly feature: string;
  readonly action: string;
  readonly startsAt: string | null;
  readonly endsAt: string | null;
  readonly reason: string;
}

export interface UserView {
  readonly id: string;
  readonly signInName: string;
  readonly status: AccountStatus;
  readonly version: number;
}

/** Live access that a person gave to others. It stays when the person loses access, so show it for review. */
export interface GivenAccess {
  readonly assignments: readonly AssignmentView[];
  readonly grants: readonly GrantView[];
}

export interface AuditPage {
  /** Newest first. */
  readonly entries: readonly StoredAuditEntry[];
  /** Pass it as `beforeSequence` for the next page. `null` on the last page. */
  readonly nextBeforeSequence: number | null;
}

/**
 * Every method checks the actor's permission and all guards inside the change that it writes. Inputs are parsed here, so
 * a request body can be passed on as it is.
 */
export interface AdminApi<F extends string = string, A extends string = string> {
  myAccess(actor: Actor): Promise<MutationResult<MyAccess<F, A>>>;
  /** Call at sign-in. Gives the default role when it is still pending, and never a second time (ST-5). */
  ensureDefaultRole(actor: Actor): Promise<MutationResult<{ readonly assigned: boolean }>>;
  listFeatures(actor: Actor): Promise<MutationResult<readonly FeatureView[]>>;
  setFeatureStatus(
    actor: Actor,
    input: {
      readonly key: F;
      readonly status: GateState;
      readonly expectedVersion: number;
      readonly reason?: string;
    },
  ): Promise<MutationResult<FeatureView>>;
  listRoles(actor: Actor): Promise<MutationResult<readonly RoleView[]>>;
  getRole(actor: Actor, input: { readonly roleId: string }): Promise<MutationResult<RoleView>>;
  createRole(
    actor: Actor,
    input: {
      readonly name: string;
      readonly description?: string;
      readonly permissions: PermissionSet<F, A>;
      readonly isDefault?: boolean;
      readonly reason?: string;
    },
  ): Promise<MutationResult<RoleView>>;
  /** Fields that are left out do not change, except that `permissions` is required (API-3). */
  updateRole(
    actor: Actor,
    input: {
      readonly roleId: string;
      readonly expectedVersion: number;
      readonly permissions: PermissionSet<F, A>;
      readonly name?: string;
      readonly description?: string;
      readonly isDefault?: boolean;
      /** Also removes the saved `unusedPermissions`. Without it they stay (UI-6). */
      readonly removeUnused?: boolean;
      readonly reason?: string;
    },
  ): Promise<MutationResult<RoleView>>;
  deleteRole(
    actor: Actor,
    input: { readonly roleId: string; readonly reason?: string },
  ): Promise<MutationResult<{ readonly roleId: string }>>;
  /** `ALREADY_EXISTS` when the user holds the role for another period: use `changeAssignmentPeriod`. */
  assignRole(
    actor: Actor,
    input: {
      readonly userId: string;
      readonly roleId: string;
      readonly period?: PeriodInput;
      readonly reason?: string;
    },
  ): Promise<MutationResult<AssignmentView>>;
  changeAssignmentPeriod(
    actor: Actor,
    input: {
      readonly userId: string;
      readonly roleId: string;
      readonly period: PeriodInput;
      readonly reason?: string;
    },
  ): Promise<MutationResult<AssignmentView>>;
  revokeRole(
    actor: Actor,
    input: { readonly userId: string; readonly roleId: string; readonly reason?: string },
  ): Promise<MutationResult<{ readonly givenAccess: GivenAccess }>>;
  grantPermission(
    actor: Actor,
    input: {
      readonly userId: string;
      readonly feature: F;
      readonly action: A;
      readonly period?: PeriodInput;
      readonly reason: string;
    },
  ): Promise<MutationResult<GrantView>>;
  revokeGrant(
    actor: Actor,
    input: { readonly grantId: string; readonly reason?: string },
  ): Promise<MutationResult<{ readonly grantId: string }>>;
  /** Without `roleId` the user gets the default role, if there is one. */
  createUser(
    actor: Actor,
    input: {
      readonly userId: string;
      readonly signInName: string;
      readonly roleId?: string;
      readonly period?: PeriodInput;
      readonly reason?: string;
    },
  ): Promise<MutationResult<UserView>>;
  /** End the sessions of the user afterwards (STO-11). */
  suspendUser(
    actor: Actor,
    input: { readonly userId: string; readonly reason?: string },
  ): Promise<MutationResult<{ readonly user: UserView; readonly givenAccess: GivenAccess }>>;
  reactivateUser(
    actor: Actor,
    input: { readonly userId: string; readonly reason?: string },
  ): Promise<MutationResult<UserView>>;
  /** Only the current owner can start a transfer, and only the named person can accept it (ADM-12). */
  startOwnerTransfer(
    actor: Actor,
    input: { readonly userId: string },
  ): Promise<MutationResult<{ readonly pendingOwnerId: string }>>;
  acceptOwnerTransfer(actor: Actor): Promise<MutationResult<{ readonly ownerId: string }>>;
  readAuditLog(
    actor: Actor,
    filter?: {
      readonly actorId?: string;
      readonly operation?: string;
      readonly targetId?: string;
      readonly beforeSequence?: number;
      /** From 1 to 200. Defaults to 50. */
      readonly limit?: number;
    },
  ): Promise<MutationResult<AuditPage>>;
}

/** The same methods with the scope as first argument. */
export type ScopedAdministration = {
  readonly [K in keyof AdminApi]: AdminApi[K] extends (...args: infer P) => infer R
    ? (scope: Scope, ...args: P) => R
    : never;
};

/** Fixes the first argument of every method: the scope, or the tenant ID. */
export function bindFirstArgument(methods: object, first: unknown): AdminApi {
  return Object.fromEntries(
    Object.entries(methods as Record<string, (...args: unknown[]) => unknown>).map(([name, method]) => [
      name,
      (...args: unknown[]) => method(first, ...args),
    ]),
  ) as unknown as AdminApi;
}

export function requirementFor(scope: Scope, registry: Registry, operation: AdministrationOperation): PermissionSet {
  const required = administrationRequirement(operation, registry.catalog.baseAction);
  if (scope.kind !== 'platform') return required;
  // On the platform, `users` are the accounts of all tenants, and the people of the scope are `platform-staff`.
  return Object.fromEntries(
    Object.entries(required).map(([feature, actions]) => [feature === 'users' ? 'platform-staff' : feature, actions]),
  );
}

export function toUserView({ id, signInName, status, version }: UserRecord): UserView {
  return { id, signInName, status, version };
}

export function toAssignmentView({ id, userId, roleId, startsAt, endsAt }: AssignmentRecord): AssignmentView {
  return { id, userId, roleId, startsAt, endsAt };
}

function toGrantView({ id, userId, featureKey, action, startsAt, endsAt, reason }: GrantRecord): GrantView {
  return { id, userId, feature: featureKey, action, startsAt, endsAt, reason };
}

function toRoleView(role: RoleRecord, registry: Registry): RoleView {
  const { used, unused } = splitPermissions(registry, role.permissions);
  const { id, name, description, isSystem, isDefault, version } = role;
  const { actions } = registry.catalog;
  return {
    id,
    name,
    description,
    isSystem,
    isDefault,
    permissions: sortPermissions(used, actions),
    unusedPermissions: sortPermissions(unused, actions),
    version,
  };
}

function toGateState(status: string): GateState {
  return GATE_STATES.find((state) => state === status) ?? 'off';
}

function featureView(
  scope: Scope,
  registry: Registry,
  snapshot: DecisionSnapshot,
  feature: CatalogFeature,
  { actorState, now }: Change,
): FeatureView {
  const { key, name, description, isCore } = feature;
  const stored = snapshot.features.find((candidate) => candidate.key === key);
  const requires = feature.requires.filter((other) => isVisible(snapshot, registry, scope.kind === 'tenant', other));
  const common = {
    key,
    name,
    description,
    isCore,
    requires,
    blockedBy: requires.filter((other) => isNarrower(gateOf(actorState, other), 'on')),
    supportedActions: registry.operations.supportedActions[key] ?? [],
    version: stored?.version ?? 0,
  };
  if (scope.kind !== 'tenant') return { ...common, status: toGateState(stored?.status ?? 'off'), available: true };
  const input = tenantFeature(snapshot, registry, key);
  const status = isCore ? 'on' : toGateState(input.tenantStatus ?? input.defaultTenantStatus);
  const available =
    snapshot.tenant !== null &&
    // The tenant cannot open a feature that needs one it may not know about.
    requires.length === feature.requires.length &&
    evaluateTenantGate({ ...input, tenantStatus: 'on' }, snapshot.tenant, now) === 'on';
  return { ...common, status, available };
}

function gateOf(state: AccessState, key: string): string {
  return state.features.find((feature) => feature.key === key)?.gate ?? 'off';
}

async function givenAccess(change: Change, userId: string): Promise<GivenAccess> {
  const assignments = await change.tx.listAssignments({ givenBy: userId });
  const grants = await change.tx.listGrants({ givenBy: userId });
  return {
    assignments: assignments.filter((assignment) => change.isLive(assignment)).map(toAssignmentView),
    grants: grants.filter((grant) => change.isLive(grant)).map(toGrantView),
  };
}

function withoutAssignments(state: AccessState, roleId: string): AccessState {
  return { ...state, assignments: state.assignments.filter((assignment) => assignment.roleId !== roleId) };
}

function isSamePeriod(a: { startsAt: string | null; endsAt: string | null }, b: Period): boolean {
  return a.startsAt === b.startsAt && a.endsAt === b.endsAt;
}

async function clearDefaultRole(change: Change): Promise<void> {
  const current = (await change.tx.listRoles()).find((role) => role.isDefault);
  if (current === undefined) return;
  await change.tx.updateRole(current.id, { isDefault: false });
  await change.audit({
    operation: 'clear_default_role',
    target: { type: 'role', id: current.id },
    before: { isDefault: true },
    after: { isDefault: false },
  });
}

async function ensureNameIsFree(change: Change, name: string, ownId: string | null): Promise<void> {
  const roles = await change.tx.listRoles();
  if (roles.some((role) => role.id !== ownId && role.name.toLowerCase() === name.toLowerCase())) {
    throw new Rejection('ALREADY_EXISTS', { field: 'name' });
  }
}

/** Creates a user and gives a role in the same change. A new user without another role gets the default role (ST-4). */
export async function addUser(
  change: Change,
  input: { readonly userId: string; readonly signInName: string },
  given: { readonly role: RoleRecord; readonly period: StoredPeriod; readonly givenBy: string } | null,
  audit: { readonly operation: string; readonly reason: string | null },
): Promise<UserRecord> {
  const { tx } = change;
  const user: UserRecord = {
    id: input.userId,
    signInName: input.signInName,
    status: 'active',
    version: 1,
    defaultRolePending: false,
  };
  await tx.insertUser(user);
  await change.audit({
    operation: audit.operation,
    target: { type: 'user', id: user.id },
    after: { status: user.status },
    reason: audit.reason,
  });
  if (given !== null) {
    await change.giveRole(user.id, given.role, given.period, { givenBy: given.givenBy, operation: 'assign_role' });
    return user;
  }
  const defaultRole = (await tx.listRoles()).find((role) => role.isDefault);
  if (defaultRole !== undefined) {
    await change.giveRole(
      user.id,
      defaultRole,
      { startsAt: null, endsAt: null },
      { givenBy: change.actor.subjectId, operation: 'assign_default_role' },
    );
  }
  return user;
}

export async function suspend(change: Change, userId: string): Promise<void> {
  const target = await change.stateOf(userId);
  change.ensureCanRemoveFrom(target, change.liveAccess(target));
  await change.ensureNotOwner(userId);
  await change.ensureAnotherAdmin(userId);
}

/** Counts the complete access of the target, also what starts later. */
export async function ensureCanReactivate(change: Change, userId: string): Promise<void> {
  const assignments = (await change.tx.listAssignments({ userId })).filter((assignment) => change.isLive(assignment));
  for (const assignment of assignments) {
    const role = await change.mustGetRole(assignment.roleId);
    await change.ensureCanGiveRole(role, assignment.endsAt, userId);
  }
  const grants = (await change.tx.listGrants({ userId })).filter((grant) => change.isLive(grant));
  for (const grant of grants) change.ensureCanGive({ [grant.featureKey]: [grant.action] }, grant.endsAt, {});
}

export function createAdministration(engine: Engine, registryOf: (scope: Scope) => Registry): ScopedAdministration {
  const { settings } = engine;
  const { storage } = settings;
  const parsePermissions = (scope: Scope, input: unknown) =>
    unwrap(parsePermissionSet(input, registryOf(scope).catalog));

  type Access = AdministrationOperation | 'signed-in';

  function open(change: Change, scope: Scope, access: Access): void {
    if (access === 'signed-in') change.requireSignedIn();
    else change.requirePermissions(requirementFor(scope, registryOf(scope), access));
  }

  function write<T>(
    scope: Scope,
    actor: Actor,
    operation: string,
    access: Access,
    work: (change: Change) => Promise<T>,
  ): Promise<MutationResult<T>> {
    return engine.change({ operation, scope }, async (now) => {
      const parsed = parseActor(actor);
      return storage.runAtomicScopeChange(scope, async (tx) => {
        const change = await Change.open(tx, registryOf(scope), settings, now, parsed);
        open(change, scope, access);
        return work(change);
      });
    });
  }

  /** Reads current data in one consistent state, without a cache (STO-10). Support staff may read (MT-20). */
  function read<T>(
    scope: Scope,
    actor: Actor,
    operation: AdministrationOperation,
    work: (change: Change) => Promise<T>,
  ): Promise<MutationResult<T>> {
    return engine.attempt({ operation, scope }, async () => {
      const parsed = parseActor(actor);
      const now = engine.now();
      const result = await storage.runAtomicScopeChange(scope, async (tx) => {
        const change = await Change.open(tx, registryOf(scope), settings, now, parsed, true);
        open(change, scope, operation);
        return work(change);
      });
      return result.ok ? succeed(result.data) : fail('CONFLICT');
    });
  }

  return {
    myAccess: (scope, actor) =>
      engine.attempt({ operation: 'myAccess', scope }, async () => {
        const { subjectId } = parseActor(actor);
        const { snapshot, state, access, now } = await engine.access(scope, registryOf(scope), subjectId);
        if (state.userStatus === 'suspended') return fail('ACCOUNT_SUSPENDED');
        if (state.userStatus !== 'active') return fail('MISSING_PERMISSIONS');
        const sources = [...snapshot.assignments, ...snapshot.supportSessions];
        return succeed({
          userId: subjectId,
          isSystemAdmin: access.isSystemAdmin,
          permissions: access.permissions,
          roles: sources
            .filter((source) => isActiveAt(source, now.getTime()))
            .flatMap((source) =>
              snapshot.roles
                .filter((role) => role.id === source.roleId)
                .map((role) => ({ id: role.id, name: role.name, endsAt: source.endsAt })),
            ),
        });
      }),

    ensureDefaultRole: (scope, actor) =>
      write(scope, actor, 'ensureDefaultRole', 'signed-in', async (change) => {
        const { tx } = change;
        const user = await change.mustGetUser(change.actor.subjectId);
        if (!user.defaultRolePending) return { assigned: false };
        const role = (await tx.listRoles()).find((candidate) => candidate.isDefault);
        const assigned =
          role !== undefined && (await tx.listAssignments({ userId: user.id, roleId: role.id })).length === 0;
        if (assigned) {
          await change.giveRole(
            user.id,
            role,
            { startsAt: null, endsAt: null },
            { givenBy: 'default-role', operation: 'assign_default_role' },
          );
        }
        await tx.updateUser(user.id, { defaultRolePending: false });
        return { assigned };
      }),

    listFeatures: (scope, actor) =>
      read(scope, actor, 'listFeatures', async (change) => {
        const registry = registryOf(scope);
        const snapshot = await change.tx.loadDecisionSnapshot(change.actor.subjectId);
        return Object.values(registry.catalog.features)
          .filter((feature) => isVisible(snapshot, registry, scope.kind === 'tenant', feature.key))
          .map((feature) => featureView(scope, registry, snapshot, feature, change));
      }),

    setFeatureStatus: (scope, actor, rawInput) =>
      write(scope, actor, 'setFeatureStatus', 'setFeatureStatus', async (change) => {
        const input = readFields(rawInput, ['key', 'status', 'expectedVersion', 'reason']);
        const key = readId(input.key, 'key');
        const status = readOneOf(input.status, 'status', GATE_STATES);
        const expectedVersion = readVersion(input.expectedVersion);
        const reason = readOptionalReason(input.reason);

        const registry = registryOf(scope);
        const snapshot = await change.tx.loadDecisionSnapshot(change.actor.subjectId);
        const feature = registry.catalog.features[key];
        if (feature === undefined || !isVisible(snapshot, registry, scope.kind === 'tenant', key)) {
          throw new Rejection('NOT_FOUND');
        }
        const before = featureView(scope, registry, snapshot, feature, change);
        if (feature.isCore && status !== 'on') throw new Rejection('CORE_FEATURE_LOCKED');
        if (before.version !== expectedVersion) {
          throw new Rejection('VERSION_CONFLICT', { currentVersion: before.version, currentStatus: before.status });
        }
        if (before.status === status) return before;

        if (isNarrower(before.status, status)) {
          const opened = openedWith(
            key,
            registry,
            (other) => featureView(scope, registry, snapshot, other, change).status,
          );
          if (!change.isSystemAdmin && opened.some((other) => gainsFrom(change, other, status))) {
            throw new Rejection('SYSTEM_ROLE_RESTRICTED');
          }
          const isMissing = (other: string): boolean => isNarrower(gateOf(change.actorState, other), status);
          if (feature.requires.some(isMissing)) {
            throw new Rejection('PREREQUISITE_REQUIRED', { requires: before.requires.filter(isMissing) });
          }
        }
        await change.tx.setFeatureStatus(key, status);
        await change.audit({
          operation: 'set_feature_status',
          target: { type: 'feature', id: key },
          before: { status: before.status },
          after: { status },
          reason,
        });
        return { ...before, status, version: before.version + 1 };
      }),

    listRoles: (scope, actor) =>
      read(scope, actor, 'listRoles', async ({ tx }) =>
        (await tx.listRoles())
          .map((role) => toRoleView(role, registryOf(scope)))
          .sort((a, b) => Number(b.isSystem) - Number(a.isSystem) || a.name.localeCompare(b.name)),
      ),

    getRole: (scope, actor, rawInput) =>
      read(scope, actor, 'getRole', async (change) => {
        const { roleId } = readFields(rawInput, ['roleId']);
        return toRoleView(await change.mustGetRole(readId(roleId, 'roleId')), registryOf(scope));
      }),

    createRole: (scope, actor, rawInput) =>
      write(scope, actor, 'createRole', 'createRole', async (change) => {
        const input = readFields(rawInput, ['name', 'description', 'permissions', 'isDefault', 'reason']);
        const role: RoleRecord = {
          id: crypto.randomUUID(),
          name: readName(input.name, 'name'),
          description: input.description === undefined ? '' : readNote(input.description, 'description'),
          isSystem: false,
          isDefault: input.isDefault === undefined ? false : readBoolean(input.isDefault, 'isDefault'),
          permissions: parsePermissions(scope, input.permissions),
          version: 1,
        };
        const reason = readOptionalReason(input.reason);

        change.ensureCanGive(role.permissions, null);
        await ensureNameIsFree(change, role.name, null);
        if (role.isDefault) await clearDefaultRole(change);
        await change.tx.insertRole(role);
        await change.audit({
          operation: 'create_role',
          target: { type: 'role', id: role.id },
          after: {
            name: role.name,
            description: role.description,
            permissions: role.permissions,
            isDefault: role.isDefault,
          },
          reason,
        });
        return toRoleView(role, registryOf(scope));
      }),

    updateRole: (scope, actor, rawInput) =>
      write(scope, actor, 'updateRole', 'updateRole', async (change) => {
        const input = readFields(rawInput, [
          'roleId',
          'expectedVersion',
          'permissions',
          'name',
          'description',
          'isDefault',
          'removeUnused',
          'reason',
        ]);
        const roleId = readId(input.roleId, 'roleId');
        const expectedVersion = readVersion(input.expectedVersion);
        const permissions = parsePermissions(scope, input.permissions);
        const removeUnused = input.removeUnused === undefined ? false : readBoolean(input.removeUnused, 'removeUnused');
        const patch = {
          ...(input.name === undefined ? {} : { name: readName(input.name, 'name') }),
          ...(input.description === undefined ? {} : { description: readNote(input.description, 'description') }),
          ...(input.isDefault === undefined ? {} : { isDefault: readBoolean(input.isDefault, 'isDefault') }),
        };
        const reason = readOptionalReason(input.reason);

        const role = await change.mustGetRole(roleId);
        if (role.isSystem) throw new Rejection('SYSTEM_ROLE_READ_ONLY');
        await ensureNotHeld(change, roleId);
        const registry = registryOf(scope);
        if (role.version !== expectedVersion) {
          throw new Rejection('VERSION_CONFLICT', { current: toRoleView(role, registry) });
        }

        const { unused } = splitPermissions(registry, role.permissions);
        const next = removeUnused ? permissions : mergePermissions(permissions, unused);
        ensurePaired(registry, next);
        const added = subtractPermissions(next, role.permissions);
        const removed = subtractPermissions(role.permissions, next);
        change.ensureCanGive(added, null);
        change.ensureHolds(removed);
        const becomesDefault = patch.isDefault === true && !role.isDefault;
        if (becomesDefault) change.ensureCanGive(next, null, {});
        if (patch.name !== undefined) await ensureNameIsFree(change, patch.name, roleId);

        const isSamePermissions = isEmptySet(added) && isEmptySet(removed);
        const changes = {
          ...Object.fromEntries(
            Object.entries(patch).filter(([field, value]) => role[field as keyof RoleRecord] !== value),
          ),
          ...(isSamePermissions ? {} : { permissions: sortPermissions(next, registry.catalog.actions) }),
        };
        const fields = Object.keys(changes) as (keyof RoleRecord)[];
        if (fields.length === 0) return toRoleView(role, registry);

        if (becomesDefault) await clearDefaultRole(change);
        await change.tx.updateRole(roleId, changes);
        await change.audit({
          operation: 'update_role',
          target: { type: 'role', id: roleId },
          before: Object.fromEntries(fields.map((field) => [field, role[field]])),
          after: changes,
          reason,
        });
        return toRoleView(await change.mustGetRole(roleId), registry);
      }),

    deleteRole: (scope, actor, rawInput) =>
      write(scope, actor, 'deleteRole', 'deleteRole', async (change) => {
        const input = readFields(rawInput, ['roleId', 'reason']);
        const roleId = readId(input.roleId, 'roleId');
        const reason = readOptionalReason(input.reason);

        const role = await change.mustGetRole(roleId);
        if (role.isSystem) throw new Rejection('SYSTEM_ROLE_READ_ONLY');
        await ensureNotHeld(change, roleId);
        if (role.isDefault) throw new Rejection('DEFAULT_ROLE');
        const assignments = await change.tx.listAssignments({ roleId });
        const sessions = await change.tx.listSupportSessions({ roleId });
        const isInUse =
          assignments.some((assignment) => change.isLive(assignment)) ||
          sessions.some((session) => session.status !== 'ended' && change.isLive(session));
        if (isInUse) throw new Rejection('ROLE_IN_USE');
        change.ensureHolds(role.permissions);

        await change.tx.deleteRole(roleId, change.at);
        await change.audit({
          operation: 'delete_role',
          target: { type: 'role', id: roleId },
          before: { name: role.name, permissions: role.permissions },
          reason,
        });
        return { roleId };
      }),

    assignRole: (scope, actor, rawInput) =>
      write(scope, actor, 'assignRole', 'assignRole', async (change) => {
        const input = readFields(rawInput, ['userId', 'roleId', 'period', 'reason']);
        const userId = readId(input.userId, 'userId');
        const roleId = readId(input.roleId, 'roleId');
        const period = readPeriod(input.period, change.now);
        const reason = readOptionalReason(input.reason);

        change.ensureNotSelf(userId);
        await change.mustGetUser(userId);
        const role = await change.mustGetRole(roleId);
        const live = (await change.tx.listAssignments({ userId, roleId })).find((assignment) =>
          change.isLive(assignment),
        );
        if (live !== undefined) {
          if (isSamePeriod(live, period)) return toAssignmentView(live);
          throw new Rejection('ALREADY_EXISTS', { assignment: toAssignmentView(live) });
        }
        await change.ensureCanGiveRole(role, period.endsAt, userId);
        const { subjectId } = change.actor;
        return toAssignmentView(
          await change.giveRole(userId, role, period, { givenBy: subjectId, operation: 'assign_role', reason }),
        );
      }),

    changeAssignmentPeriod: (scope, actor, rawInput) =>
      write(scope, actor, 'changeAssignmentPeriod', 'changeAssignmentPeriod', async (change) => {
        const input = readFields(rawInput, ['userId', 'roleId', 'period', 'reason']);
        const userId = readId(input.userId, 'userId');
        const roleId = readId(input.roleId, 'roleId');
        if (input.period === undefined) throw invalidField('period');
        const period = readPeriod(input.period, change.now);
        const reason = readOptionalReason(input.reason);

        change.ensureNotSelf(userId);
        const assignment = (await change.tx.listAssignments({ userId, roleId })).find((record) =>
          change.isLive(record),
        );
        if (assignment === undefined) throw new Rejection('NOT_FOUND');
        if (isSamePeriod(assignment, period)) return toAssignmentView(assignment);
        const role = await change.mustGetRole(roleId);

        const { isLonger, isShorter } = comparePeriods(assignment, period, change.now);
        if (isLonger) await change.ensureCanGiveRole(role, period.endsAt, userId);
        if (isShorter) {
          const before = await change.stateOf(userId);
          const after = {
            ...before,
            assignments: before.assignments.map((record) =>
              record.roleId === roleId ? { ...record, ...period } : record,
            ),
          };
          change.ensureCanRemoveFrom(before, change.lostPermissions(before, after, role.permissions, assignment));
          if (role.isSystem) {
            await change.ensureNotOwner(userId);
            await change.ensureAnotherAdmin(userId);
          }
        }

        const { startsAt, endsAt } = period;
        await change.tx.updateAssignmentPeriod(assignment.id, { startsAt, endsAt });
        await change.audit({
          operation: 'change_assignment_period',
          target: { type: 'user', id: userId },
          before: { assignmentId: assignment.id, roleId, startsAt: assignment.startsAt, endsAt: assignment.endsAt },
          after: { assignmentId: assignment.id, roleId, startsAt, endsAt },
          reason,
        });
        return toAssignmentView({ ...assignment, startsAt, endsAt });
      }),

    revokeRole: (scope, actor, rawInput) =>
      write(scope, actor, 'revokeRole', 'revokeRole', async (change) => {
        const input = readFields(rawInput, ['userId', 'roleId', 'reason']);
        const userId = readId(input.userId, 'userId');
        const roleId = readId(input.roleId, 'roleId');
        const reason = readOptionalReason(input.reason);

        change.ensureNotSelf(userId);
        await change.mustGetUser(userId);
        const role = await change.mustGetRole(roleId);
        const assignments = await change.tx.listAssignments({ userId, roleId });
        const live = assignments.filter((assignment) => change.isLive(assignment));
        if (live.length > 0) {
          const before = await change.stateOf(userId);
          const after = withoutAssignments(before, roleId);
          const lost = live.map((assignment) => change.lostPermissions(before, after, role.permissions, assignment));
          change.ensureCanRemoveFrom(before, mergePermissions(...lost));
          if (role.isSystem) {
            await change.ensureNotOwner(userId);
            await change.ensureAnotherAdmin(userId);
          }
        }
        await change.revokeRoleOf(userId, roleId, reason);
        return { givenAccess: await givenAccess(change, userId) };
      }),

    grantPermission: (scope, actor, rawInput) =>
      write(scope, actor, 'grantPermission', 'grantPermission', async (change) => {
        const input = readFields(rawInput, ['userId', 'feature', 'action', 'period', 'reason']);
        const userId = readId(input.userId, 'userId');
        const featureKey = readId(input.feature, 'feature');
        const action = readId(input.action, 'action');
        const period = readPeriod(input.period, change.now);
        const reason = readReason(input.reason);

        change.ensureNotSelf(userId);
        await change.mustGetUser(userId);
        change.ensureCanGive({ [featureKey]: [action] }, period.endsAt);
        const { subjectId } = change.actor;
        const existing = (await change.tx.listGrants({ userId })).filter(
          (grant) => grant.featureKey === featureKey && grant.action === action,
        );
        const live = existing.find((grant) => change.isLive(grant));
        if (live !== undefined) {
          if (isSamePeriod(live, period)) return toGrantView(live);
          throw new Rejection('ALREADY_EXISTS', { grant: toGrantView(live) });
        }
        for (const ended of existing) await change.tx.revokeGrant(ended.id, change.at, subjectId);
        const grant: GrantRecord = {
          id: crypto.randomUUID(),
          userId,
          featureKey,
          action,
          startsAt: period.startsAt,
          endsAt: period.endsAt,
          reason,
          givenBy: subjectId,
          revokedAt: null,
          revokedBy: null,
        };
        await change.tx.insertGrant(grant);
        await change.audit({
          operation: 'grant_permission',
          target: { type: 'user', id: userId },
          after: {
            grantId: grant.id,
            feature: featureKey,
            action,
            startsAt: grant.startsAt,
            endsAt: grant.endsAt,
            replaces: existing.map((ended) => ended.id),
          },
          reason,
        });
        return toGrantView(grant);
      }),

    revokeGrant: (scope, actor, rawInput) =>
      write(scope, actor, 'revokeGrant', 'revokeGrant', async (change) => {
        const input = readFields(rawInput, ['grantId', 'reason']);
        const grantId = readId(input.grantId, 'grantId');
        const reason = readOptionalReason(input.reason);

        const grant = await change.tx.getGrant(grantId);
        if (grant === null) throw new Rejection('NOT_FOUND');
        change.ensureNotSelf(grant.userId);
        if (grant.revokedAt !== null) return { grantId };
        if (change.isLive(grant)) {
          const before = await change.stateOf(grant.userId);
          const isOther = (g: { featureKey: string; action: string }) =>
            g.featureKey !== grant.featureKey || g.action !== grant.action;
          const after = { ...before, grants: before.grants.filter(isOther) };
          const permission = { [grant.featureKey]: [grant.action] };
          change.ensureCanRemoveFrom(before, change.lostPermissions(before, after, permission, grant));
        }
        await change.tx.revokeGrant(grantId, change.at, change.actor.subjectId);
        await change.audit({
          operation: 'revoke_grant',
          target: { type: 'user', id: grant.userId },
          before: {
            grantId,
            feature: grant.featureKey,
            action: grant.action,
            startsAt: grant.startsAt,
            endsAt: grant.endsAt,
          },
          reason,
        });
        return { grantId };
      }),

    createUser: (scope, actor, rawInput) =>
      write(scope, actor, 'createUser', 'createUser', async (change) => {
        const input = readFields(rawInput, ['userId', 'signInName', 'roleId', 'period', 'reason']);
        const userId = readId(input.userId, 'userId');
        const signInName = readSignInName(input.signInName);
        const reason = readOptionalReason(input.reason);
        if (input.roleId === undefined && input.period !== undefined) throw invalidField('period');

        const given =
          input.roleId === undefined ? null : await prepareRole(change, scope, input.roleId, input.period, userId);
        await ensureIdentityIsFree(change, userId, signInName);
        const user = await addUser(change, { userId, signInName }, given, { operation: 'create_user', reason });
        return toUserView(user);
      }),

    suspendUser: (scope, actor, rawInput) =>
      write(scope, actor, 'suspendUser', 'suspendUser', async (change) => {
        const input = readFields(rawInput, ['userId', 'reason']);
        const userId = readId(input.userId, 'userId');
        const reason = readOptionalReason(input.reason);

        change.ensureNotSelf(userId);
        const user = await change.mustGetUser(userId);
        if (user.status === 'suspended') {
          return { user: toUserView(user), givenAccess: await givenAccess(change, userId) };
        }
        await suspend(change, userId);
        await setUserStatus(change, user, 'suspended', reason);
        return {
          user: toUserView(await change.mustGetUser(userId)),
          givenAccess: await givenAccess(change, userId),
        };
      }),

    reactivateUser: (scope, actor, rawInput) =>
      write(scope, actor, 'reactivateUser', 'reactivateUser', async (change) => {
        const input = readFields(rawInput, ['userId', 'reason']);
        const userId = readId(input.userId, 'userId');
        const reason = readOptionalReason(input.reason);

        change.ensureNotSelf(userId);
        const user = await change.mustGetUser(userId);
        if (user.status === 'active') return toUserView(user);
        await ensureCanReactivate(change, userId);
        await setUserStatus(change, user, 'active', reason);
        return toUserView(await change.mustGetUser(userId));
      }),

    startOwnerTransfer: (scope, actor, rawInput) =>
      write(scope, actor, 'startOwnerTransfer', 'signed-in', async (change) => {
        const input = readFields(rawInput, ['userId']);
        const userId = readId(input.userId, 'userId');
        const { ownerId, pendingOwnerId } = await change.tx.getScope();
        if (ownerId === null || ownerId !== change.actor.subjectId) throw new Rejection('OWNER_PROTECTED');
        change.ensureNotSelf(userId);
        const user = await change.mustGetUser(userId);
        if (user.status !== 'active') throw new Rejection('NOT_FOUND');
        if (pendingOwnerId === userId) return { pendingOwnerId: userId };
        await change.tx.setOwner({ ownerId, pendingOwnerId: userId });
        await change.audit({
          operation: 'start_owner_transfer',
          target: { type: 'user', id: userId },
          before: { ownerId, pendingOwnerId },
          after: { ownerId, pendingOwnerId: userId },
        });
        return { pendingOwnerId: userId };
      }),

    acceptOwnerTransfer: (scope, actor) =>
      write(scope, actor, 'acceptOwnerTransfer', 'signed-in', async (change) => {
        const { tx } = change;
        const newOwnerId = change.actor.subjectId;
        const { ownerId, pendingOwnerId } = await tx.getScope();
        if (ownerId === null || pendingOwnerId !== newOwnerId) throw new Rejection('NOT_FOUND');
        const giver = await Change.open(tx, registryOf(scope), settings, change.now, parseActor(ownerId));
        const systemRole = (await tx.listRoles()).find((role) => role.isSystem);
        if (systemRole === undefined) throw new Error('propylon: the scope has no system role');
        if (heldUntil(giver.actorState, 'system-role', change.now) !== 'forever') throw new Rejection('OUTLASTS_GIVER');

        const isPermanentAdmin = (await change.permanentAdmins()).includes(newOwnerId);
        if (settings.ownerPolicy === 'sole') await change.revokeRoleOf(ownerId, systemRole.id);
        await tx.setOwner({ ownerId: newOwnerId, pendingOwnerId: null });
        await change.audit({
          operation: 'accept_owner_transfer',
          target: { type: 'user', id: newOwnerId },
          before: { ownerId },
          after: { ownerId: newOwnerId },
        });
        if (!isPermanentAdmin) {
          await change.giveRole(
            newOwnerId,
            systemRole,
            { startsAt: null, endsAt: null },
            { givenBy: ownerId, operation: 'assign_role' },
          );
        }
        return { ownerId: newOwnerId };
      }),

    readAuditLog: (scope, actor, rawFilter = {}) =>
      engine.attempt({ operation: 'readAuditLog', scope }, async () => {
        const allowed = await read(scope, actor, 'readAuditLog', async () => null);
        if (!allowed.ok) return allowed;
        const input = readFields(rawFilter, ['actorId', 'operation', 'targetId', 'beforeSequence', 'limit']);
        const limit = input.limit === undefined ? 50 : input.limit;
        if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 200)
          throw invalidField('limit');
        const before = input.beforeSequence;
        if (before !== undefined && (typeof before !== 'number' || !Number.isSafeInteger(before) || before < 1)) {
          throw invalidField('beforeSequence');
        }
        const found = await storage.readAuditLog(scope, {
          ...(input.actorId === undefined ? {} : { actorId: readId(input.actorId, 'actorId') }),
          ...(input.operation === undefined ? {} : { operation: readId(input.operation, 'operation') }),
          ...(input.targetId === undefined ? {} : { targetId: readId(input.targetId, 'targetId') }),
          ...(before === undefined ? {} : { beforeSequence: before }),
          limit: limit + 1,
        });
        const entries = found.slice(0, limit);
        const last = entries.at(-1);
        return succeed({ entries, nextBeforeSequence: found.length > limit && last ? last.sequence : null });
      }),
  };

  /** API-6: an account with a role passes the guards of `assignRole`. */
  async function prepareRole(change: Change, scope: Scope, rawRoleId: unknown, rawPeriod: unknown, userId: string) {
    change.requirePermissions(requirementFor(scope, registryOf(scope), 'assignRole'));
    const role = await change.mustGetRole(readId(rawRoleId, 'roleId'));
    const period = readPeriod(rawPeriod, change.now);
    await change.ensureCanGiveRole(role, period.endsAt, userId);
    return { role, period, givenBy: change.actor.subjectId };
  }
}

async function setUserStatus(
  change: Change,
  user: UserRecord,
  status: AccountStatus,
  reason: string | null,
): Promise<void> {
  await change.tx.updateUser(user.id, { status });
  await change.audit({
    operation: status === 'suspended' ? 'suspend_user' : 'reactivate_user',
    target: { type: 'user', id: user.id },
    before: { status: user.status },
    after: { status },
    reason,
  });
}

/** In a tenant, the answer does not say that an account exists elsewhere (MT-7). */
export async function ensureIdentityIsFree(change: Change, userId: string, signInName: string): Promise<void> {
  if ((await change.tx.getUser(userId)) !== null) throw new Rejection('ALREADY_EXISTS', { field: 'userId' });
  const matches = await change.tx.findIdentities(userId, signInName);
  const isSamePerson = (match: { id: string; signInName: string }): boolean =>
    match.id === userId && match.signInName.toLowerCase() === signInName.toLowerCase();
  if (matches.every(isSamePerson)) return;
  if (change.tx.scope.kind === 'app') throw new Rejection('ALREADY_EXISTS', { field: 'signInName' });
  throw new Rejection('INVALID_INPUT', { field: 'signInName' });
}

/** ADM-10: nobody edits a role that they hold, or will hold. */
async function ensureNotHeld(change: Change, roleId: string): Promise<void> {
  const { subjectId, actorId } = change.actor;
  for (const userId of new Set([subjectId, actorId])) {
    const own = await change.tx.listAssignments({ userId, roleId });
    if (own.some((assignment) => change.isLive(assignment))) throw new Rejection('OWN_ROLE');
  }
}

/** MOD-5, for a set that also keeps saved permissions. */
function ensurePaired(registry: Registry, permissions: PermissionSet): void {
  const { baseAction, features } = registry.catalog;
  const unpaired = Object.keys(permissions).find(
    (feature) => Object.hasOwn(features, feature) && !permissions[feature]?.includes(baseAction),
  );
  if (unpaired !== undefined) {
    throw new Rejection('INVALID_PERMISSIONS', {
      feature: unpaired,
      problem: 'unused permissions need the base action',
    });
  }
}

/**
 * The feature, and the features that are `on` and wait for it. One that also waits for something else counts too, because
 * a plan can open that later without this check.
 */
function openedWith(
  key: string,
  registry: Registry,
  statusOf: (feature: CatalogFeature) => GateState,
): readonly string[] {
  const opened = new Set([key]);
  // A set also visits what is added during the loop, which follows chains of requirements.
  for (const current of opened) {
    for (const feature of Object.values(registry.catalog.features)) {
      if (feature.requires.includes(current) && statusOf(feature) === 'on') opened.add(feature.key);
    }
  }
  return [...opened];
}

/** ADM-13: whether the actor has a source, now or later, that the wider status makes live. */
function gainsFrom(change: Change, key: string, status: GateState): boolean {
  const { actorState } = change;
  const live = actorState.assignments.filter((assignment) => change.isLive(assignment));
  const roles = actorState.roles.filter((role) => live.some((assignment) => assignment.roleId === role.id));
  if (roles.some((role) => role.isSystem)) return true;
  if (status !== 'on') return false;
  const own = mergePermissions(
    ...roles.map((role) => role.permissions),
    ...actorState.grants
      .filter((grant) => change.isLive(grant))
      .map((grant) => ({ [grant.featureKey]: [grant.action] })),
  );
  const supported = actorState.features.find((feature) => feature.key === key)?.supportedActions ?? [];
  return listPermissions(own).some(({ feature, action }) => feature === key && supported.includes(action));
}

function comparePeriods(
  before: { startsAt: string | null; endsAt: string | null },
  after: { startsAt: string | null; endsAt: string | null },
  now: Date,
): { readonly isLonger: boolean; readonly isShorter: boolean } {
  const [old, next] = [periodBounds(before), periodBounds(after)];
  if (old === null || next === null) throw new Error('propylon: a live assignment has unreadable dates');
  // Starts in the past are equal: only access from now on can be given or removed.
  const start = (value: number): number => Math.max(value, now.getTime());
  return {
    isLonger: next.end > old.end || start(next.start) < start(old.start),
    isShorter: next.end < old.end || start(next.start) > start(old.start),
  };
}
