import { createRbac, defineCatalog, defineOperations } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on' },
});

const operations = defineOperations(catalog, {
  profile: { access: 'signed-in' },
  // Any account may ask. rbac.admin then checks whether it may manage features.
  manageFeature: { access: 'signed-in' },
  listInvoices: { access: 'permission', require: { invoices: ['view'] } },
  createInvoice: { access: 'permission', require: { invoices: ['view', 'create'] } },
  payInvoice: { access: 'permission', require: { invoices: ['view', 'edit'] } },
  deleteInvoice: { access: 'permission', require: { invoices: ['view', 'delete'] } },
});

export type OperationName = keyof typeof operations.definitions;

/** Every backend process gets its own store, so a restart brings back the original data. */
export async function createAccess() {
  const storage = createMemoryAdapter();
  await seed({
    storage,
    catalog,
    operations,
    starterRoles: [
      { name: 'Viewer', permissions: { invoices: ['view'] }, isDefault: true },
      { name: 'Editor', permissions: { invoices: ['view', 'create', 'edit'] } },
    ],
  });
  await bootstrapAdmin({ storage, userId: 'admin-1', signInName: 'admin@example.com' });
  const rbac = createRbac({ tenancy: 'single', catalog, operations, storage });

  const roles = await rbac.admin.listRoles('admin-1');
  if (!roles.ok) throw new Error(roles.code);
  for (const [userId, roleName] of [
    ['editor-1', 'Editor'],
    ['viewer-1', 'Viewer'],
  ] as const) {
    const role = roles.data.find(({ name }) => name === roleName);
    if (!role) throw new Error(`The ${roleName} role is missing`);
    const user = await rbac.admin.createUser('admin-1', {
      userId,
      signInName: `${roleName.toLowerCase()}@example.com`,
      roleId: role.id,
    });
    if (!user.ok) throw new Error(user.code);
  }
  return rbac;
}

export type Access = Awaited<ReturnType<typeof createAccess>>;

// Stands in for your sign-in system. A real app verifies a session cookie or a token here.
const sessions = new Map([
  ['admin-session', 'admin-1'],
  ['editor-session', 'editor-1'],
  ['viewer-session', 'viewer-1'],
]);

export function userIdOf(session: unknown): string | undefined {
  return typeof session === 'string' ? sessions.get(session) : undefined;
}
