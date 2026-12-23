import {
  bindFirstArgument,
  ensureCanReactivate,
  suspend,
  type AdminApi,
  type ScopedAdministration,
} from './administration.js';
import { GATE_STATES, isNarrower, type DefaultActions } from '../core/catalog.js';
import { Change, newAuditEntry, parseActor, type Actor, type AuditDetails, type ParsedActor } from './change.js';
import { isActiveAt, type GateState } from '../core/index.js';
import type { CheckOptions, Engine } from '../runtime/engine.js';
import { fail, Rejection, succeed, type Decision, type MutationResult } from '../errors.js';
import {
  invalidField,
  parseTenantId,
  readFields,
  readId,
  readName,
  readOneOf,
  readOptionalReason,
  readPeriod,
  readReason,
  readVersion,
  unwrap,
  type PeriodInput,
} from '../core/parse.js';
import { PLATFORM_REGISTRY, type PlatformFeatureKey, type PlatformOperation } from '../core/platform-catalog.js';
import { installAdmin, parseStarterRoles, seedRoles, type StarterRole } from '../setup/seeding.js';
import type { Registry } from '../runtime/state.js';
import {
  PLATFORM_SCOPE,
  type AccountStatus,
  type EntitlementRecord,
  type MultiTenantStorageAdapter,
  type PlatformTx,
  type ScopeTx,
  type SupportSessionRecord,
  type TenantRecord,
  type TenantStatus,
} from '../storage.js';

const MAX_SUPPORT_MS = 8 * 3_600_000;
const MAX_PREVIEW_TENANTS = 1000;

export interface PlatformFeatureView {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly isCore: boolean;
  /** `internal` means: only the preview tenants (MT-11). */
  readonly status: GateState;
  readonly previewTenants: readonly string[];
  readonly defaultTenantStatus: GateState;
  /** Features that must be released first. */
  readonly requires: readonly string[];
  readonly version: number;
}

export interface SupportSessionView extends SupportSessionRecord {
  /** Tenant Admins to tell about the session (MT-20). */
  readonly notify: readonly string[];
}

