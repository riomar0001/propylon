import { bindFirstArgument, type AdminApi } from '../admin/administration.js';
import { defineCatalog } from '../core/catalog.js';
import { defineOperations } from '../core/operations.js';
import type { PeriodInput, TenantId } from '../core/parse.js';
import { createRbac, type MultiTenantRbac, type SingleTenantRbac } from '../runtime/rbac.js';
import { bootstrapAdmin, seed } from '../setup/index.js';
import {
  APP_SCOPE,
  type AtomicResult,
  type MultiTenantStorageAdapter,
  type Scope,
  type ScopeTx,
  type StorageAdapter,
  type Tenancy,
} from '../storage.js';
import { createFakeClock, type FakeClock } from './clock.js';
import { ConformanceError, dataOf } from './expect.js';
import { FIXTURE } from './vectors.js';

/** Returns a store without any data, but with its tables. The suite calls it once for each case. */
export type CreateAdapter = () => StorageAdapter | Promise<StorageAdapter>;

/** The features of the shared fixture. Its operations check exactly the actions that the fixture supports. */
export const catalog = defineCatalog({
  docs: { name: 'Docs', defaultStatus: 'on', defaultTenantStatus: 'on' },
  mail: { name: 'Mail', defaultStatus: 'on', defaultTenantStatus: 'on' },
  beta: { name: 'Beta', defaultStatus: 'on', defaultTenantStatus: 'internal' },
  old: { name: 'Old', defaultStatus: 'on', defaultTenantStatus: 'off' },
});

export const operations = defineOperations(catalog, {
  profile: { access: 'signed-in' },
  readDoc: { access: 'permission', require: { docs: ['view'] } },
  changeDoc: { access: 'permission', require: { docs: ['view', 'create', 'edit', 'delete'] } },
  changeMail: { access: 'permission', require: { mail: ['view', 'edit'] } },
  changeBeta: { access: 'permission', require: { beta: ['view', 'edit'] } },
  readOld: { access: 'permission', require: { old: ['view'] } },
});

export type OperationName = keyof typeof operations.definitions;

const STARTER_ROLES = [
  { name: 'Reader', permissions: { docs: ['view'] } },
  { name: 'Mailer', permissions: { mail: ['view', 'edit'] } },
  { name: 'Basic', permissions: { docs: ['view'] }, isDefault: true },
  {
    name: 'Manager',
    permissions: { users: ['view', 'create', 'edit'], 'user-roles': ['view', 'create', 'delete'], docs: ['view'] },
  },
] as const;

export const TENANT_A = 'tenant-a' as TenantId;
export const TENANT_B = 'tenant-b' as TenantId;
export const STAFF = 'staff-root';

/** One scope with the administrator `root`: the app, or tenant A. */
export interface World {
  readonly storage: StorageAdapter;
  readonly scope: Scope;
  readonly clock: FakeClock;
  readonly admin: AdminApi;
  /** The multi-tenant service, or `null`. */
  readonly multi: MultiTenantRbac | null;
  may(userId: string, operation: OperationName): Promise<boolean>;
  roleId(name: string): Promise<string>;
  addUser(userId: string, role?: string, period?: PeriodInput): Promise<void>;
  /** The same data through another storage object, as a second process has it. */
  through(storage: StorageAdapter): Pick<World, 'admin' | 'multi' | 'may'>;
  change<T>(work: (tx: ScopeTx) => Promise<T>): Promise<AtomicResult<T>>;
}

function reportNothing(): void {
  // The cases look at results. A failure that matters shows up there.
}

function connect(storage: StorageAdapter, clock: FakeClock): Pick<World, 'admin' | 'multi' | 'may'> {
  const common = { catalog, operations, clock, onError: reportNothing };
  if (storage.tenancy === 'single') {
    const rbac: SingleTenantRbac = createRbac({ ...common, tenancy: 'single', storage });
    return {
      admin: rbac.admin,
      multi: null,
      may: async (userId, operation) => (await rbac.checkOperation(userId, operation)).allowed,
    };
  }
  // The cases use names as plain text, so the literal types of this catalog are dropped.
  const multi = createRbac({
    ...common,
    tenancy: 'multi',
    storage: storage as MultiTenantStorageAdapter,
  }) as unknown as MultiTenantRbac;
  return {
    admin: adminOf(multi, TENANT_A),
    multi,
    may: async (userId, operation) => (await multi.checkOperation(TENANT_A, userId, operation)).allowed,
  };
}

