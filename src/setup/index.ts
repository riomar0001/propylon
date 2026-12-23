import type { Catalog } from '../core/catalog.js';
import { Change, machineActor } from '../admin/change.js';
import { SYSTEM_CLOCK, type Clock, type OwnerPolicy, type Settings } from '../runtime/config.js';
import { Rejection } from '../errors.js';
import type { Operations } from '../core/operations.js';
import { readId } from '../core/parse.js';
import { PLATFORM_REGISTRY } from '../core/platform-catalog.js';
import { retryConflicts } from '../runtime/retry.js';
import { installAdmin, parseStarterRoles, seedRoles, type StarterRole } from './seeding.js';
import type { Registry } from '../runtime/state.js';
import { APP_SCOPE, PLATFORM_SCOPE, type AtomicResult, type Scope, type StorageAdapter } from '../storage.js';

export type { StarterRole } from './seeding.js';

/** Setup runs in a script, so a failure is an exception that ends the script. */
export class RbacSetupError extends Error {
  override readonly name = 'RbacSetupError';
}

const SETUP_ACTOR = machineActor('setup');

function setupScope(storage: StorageAdapter): Scope {
  return storage.tenancy === 'multi' ? PLATFORM_SCOPE : APP_SCOPE;
}

async function runSetup<T>(run: () => Promise<AtomicResult<T>>): Promise<T> {
  try {
    const result = await retryConflicts(run);
    if (result.ok) return result.data;
  } catch (error) {
    if (!(error instanceof Rejection)) throw error;
    const { code, details } = error.failure;
    throw new RbacSetupError(`${code} ${JSON.stringify(details ?? {})}`);
  }
  throw new RbacSetupError('Other changes kept coming first. Run the setup again');
}

function changeSettings(storage: StorageAdapter, clock: Clock, ownerPolicy: OwnerPolicy): Settings {
  return {
    tenancy: storage.tenancy,
    storage,
    removalPolicy: 'strict',
    ownerPolicy,
    supportAccess: 'consent',
    cacheTtlMs: 0,
    cacheMode: 'local',
    cacheMaxEntries: 1,
    cacheStore: null,
    clock,
    onError: () => {
      throw new Error('propylon: setup reports its errors as exceptions');
    },
  };
}

/**
 * Creates the feature records, the system role and the starter roles that are missing, and sets core features back to
 * `on`. Safe to run at every deployment: it never changes a role that exists (ST-1).
 *
 * In a multi-tenant app it seeds the platform scope: `starterRoles` are then roles of the platform staff. Give starter
 * roles of a tenant to `rbac.platform.createTenant`.
 */
export async function seed(input: {
  readonly storage: StorageAdapter;
  readonly catalog: Catalog;
  readonly operations: Operations;
  readonly starterRoles?: readonly StarterRole[];
  readonly clock?: Clock;
}): Promise<{ readonly createdFeatures: readonly string[]; readonly createdRoles: readonly string[] }> {
  const { storage, catalog, operations, clock = SYSTEM_CLOCK } = input;
  if (operations.catalog !== catalog) throw new RbacSetupError('The operations belong to another catalog');
  const scope = setupScope(storage);
  const registry: Registry = scope.kind === 'platform' ? PLATFORM_REGISTRY : { catalog, operations };

  return runSetup(() => {
    const starterRoles = parseStarterRoles(input.starterRoles ?? [], registry);
    return storage.seedScope(scope, async (tx) => {
      const settings = changeSettings(storage, clock, 'none');
      const change = await Change.open(tx, registry, settings, clock.now(), SETUP_ACTOR);
      const createdFeatures = await seedFeatures(change, registry);
      const createdPlatformFeatures = tx.platform === null ? [] : await seedPlatformFeatures(change, catalog);
      const { created } = await seedRoles(change, 'System Admin', starterRoles);
      return {
        createdFeatures: [...createdFeatures, ...createdPlatformFeatures],
        createdRoles: created.map((role) => role.name),
      };
    });
  });
}

async function seedFeatures(change: Change, registry: Registry): Promise<readonly string[]> {
  const { features } = await change.tx.loadDecisionSnapshot(SETUP_ACTOR.actorId);
  const created: string[] = [];
  for (const { key, isCore, defaultStatus } of Object.values(registry.catalog.features)) {
    const stored = features.find((feature) => feature.key === key);
    if (stored !== undefined && (!isCore || stored.status === 'on')) continue;
    if (stored === undefined) created.push(key);
    await change.tx.setFeatureStatus(key, defaultStatus);
    await change.audit({
      operation: 'set_feature_status',
      target: { type: 'feature', id: key },
      before: stored === undefined ? null : { status: stored.status },
      after: { status: defaultStatus },
    });
  }
  return created;
}