/** Work of the people who run the service. Platform roles give nothing inside a tenant. */
export interface PlatformApi<F extends string = string, A extends string = string> {
  /** Staff, roles and audit log of the platform itself. */
  readonly admin: AdminApi<PlatformFeatureKey, DefaultActions[number]>;
  checkOperation(
    userId: string | null | undefined,
    operation: PlatformOperation,
    options?: CheckOptions,
  ): Promise<Decision>;
  /** Creates the tenant, copies of the starter roles, and its first Tenant Admin in one change (MT-15, MT-16). */
  createTenant(
    actor: Actor,
    input: {
      readonly tenantId: string;
      readonly name: string;
      readonly admin: { readonly userId: string; readonly signInName: string };
      readonly starterRoles?: readonly StarterRole<F, A>[];
      readonly reason?: string;
    },
  ): Promise<MutationResult<TenantRecord>>;
  /** `closed` is final. Deleting the data of the tenant is up to the app (MT-18). */
  setTenantStatus(
    actor: Actor,
    input: { readonly tenantId: string; readonly status: TenantStatus; readonly reason?: string },
  ): Promise<MutationResult<TenantRecord>>;
  listPlatformFeatures(actor: Actor): Promise<MutationResult<readonly PlatformFeatureView[]>>;
  /** Fields that are left out do not change. */
  updatePlatformFeature(
    actor: Actor,
    input: {
      readonly key: F;
      readonly expectedVersion: number;
      readonly status?: GateState;
      readonly previewTenants?: readonly string[];
      readonly defaultTenantStatus?: GateState;
      readonly reason?: string;
    },
  ): Promise<MutationResult<PlatformFeatureView>>;
  listEntitlements(
    actor: Actor,
    input: { readonly tenantId: string },
  ): Promise<MutationResult<readonly EntitlementRecord[]>>;
  grantEntitlement(
    actor: Actor,
    input: {
      readonly tenantId: string;
      readonly feature: F;
      /** The plan, trial or contract that it comes from. */
      readonly origin: string;
      readonly period?: PeriodInput;
      readonly reason?: string;
    },
  ): Promise<MutationResult<EntitlementRecord>>;
  revokeEntitlement(
    actor: Actor,
    input: { readonly tenantId: string; readonly entitlementId: string; readonly reason?: string },
  ): Promise<MutationResult<{ readonly entitlementId: string }>>;
  /**
   * Blocks the account in every tenant and on the platform. It may leave a tenant without an active administrator: use
   * `recoverTenantAdmin` then. End the sessions of the user afterwards (STO-11).
   */
  suspendAccount(
    actor: Actor,
    input: { readonly userId: string; readonly reason?: string },
  ): Promise<MutationResult<{ readonly userId: string; readonly status: AccountStatus }>>;
  reactivateAccount(
    actor: Actor,
    input: { readonly userId: string; readonly reason?: string },
  ): Promise<MutationResult<{ readonly userId: string; readonly status: AccountStatus }>>;
  /** For the actor, with one role of the tenant, for at most 8 hours. */
  requestSupportSession(
    actor: Actor,
    input: { readonly tenantId: string; readonly roleName: string; readonly reason: string; readonly endsAt: string },
  ): Promise<MutationResult<SupportSessionView>>;
  /** Staff end their own session. A platform System Admin can end any. */
  endSupportSession(
    actor: Actor,
    input: { readonly tenantId: string; readonly sessionId: string },
  ): Promise<MutationResult<{ readonly sessionId: string }>>;
  /**
   * For a tenant whose administrators cannot sign in. Needs two staff members with `tenants:edit` (MT-33). Take
   * `confirmedBy` from the second person's own signed-in request, never from the input of the first. Tell the people in
   * `notify`.
   */
  recoverTenantAdmin(
    actor: Actor,
    input: {
      readonly tenantId: string;
      readonly userId: string;
      /** Needed when the person is not a member yet. */
      readonly signInName?: string;
      readonly reason: string;
    },
    confirmedBy: Actor,
  ): Promise<MutationResult<{ readonly notify: readonly string[] }>>;
}

interface PlatformChange {
  readonly change: Change;
  readonly platform: PlatformTx;
}

function readTenantId(value: unknown): string {
  return unwrap(parseTenantId(value));
}

/** The tenant sees who acted, and that this person is not one of its own (MT-22). */
function asSupport(actor: ParsedActor): ParsedActor {
  return { ...actor, kind: 'support' };
}

async function activeSystemAdmins(change: Change): Promise<readonly string[]> {
  const systemRole = (await change.tx.listRoles()).find((role) => role.isSystem);
  if (systemRole === undefined) return [];
  const assignments = await change.tx.listAssignments({ roleId: systemRole.id });
  return assignments.filter((record) => isActiveAt(record, change.now.getTime())).map((record) => record.userId);
}

