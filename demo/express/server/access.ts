import { createRbac, defineCatalog, defineOperations } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on' },
  customers: { name: 'Customers', defaultStatus: 'on' },
  products: { name: 'Products', defaultStatus: 'on' },
  orders: { name: 'Orders', defaultStatus: 'on' },
  // Internal means that only a System Admin can use it, whatever the roles say.
  reports: { name: 'Reports', defaultStatus: 'internal' },
});

export const FEATURES = ['invoices', 'customers', 'products', 'orders', 'reports'] as const;
export type FeatureKey = (typeof FEATURES)[number];
const ACTIONS = ['view', 'create', 'edit', 'delete'] as const;
type Action = (typeof ACTIONS)[number];

/** The four operations of one feature, such as `invoices.view` and `invoices.delete`. */
function operationsOf<K extends FeatureKey>(feature: K) {
  const entries = ACTIONS.map((action) => [
    `${feature}.${action}`,
    { access: 'permission', require: { [feature]: action === 'view' ? ['view'] : ['view', action] } },
  ]);
  return Object.fromEntries(entries) as Record<
    `${K}.${Action}`,
    { access: 'permission'; require: Partial<Record<FeatureKey, ['view', ...Action[]]>> }
  >;
}

const operations = defineOperations(catalog, {
  'sign-in': { access: 'public' },
  // The methods of rbac.admin check the exact permission themselves.
  'manage-access': { access: 'signed-in' },
  // The app owns the list of people, so the app declares who may read it.
  'users.view': { access: 'permission', require: { users: ['view'] } },
  ...operationsOf('invoices'),
  ...operationsOf('customers'),
  ...operationsOf('products'),
  ...operationsOf('orders'),
  ...operationsOf('reports'),
});

export type OperationName = keyof typeof operations.definitions;

export const FIRST_USERS = [
  { id: 'user-1', name: 'Administrator', email: 'admin@example.com', role: 'System Admin' },
  { id: 'user-2', name: 'Editor', email: 'editor@example.com', role: 'Editor' },
  { id: 'user-3', name: 'Viewer', email: 'viewer@example.com', role: 'Viewer' },
  { id: 'user-4', name: 'Auditor', email: 'auditor@example.com', role: 'Auditor' },
] as const;

export async function createAccess() {
  // The memory store starts empty on every restart. Use PostgreSQL or MongoDB to keep changes.
  const storage = createMemoryAdapter();
  await seed({
    storage,
    catalog,
    operations,
    starterRoles: [
      {
        name: 'Viewer',
        description: 'Reads business records',
        permissions: { invoices: ['view'], customers: ['view'], products: ['view'], orders: ['view'] },
        isDefault: true,
      },
      {
        name: 'Editor',
        description: 'Creates and edits business records',
        permissions: {
          invoices: ['view', 'create', 'edit'],
          customers: ['view', 'create', 'edit'],
          products: ['view', 'create', 'edit'],
          orders: ['view', 'create', 'edit'],
          reports: ['view'],
        },
      },
      {
        name: 'Auditor',
        description: 'Reviews access without changing it',
        permissions: { users: ['view'], roles: ['view'], features: ['view'], 'audit-log': ['view'] },
      },
    ],
  });

  const [owner, ...others] = FIRST_USERS;
  await bootstrapAdmin({ storage, userId: owner.id, signInName: owner.email });
  const rbac = createRbac({ tenancy: 'single', catalog, operations, storage });

  const roles = await rbac.admin.listRoles(owner.id);
  if (!roles.ok) throw new Error(roles.code);
  for (const { id, email, role } of others) {
    const roleId = roles.data.find(({ name }) => name === role)?.id;
    if (!roleId) throw new Error(`The ${role} role is missing`);
    const user = await rbac.admin.createUser(owner.id, { userId: id, signInName: email, roleId });
    if (!user.ok) throw new Error(user.code);
  }
  return rbac;
}
