import assert from 'node:assert/strict';
import { createRbac, defineCatalog, defineOperations, type MutationResult, type OwnerPolicy } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';
import { createFakeClock } from 'propylon/testing';

export const NOW = '2030-01-15T12:00:00.000Z';

export const catalog = defineCatalog({
  docs: { name: 'Docs', defaultStatus: 'on', defaultTenantStatus: 'on' },
  mail: { name: 'Mail', defaultStatus: 'on', defaultTenantStatus: 'on' },
  beta: { name: 'Beta', defaultStatus: 'internal', defaultTenantStatus: 'internal' },
  old: { name: 'Old', defaultStatus: 'off' },
});

export const operations = defineOperations(catalog, {
  health: { access: 'public' },
  profile: { access: 'signed-in' },
  readDoc: { access: 'permission', require: { docs: ['view'] } },
  editDoc: { access: 'permission', require: { docs: ['view', 'edit'] } },
  exportDocs: { access: 'permission', require: { docs: ['view'] }, conditionalRequire: { mail: ['view'] } },
  editMail: { access: 'permission', require: { mail: ['view', 'edit'] } },
  readBeta: { access: 'permission', require: { beta: ['view'] } },
  readOld: { access: 'permission', require: { old: ['view'] } },
  status: { access: 'system-admin' },
});

export const STARTER_ROLES = [
  { name: 'Reader', permissions: { docs: ['view'] } },
  { name: 'Writer', permissions: { docs: ['view', 'edit'] } },
  { name: 'Mailer', permissions: { mail: ['view', 'edit'] } },
  { name: 'Tester', permissions: { beta: ['view'] } },
  {
    name: 'Manager',
    permissions: {
      users: ['view', 'create', 'edit'],
      roles: ['view', 'create', 'edit', 'delete'],
      'user-roles': ['view', 'create', 'edit', 'delete'],
      'user-grants': ['view', 'create', 'delete'],
      features: ['view', 'edit'],
      'audit-log': ['view'],
      docs: ['view', 'edit'],
    },
  },
] as const;

export type RoleName = (typeof STARTER_ROLES)[number]['name'] | 'System Admin';

export function code(result: MutationResult<unknown>): string {
  return result.ok ? 'OK' : result.code;
}

export function data<T>(result: MutationResult<T>): T {
  assert.ok(result.ok, `expected success, got ${code(result)} ${JSON.stringify(result.ok ? null : result.details)}`);
  return result.data;
}

export interface WorldOptions {
  readonly ownerPolicy?: OwnerPolicy;
  readonly removalPolicy?: 'strict' | 'open';
  readonly cacheTtlMs?: number;
}

/** `root` is the first System Admin and the owner. `manager` holds the Manager role. */
export async function createWorld(options: WorldOptions = {}) {
  const storage = createMemoryAdapter();
  const clock = createFakeClock(NOW);
  const errors: unknown[] = [];
  await seed({ storage, catalog, operations, starterRoles: STARTER_ROLES, clock });
  await bootstrapAdmin({ storage, userId: 'root', signInName: 'root@example.com', clock });
  const rbac = createRbac({
    tenancy: 'single',
    catalog,
    operations,
    storage,
    clock,
    onError: (error) => errors.push(error),
    ...options,
  });
  const roles = data(await rbac.admin.listRoles('root'));
  const roleId = (name: RoleName): string => {
    const role = roles.find((candidate) => candidate.name === name);
    assert.ok(role, `role ${name}`);
    return role.id;
  };
  const addUser = async (userId: string, role?: RoleName, period: { startsAt?: string; endsAt?: string } = {}) => {
    const input = { userId, signInName: `${userId}@example.com` };
    data(
      await rbac.admin.createUser('root', role === undefined ? input : { ...input, roleId: roleId(role), period }),
    );
  };
  await addUser('manager', 'Manager');
  return { storage, clock, errors, rbac, admin: rbac.admin, roleId, addUser };
}