export function createPlatform(
  engine: Engine,
  storage: MultiTenantStorageAdapter,
  appRegistry: Registry,
  administration: ScopedAdministration,
): PlatformApi {
  const { settings } = engine;
  const { catalog } = appRegistry;

  async function open(
    tx: ScopeTx,
    now: Date,
    actor: ParsedActor,
    operation: PlatformOperation,
  ): Promise<PlatformChange> {
    const { platform } = tx;
    if (platform === null) throw new Error('propylon: the store gave no platform access');
    const change = await Change.open(tx, PLATFORM_REGISTRY, settings, now, actor);
    const definition = PLATFORM_REGISTRY.operations.definitions[operation];
    if (definition.access !== 'permission') throw new Error('propylon: a platform operation needs a permission');
    change.requirePermissions(definition.require);
    return { change, platform };
  }

  function write<T>(
    actor: Actor,
    operation: PlatformOperation,
    work: (context: PlatformChange) => Promise<T>,
  ): Promise<MutationResult<T>> {
    return engine.change({ operation, scope: PLATFORM_SCOPE }, async (now) => {
      const parsed = parseActor(actor);
      return storage.runAtomicScopeChange(PLATFORM_SCOPE, async (tx) => work(await open(tx, now, parsed, operation)));
    });
  }

  function read<T>(
    actor: Actor,
    operation: PlatformOperation,
    work: (context: PlatformChange) => Promise<T>,
  ): Promise<MutationResult<T>> {
    return engine.attempt({ operation, scope: PLATFORM_SCOPE }, async () => {
      const parsed = parseActor(actor);
      const now = engine.now();
      const result = await storage.runAtomicScopeChange(PLATFORM_SCOPE, async (tx) =>
        work(await open(tx, now, parsed, operation)),
      );
      return result.ok ? succeed(result.data) : fail('CONFLICT');
    });
  }

  async function mustGetTenantTx(platform: PlatformTx, tenantId: string): Promise<ScopeTx> {
    const tenantTx = await platform.forTenant(tenantId);
    if (tenantTx === null) throw new Rejection('NOT_FOUND');
    return tenantTx;
  }

  /** MT-32: a platform change for one tenant is in both logs. */
  async function auditBoth(change: Change, tenantTx: ScopeTx, details: AuditDetails): Promise<void> {
    await change.audit(details);
    await tenantTx.appendAudit(newAuditEntry(tenantTx, asSupport(change.actor), change.at, details));
  }

  function openTenant(change: Change, tenantTx: ScopeTx): Promise<Change> {
    return Change.open(tenantTx, appRegistry, settings, change.now, asSupport(change.actor));
  }

  async function featureViews(platform: PlatformTx): Promise<readonly PlatformFeatureView[]> {
    const stored = await platform.listPlatformFeatures();
    const toStatus = (status: string | undefined): GateState => GATE_STATES.find((state) => state === status) ?? 'off';
    return Object.values(catalog.features).map(({ key, name, description, isCore, requires }) => {
      const record = stored.find((feature) => feature.key === key);
      return {
        key,
        name,
        description,
        isCore,
        status: isCore ? 'on' : toStatus(record?.status),
        previewTenants: record?.previewTenants ?? [],
        defaultTenantStatus: isCore ? 'on' : toStatus(record?.defaultTenantStatus),
        requires,
        version: record?.version ?? 0,
      };
    });
  }

  async function changeAccount(change: Change, platform: PlatformTx, rawInput: unknown, status: AccountStatus) {
    const input = readFields(rawInput, ['userId', 'reason']);
    const userId = readId(input.userId, 'userId');
    const reason = readOptionalReason(input.reason);

    change.ensureNotSelf(userId);
    const before = await platform.getAccountStatus(userId);
    if (before === null) throw new Rejection('NOT_FOUND');
    if (before === status) return { userId, status };
    if ((await change.tx.getUser(userId)) !== null) {
      if (status === 'suspended') await suspend(change, userId);
      else await ensureCanReactivate(change, userId);
    }
    await platform.setAccountStatus(userId, status);
    await change.audit({
      operation: status === 'suspended' ? 'suspend_account' : 'reactivate_account',
      target: { type: 'account', id: userId },
      before: { status: before },
      after: { status },
      reason,
    });
    return { userId, status };
  }

  return {
    admin: bindFirstArgument(administration, PLATFORM_SCOPE),

    checkOperation: (userId, operation, options) =>
      engine.check(PLATFORM_SCOPE, PLATFORM_REGISTRY, operation, userId, options),

    createTenant: (actor, rawInput) =>
      engine.change({ operation: 'createTenant', scope: PLATFORM_SCOPE }, async (now) => {
        const parsed = parseActor(actor);
        const input = readFields(rawInput, ['tenantId', 'name', 'admin', 'starterRoles', 'reason']);
        const admin = readFields(input.admin, ['userId', 'signInName']);
        const userId = readId(admin.userId, 'userId');
        const starterRoles = parseStarterRoles(input.starterRoles ?? [], appRegistry);
        const reason = readOptionalReason(input.reason);
        const tenant: TenantRecord = {
          id: readTenantId(input.tenantId),
          name: readName(input.name, 'name'),
          status: 'active',
        };

        const isFree = await storage.runAtomicScopeChange(PLATFORM_SCOPE, async (tx) => {
          const { platform } = await open(tx, now, parsed, 'createTenant');
          if ((await platform.getTenant(tenant.id)) !== null)
            throw new Rejection('ALREADY_EXISTS', { field: 'tenantId' });
        });
        if (!isFree.ok) return isFree;

        return storage.createTenantAtomically(tenant, async (tx, tenantTx) => {
          const { change } = await open(tx, now, parsed, 'createTenant');
          const tenantChange = await openTenant(change, tenantTx);
          await seedRoles(tenantChange, 'Tenant Admin', starterRoles);
          const { signInName } = admin;
          await installAdmin(tenantChange, { userId, signInName, takeOwnership: true }, settings.ownerPolicy);
          await auditBoth(change, tenantTx, {
            operation: 'create_tenant',
            target: { type: 'tenant', id: tenant.id },
            after: { name: tenant.name, status: tenant.status, adminId: userId },
            reason,
          });
          return tenant;
        });
      }),

    setTenantStatus: (actor, rawInput) =>
      write(actor, 'setTenantStatus', async ({ change, platform }) => {
        const input = readFields(rawInput, ['tenantId', 'status', 'reason']);
        const tenantId = readTenantId(input.tenantId);
        const status = readOneOf(input.status, 'status', ['active', 'suspended', 'closed'] as const);
        const reason = readOptionalReason(input.reason);

        const tenantTx = await mustGetTenantTx(platform, tenantId);
        const tenant = await platform.getTenant(tenantId);
        if (tenant === null) throw new Rejection('NOT_FOUND');
        if (tenant.status === status) return tenant;
        if (tenant.status === 'closed')
          throw new Rejection('INVALID_INPUT', { field: 'status', problem: 'closed is final' });
        await platform.setTenantStatus(tenantId, status);
        await auditBoth(change, tenantTx, {
          operation: 'set_tenant_status',
          target: { type: 'tenant', id: tenantId },
          before: { status: tenant.status },
          after: { status },
          reason,
        });
        return { ...tenant, status };
      }),

    listPlatformFeatures: (actor) => read(actor, 'listPlatformFeatures', ({ platform }) => featureViews(platform)),

    updatePlatformFeature: (actor, rawInput) =>
      write(actor, 'updatePlatformFeature', async ({ change, platform }) => {
        const input = readFields(rawInput, [
          'key',
          'expectedVersion',
          'status',
          'previewTenants',
          'defaultTenantStatus',
          'reason',
        ]);
        const key = readId(input.key, 'key');
        const expectedVersion = readVersion(input.expectedVersion);
        const reason = readOptionalReason(input.reason);

        const features = await featureViews(platform);
        const before = features.find((feature) => feature.key === key);
        if (before === undefined) throw new Rejection('NOT_FOUND');
        if (before.isCore) throw new Rejection('CORE_FEATURE_LOCKED');
        if (before.version !== expectedVersion) throw new Rejection('VERSION_CONFLICT', { current: before });
        const next = {
          status: input.status === undefined ? before.status : readOneOf(input.status, 'status', GATE_STATES),
          previewTenants:
            input.previewTenants === undefined ? before.previewTenants : readTenantList(input.previewTenants),
          defaultTenantStatus:
            input.defaultTenantStatus === undefined
              ? before.defaultTenantStatus
              : readOneOf(input.defaultTenantStatus, 'defaultTenantStatus', GATE_STATES),
        };
        const old = {
          status: before.status,
          previewTenants: before.previewTenants,
          defaultTenantStatus: before.defaultTenantStatus,
        };
        if (JSON.stringify(old) === JSON.stringify(next)) return before;
        if (isNarrower(before.status, next.status)) {
          const missing = features.filter((f) => before.requires.includes(f.key) && isNarrower(f.status, next.status));
          if (missing.length > 0) {
            throw new Rejection('PREREQUISITE_REQUIRED', { requires: missing.map((feature) => feature.key) });
          }
        }
        for (const tenantId of next.previewTenants) {
          if (before.previewTenants.includes(tenantId)) continue;
          if ((await platform.getTenant(tenantId)) === null) throw invalidField('previewTenants');
        }
        await platform.setPlatformFeature({ key, ...next });
        await change.audit({
          operation: 'update_platform_feature',
          target: { type: 'feature', id: key },
          before: old,
          after: next,
          reason,
        });
        return { ...before, ...next, version: before.version + 1 };
      }),

    listEntitlements: (actor, rawInput) =>
      read(actor, 'listEntitlements', async ({ platform }) => {
        const tenantId = readTenantId(readFields(rawInput, ['tenantId']).tenantId);
        await mustGetTenantTx(platform, tenantId);
        return platform.listEntitlements(tenantId);
      }),

    grantEntitlement: (actor, rawInput) =>
      write(actor, 'grantEntitlement', async ({ change, platform }) => {
        const input = readFields(rawInput, ['tenantId', 'feature', 'origin', 'period', 'reason']);
        const tenantId = readTenantId(input.tenantId);
        const featureKey = readId(input.feature, 'feature');
        const { startsAt, endsAt } = readPeriod(input.period, change.now);
        const origin = readName(input.origin, 'origin');
        const reason = readOptionalReason(input.reason);

        const feature = Object.hasOwn(catalog.features, featureKey) ? catalog.features[featureKey] : undefined;
        if (feature === undefined) throw new Rejection('NOT_FOUND');
        if (feature.isCore)
          throw new Rejection('INVALID_INPUT', { field: 'feature', problem: 'core features need none' });
        const tenantTx = await mustGetTenantTx(platform, tenantId);
        const same = (await platform.listEntitlements(tenantId)).find(
          (e) => e.featureKey === featureKey && e.origin === origin && e.startsAt === startsAt && e.endsAt === endsAt,
        );
        if (same !== undefined) return same;
        const entitlement = { id: crypto.randomUUID(), tenantId, featureKey, startsAt, endsAt, origin };
        await platform.insertEntitlement(entitlement);
        await auditBoth(change, tenantTx, {
          operation: 'grant_entitlement',
          target: { type: 'entitlement', id: entitlement.id },
          after: { feature: featureKey, startsAt, endsAt, origin },
          reason,
        });
        return entitlement;
      }),

    revokeEntitlement: (actor, rawInput) =>
      write(actor, 'revokeEntitlement', async ({ change, platform }) => {
        const input = readFields(rawInput, ['tenantId', 'entitlementId', 'reason']);
        const tenantId = readTenantId(input.tenantId);
        const entitlementId = readId(input.entitlementId, 'entitlementId');
        const reason = readOptionalReason(input.reason);

        const tenantTx = await mustGetTenantTx(platform, tenantId);
        const entitlement = (await platform.listEntitlements(tenantId)).find((record) => record.id === entitlementId);
        if (entitlement === undefined) throw new Rejection('NOT_FOUND');
        await platform.removeEntitlement(tenantId, entitlementId);
        const { featureKey, startsAt, endsAt, origin } = entitlement;
        await auditBoth(change, tenantTx, {
          operation: 'revoke_entitlement',
          target: { type: 'entitlement', id: entitlementId },
          before: { feature: featureKey, startsAt, endsAt, origin },
          reason,
        });
        return { entitlementId };
      }),

    suspendAccount: (actor, rawInput) =>
      write(actor, 'suspendAccount', ({ change, platform }) => changeAccount(change, platform, rawInput, 'suspended')),

    reactivateAccount: (actor, rawInput) =>
      write(actor, 'reactivateAccount', ({ change, platform }) => changeAccount(change, platform, rawInput, 'active')),

    requestSupportSession: (actor, rawInput) => {
      let notify: readonly string[] = [];
      return engine
        .change({ operation: 'requestSupportSession', scope: PLATFORM_SCOPE }, async (now) => {
          const parsed = parseActor(actor);
          const input = readFields(rawInput, ['tenantId', 'roleName', 'reason', 'endsAt']);
          const tenantId = readTenantId(input.tenantId);
          const roleName = readName(input.roleName, 'roleName');
          const reason = readReason(input.reason);
          const { endsAt } = readPeriod({ endsAt: input.endsAt }, now);
          if (endsAt === null || Date.parse(endsAt) - now.getTime() > MAX_SUPPORT_MS) {
            throw new Rejection('INVALID_PERIOD', { problem: 'a support session lasts at most 8 hours' });
          }

          return storage.createSupportSession(tenantId, async (platformTx, tenantTx) => {
            const { change } = await open(platformTx, now, parsed, 'requestSupportSession');
            if (tenantTx === null) throw new Rejection('NOT_FOUND');
            const tenantChange = await openTenant(change, tenantTx);
            const role = (await tenantTx.listRoles()).find((r) => r.name.toLowerCase() === roleName.toLowerCase());
            if (role === undefined) throw new Rejection('NOT_FOUND');
            if (role.isSystem) throw new Rejection('SYSTEM_ROLE_RESTRICTED');
            const startsNow = settings.supportAccess === 'notify';
            const session: SupportSessionRecord = {
              id: crypto.randomUUID(),
              tenantId,
              staffId: change.actor.subjectId,
              roleId: role.id,
              reason,
              status: startsNow ? 'approved' : 'pending',
              approvedBy: null,
              startsAt: startsNow ? change.at : null,
              endsAt,
            };
            await auditBoth(change, tenantTx, {
              operation: 'request_support_session',
              target: { type: 'support-session', id: session.id },
              after: { staffId: session.staffId, roleId: role.id, status: session.status, endsAt },
              reason,
            });
            notify = await activeSystemAdmins(tenantChange);
            return session;
          });
        })
        .then((result) => (result.ok ? succeed({ ...result.data, notify }) : result));
    },

    endSupportSession: (actor, rawInput) =>
      write(actor, 'endSupportSession', async ({ change, platform }) => {
        const input = readFields(rawInput, ['tenantId', 'sessionId']);
        const tenantTx = await mustGetTenantTx(platform, readTenantId(input.tenantId));
        const sessionId = readId(input.sessionId, 'sessionId');
        const [session] = await tenantTx.listSupportSessions({ id: sessionId });
        if (session === undefined) throw new Rejection('NOT_FOUND');
        if (session.staffId !== change.actor.subjectId) change.requireSystemAdmin();
        if (session.status === 'ended') return { sessionId };
        await tenantTx.updateSupportSession(sessionId, { status: 'ended' });
        await auditBoth(change, tenantTx, {
          operation: 'end_support_session',
          target: { type: 'support-session', id: sessionId },
          before: { status: session.status },
          after: { status: 'ended' },
        });
        return { sessionId };
      }),

    recoverTenantAdmin: (actor, rawInput, confirmedBy) =>
      write(actor, 'recoverTenantAdmin', async ({ change, platform }) => {
        const input = readFields(rawInput, ['tenantId', 'userId', 'signInName', 'reason']);
        const tenantId = readTenantId(input.tenantId);
        const userId = readId(input.userId, 'userId');
        const reason = readReason(input.reason);
        const second = parseActor(confirmedBy);
        if (second.subjectId === change.actor.subjectId) throw invalidField('confirmedBy');
        await open(change.tx, change.now, second, 'recoverTenantAdmin');

        const tenantTx = await mustGetTenantTx(platform, tenantId);
        if ((await platform.getAccountStatus(userId)) === 'suspended') throw new Rejection('ACCOUNT_SUSPENDED');
        const { otherManagers } = await installAdmin(
          await openTenant(change, tenantTx),
          { userId, signInName: input.signInName, takeOwnership: settings.ownerPolicy !== 'none' },
          settings.ownerPolicy,
        );
        await auditBoth(change, tenantTx, {
          operation: 'recover_tenant_admin',
          target: { type: 'user', id: userId },
          after: { confirmedBy: second.subjectId },
          reason,
        });
        return { notify: otherManagers };
      }),
  };
}

function readTenantList(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.length > MAX_PREVIEW_TENANTS) throw invalidField('previewTenants');
  return [...new Set((value as readonly unknown[]).map(readTenantId))].sort();
}
