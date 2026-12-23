import { checkDecision, checkDelegation, type AccessState } from '../core/index.js';
import { resolveState } from '../runtime/state.js';
import {
  APP_SCOPE,
  type DecisionSnapshot,
  type MultiTenantStorageAdapter,
  type Scope,
  type ScopeTx,
  type StorageAdapter,
  type Tenancy,
} from '../storage.js';
import { ConformanceError, expectEqual } from './expect.js';
import {
  DECISION_VECTORS,
  DELEGATION_VECTORS,
  FIXTURE,
  GATE_VECTORS,
  type DecisionVector,
  type GateVector,
  type VectorAssignment,
  type VectorGrant,
} from './vectors.js';
import { catalog, createEmptyStore, operations, type CreateAdapter } from './world.js';

export interface Case {
  readonly name: string;
  readonly run: () => Promise<void>;
}

const NOW = new Date(FIXTURE.now);
const VECTOR_TENANT = 't1';
const REGISTRY = { catalog, operations };
const OPEN = { status: 'on', previewTenants: [], defaultTenantStatus: 'off' } as const;

function scopeFor(tenancy: Tenancy): Scope {
  return tenancy === 'single' ? APP_SCOPE : { kind: 'tenant', tenantId: VECTOR_TENANT };
}

async function openScope(storage: StorageAdapter, fill: (tx: ScopeTx) => Promise<void>): Promise<void> {
  if (storage.tenancy === 'single') {
    expectEqual((await storage.seedScope(APP_SCOPE, fill)).ok, true, 'filling the store');
    return;
  }
  const multi = storage as MultiTenantStorageAdapter;
  await multi.seedScope({ kind: 'platform' }, async (tx) => {
    for (const key of catalog.featureKeys) await tx.platform?.setPlatformFeature({ key, ...OPEN });
  });
  const tenant = { id: VECTOR_TENANT, name: 'Vectors', status: 'active' } as const;
  const created = await multi.createTenantAtomically(tenant, async (platformTx, tenantTx) => {
    for (const featureKey of Object.keys(FIXTURE.features)) {
      await platformTx.platform?.insertEntitlement({
        id: crypto.randomUUID(),
        tenantId: VECTOR_TENANT,
        featureKey,
        startsAt: null,
        endsAt: null,
        origin: 'vectors',
      });
    }
    await fill(tenantTx);
  });
  expectEqual(created.ok, true, 'creating the tenant');
}

/** A store may refuse an unreadable date. Such a date is put into the snapshot instead, as if the store had held it. */
function readableDate(date: string | undefined): string | null {
  return date === undefined || Number.isNaN(Date.parse(date)) ? null : date;
}

async function fillFixture(
  tx: ScopeTx,
  userStatus: 'active' | 'suspended',
  assignments: readonly VectorAssignment[],
  grants: readonly VectorGrant[],
): Promise<void> {
  for (const [key, { status }] of Object.entries(FIXTURE.features)) await tx.setFeatureStatus(key, status);
  for (const [id, role] of Object.entries(FIXTURE.roles)) {
    await tx.insertRole({
      id,
      name: id,
      description: '',
      isSystem: role.system === true,
      isDefault: false,
      permissions: role.permissions ?? {},
      version: 1,
    });
  }
  const user = { id: 'u', signInName: 'u@a.test', version: 1, defaultRolePending: false };
  await tx.insertUser({ ...user, status: userStatus });
  for (const [index, { role, starts, ends, revoked }] of assignments.entries()) {
    const id = `assignment-${index}`;
    await tx.insertAssignment({
      id,
      userId: 'u',
      roleId: role,
      startsAt: readableDate(starts),
      endsAt: readableDate(ends),
      givenBy: 'setup',
      revokedAt: null,
      revokedBy: null,
    });
    if (revoked === true) await tx.revokeAssignment(id, FIXTURE.now, 'setup');
  }
  for (const [index, { feature, action, starts, ends }] of grants.entries()) {
    await tx.insertGrant({
      id: `grant-${index}`,
      userId: 'u',
      featureKey: feature,
      action,
      startsAt: starts ?? null,
      endsAt: ends ?? null,
      reason: 'vector',
      givenBy: 'setup',
      revokedAt: null,
      revokedBy: null,
    });
  }
}