/** The administration of one tenant, with the shape of a single-tenant app. */
export function adminOf(rbac: MultiTenantRbac, tenantId: TenantId): AdminApi {
  return bindFirstArgument(rbac.admin, tenantId);
}

export async function findRole(admin: AdminApi, actor: string, name: string): Promise<string> {
  const role = dataOf(await admin.listRoles(actor)).find((candidate) => candidate.name === name);
  if (role === undefined) throw new ConformanceError(`the role "${name}" does not exist`);
  return role.id;
}

export async function createEmptyStore(createAdapter: CreateAdapter, tenancy: Tenancy): Promise<StorageAdapter> {
  const storage = await createAdapter();
  if (storage.tenancy !== tenancy) throw new ConformanceError(`createAdapter returned a "${storage.tenancy}" store`);
  return storage;
}

export async function createWorld(createAdapter: CreateAdapter, tenancy: Tenancy): Promise<World> {
  const storage = await createEmptyStore(createAdapter, tenancy);
  const clock = createFakeClock(FIXTURE.now);
  const base = { storage, catalog, operations, clock };
  const connection = connect(storage, clock);
  const { admin, multi } = connection;
  if (multi === null) {
    await seed({ ...base, starterRoles: STARTER_ROLES });
    await bootstrapAdmin({ storage, clock, userId: 'root', signInName: 'root@a.test' });
  } else {
    await seed(base);
    await bootstrapAdmin({ storage, clock, userId: STAFF, signInName: 'staff@platform.test' });
    for (const [tenantId, userId, signInName] of [
      [TENANT_A, 'root', 'root@a.test'],
      [TENANT_B, 'root-b', 'root@b.test'],
    ] as const) {
      const first = { userId, signInName };
      dataOf(
        await multi.platform.createTenant(STAFF, {
          tenantId,
          name: tenantId,
          admin: first,
          starterRoles: STARTER_ROLES,
        }),
      );
      for (const feature of ['docs', 'mail', 'beta']) {
        dataOf(await multi.platform.grantEntitlement(STAFF, { tenantId, feature, origin: 'plan' }));
      }
    }
  }
  const scope: Scope = multi === null ? APP_SCOPE : { kind: 'tenant', tenantId: TENANT_A };
  const roleId = (name: string): Promise<string> => findRole(admin, 'root', name);
  return {
    ...connection,
    storage,
    scope,
    clock,
    roleId,
    addUser: async (userId, role, period) => {
      const input = { userId, signInName: `${userId}@a.test` };
      const given =
        role === undefined ? {} : { roleId: await roleId(role), ...(period === undefined ? {} : { period }) };
      dataOf(await admin.createUser('root', { ...input, ...given }));
    },
    through: (other) => connect(other, clock),
    change: (work) => storage.runAtomicScopeChange(scope, work),
  };
}

/** Replaces methods of a store without touching it. Its other methods keep their own `this`. */
export function overrideStorage(storage: StorageAdapter, methods: Partial<StorageAdapter>): StorageAdapter {
  return new Proxy(storage, {
    get(target, key) {
      const replaced: unknown = Reflect.get(methods, key);
      if (replaced !== undefined) return replaced;
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/**
 * Holds the first `parties` changes until each of them has read the store. Every one of them then works on the same old
 * state, as in the worst case of a race. Later attempts pass.
 */
export function raceStorage(storage: StorageAdapter, parties: number): StorageAdapter {
  let arrived = 0;
  let open = (): void => {};
  const allHere = new Promise<void>((resolve) => (open = resolve));
  return overrideStorage(storage, {
    runAtomicScopeChange: (scope, work) =>
      storage.runAtomicScopeChange(scope, async (tx) => {
        await tx.getScope();
        arrived += 1;
        if (arrived >= parties) open();
        await allHere;
        return work(tx);
      }),
  });
}