async function seedPlatformFeatures(change: Change, catalog: Catalog): Promise<readonly string[]> {
  const { platform } = change.tx;
  if (platform === null) return [];
  const stored = new Set((await platform.listPlatformFeatures()).map((feature) => feature.key));
  const missing = Object.values(catalog.features).filter((feature) => !stored.has(feature.key));
  for (const { key, defaultStatus, defaultTenantStatus } of missing) {
    await platform.setPlatformFeature({ key, status: defaultStatus, previewTenants: [], defaultTenantStatus });
    await change.audit({
      operation: 'update_platform_feature',
      target: { type: 'feature', id: key },
      after: { status: defaultStatus, previewTenants: [], defaultTenantStatus },
    });
  }
  return missing.map((feature) => feature.key);
}

function requireSeeded(storage: StorageAdapter): { readonly scope: Scope; readonly registry: Registry } {
  // The guards do not run here, so no catalog of the app is needed: the registry only names core features.
  return { scope: setupScope(storage), registry: PLATFORM_REGISTRY };
}

/**
 * Makes the first System Admin (the first platform administrator in a multi-tenant app) and the owner. Safe to repeat for
 * the same person. Run it from a script that only operators can start, never from a route (ST-2, ST-3).
 */
export async function bootstrapAdmin(input: {
  readonly storage: StorageAdapter;
  readonly userId: string;
  readonly signInName: string;
  readonly clock?: Clock;
}): Promise<void> {
  const { storage, clock = SYSTEM_CLOCK } = input;
  const { scope, registry } = requireSeeded(storage);
  await runSetup(() =>
    storage.runAtomicScopeChange(scope, async (tx) => {
      const userId = readId(input.userId, 'userId');
      const settings = changeSettings(storage, clock, 'none');
      const change = await Change.open(tx, registry, settings, clock.now(), SETUP_ACTOR);
      const admins = await change.permanentAdmins();
      if (admins.some((admin) => admin !== userId)) {
        throw new RbacSetupError('A System Admin exists. Use recoverAdmin when nobody can sign in');
      }
      await installAdmin(change, { userId, signInName: input.signInName, takeOwnership: true }, 'none');
    }),
  );
}

/**
 * Restores an administrator when none can sign in: reactivates or creates the account and gives it the system role
 * without an end. Unless `ownerPolicy` is `none`, it accepts only the owner that your deployment configuration names
 * (ST-7). Tell the people in `notify` about it (ST-8).
 */
export async function recoverAdmin(input: {
  readonly storage: StorageAdapter;
  readonly userId: string;
  /** Needed when the account does not exist. */
  readonly signInName?: string;
  /** The policy that the app runs with. Defaults to `protected`. */
  readonly ownerPolicy?: OwnerPolicy;
  readonly configuredOwnerId?: string;
  readonly clock?: Clock;
}): Promise<{ readonly notify: readonly string[] }> {
  const { storage, clock = SYSTEM_CLOCK, ownerPolicy = 'protected' } = input;
  if (!['none', 'protected', 'sole'].includes(ownerPolicy)) throw new RbacSetupError('Unknown ownerPolicy');
  if (ownerPolicy !== 'none' && (input.configuredOwnerId ?? '') !== input.userId) {
    throw new RbacSetupError(`With ownerPolicy "${ownerPolicy}", userId must be the configured owner`);
  }
  const { scope, registry } = requireSeeded(storage);
  return runSetup(() =>
    storage.runAtomicScopeChange(scope, async (tx) => {
      const userId = readId(input.userId, 'userId');
      const settings = changeSettings(storage, clock, ownerPolicy);
      const change = await Change.open(tx, registry, settings, clock.now(), SETUP_ACTOR);
      if (tx.platform !== null && (await tx.platform.getAccountStatus(userId)) === 'suspended') {
        await tx.platform.setAccountStatus(userId, 'active');
        await change.audit({
          operation: 'reactivate_account',
          target: { type: 'account', id: userId },
          before: { status: 'suspended' },
          after: { status: 'active' },
        });
      }
      const { otherManagers } = await installAdmin(
        change,
        { userId, signInName: input.signInName, takeOwnership: ownerPolicy !== 'none' },
        ownerPolicy,
      );
      await change.audit({ operation: 'recover_admin', target: { type: 'user', id: userId } });
      return { notify: otherManagers };
    }),
  );
}