async function loadState(
  createAdapter: CreateAdapter,
  tenancy: Tenancy,
  vector: Pick<DecisionVector, 'user' | 'assignments' | 'grants'>,
): Promise<AccessState> {
  const { assignments = [], grants = [], user = 'active' } = vector;
  if (user !== 'active' && user !== 'suspended') throw new ConformanceError(`unknown user status "${user}"`);
  const storage = await createEmptyStore(createAdapter, tenancy);
  await openScope(storage, (tx) => fillFixture(tx, user, assignments, grants));
  const snapshot = await storage.loadDecisionSnapshot(scopeFor(tenancy), 'u');
  const unreadable = assignments.find(({ ends }) => ends !== undefined && readableDate(ends) === null);
  const patched: DecisionSnapshot =
    unreadable === undefined
      ? snapshot
      : {
          ...snapshot,
          assignments: snapshot.assignments.map((record) =>
            record.roleId === unreadable.role ? { ...record, endsAt: unreadable.ends ?? null } : record,
          ),
        };
  return resolveState(patched, REGISTRY, NOW, { isTenant: tenancy === 'multi', withSupport: true });
}

async function runGateVector(createAdapter: CreateAdapter, vector: GateVector): Promise<void> {
  const key = vector.core === true ? 'roles' : 'docs';
  const storage = await createEmptyStore(createAdapter, 'multi');
  await openScope(storage, async (tx) => {
    await tx.insertUser({ id: 'u', signInName: 'u@a.test', status: 'active', version: 1, defaultRolePending: false });
    if (vector.tenant_status !== undefined) await tx.setFeatureStatus(key, vector.tenant_status);
  });
  const isStorable = ['on', 'internal', 'off'].includes(vector.platform);
  const changed = await storage.runAtomicScopeChange({ kind: 'platform' }, async ({ platform }) => {
    if (platform === null) throw new ConformanceError('the platform scope gives no platform access');
    await platform.setPlatformFeature({
      key,
      status: isStorable ? vector.platform : 'on',
      previewTenants: vector.preview ?? [],
      defaultTenantStatus: 'off',
    });
    if (!vector.entitled) {
      for (const { id, featureKey } of await platform.listEntitlements(VECTOR_TENANT)) {
        if (featureKey === key) await platform.removeEntitlement(VECTOR_TENANT, id);
      }
    }
    if (vector.tenant === 'suspended') await platform.setTenantStatus(VECTOR_TENANT, 'suspended');
  });
  expectEqual(changed.ok, true, 'the platform change');
  const snapshot = await storage.loadDecisionSnapshot(scopeFor('multi'), 'u');
  const platformFeatures = isStorable
    ? snapshot.platformFeatures
    : snapshot.platformFeatures.map((feature) =>
        feature.key === key ? { ...feature, status: vector.platform } : feature,
      );
  const state = resolveState({ ...snapshot, platformFeatures }, REGISTRY, NOW, { isTenant: true, withSupport: true });
  expectEqual(state.features.find((feature) => feature.key === key)?.gate, vector.gate, 'the gate');
}

/** Every vector of 08-conformance.md, with its records in the store. */
export function vectorCases(createAdapter: CreateAdapter, tenancy: Tenancy): readonly Case[] {
  const decisions = DECISION_VECTORS.map((vector) => ({
    name: `decision ${vector.id}`,
    run: async () => {
      const decision = checkDecision(await loadState(createAdapter, tenancy, vector), vector.require, NOW);
      const found = decision.allowed ? {} : (decision.missing ?? decision.code);
      expectEqual(found, vector.error ?? vector.missing, 'the decision');
    },
  }));
  const delegations = DELEGATION_VECTORS.map((vector) => ({
    name: `delegation ${vector.id}`,
    run: async () => {
      const result = checkDelegation({
        actor: await loadState(createAdapter, tenancy, vector),
        permissions: vector.give.permissions ?? {},
        systemRole: vector.give.system_role === true,
        endsAt: vector.give.ends ?? null,
        now: NOW,
      });
      expectEqual(result.ok ? 'OK' : result.code, vector.result, 'the result');
    },
  }));
  const gates = GATE_VECTORS.map((vector) => ({
    name: `gate ${vector.id}`,
    run: () => runGateVector(createAdapter, vector),
  }));
  return [...decisions, ...delegations, ...(tenancy === 'multi' ? gates : [])];
}
