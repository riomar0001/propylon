import { createRbac, defineCatalog, defineOperations, parseTenantId, type TenantId } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

/**
 * `defaultStatus` is the release of the feature by your team. `defaultTenantStatus` is the setting that a new organization
 * starts with. Between the two, an organization needs an entitlement, which is what its plan pays for.
 */
const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on', defaultTenantStatus: 'on' },
  customers: { name: 'Customers', defaultStatus: 'on', defaultTenantStatus: 'on' },
  products: { name: 'Products', defaultStatus: 'on', defaultTenantStatus: 'on' },
  orders: { name: 'Orders', defaultStatus: 'on', defaultTenantStatus: 'on' },
  // Internal means that only the preview organizations have it. The setup below adds Acme.
  reports: { name: 'Reports', defaultStatus: 'internal', defaultTenantStatus: 'on' },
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

/** Every new organization gets its own copies of these roles, and its administrator can edit them. */
export const STARTER_ROLES = [
  {
    name: 'Viewer',
    description: 'Reads business records',
    permissions: {
      invoices: ['view'],
      customers: ['view'],
      products: ['view'],
      orders: ['view'],
      reports: ['view'],
    },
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
] as const;

const PLATFORM_ADMIN = 'platform-admin';
const SUPPORT_AGENT = 'support-agent';

export const FIRST_USERS = [
  { id: 'acme-admin', name: 'Acme administrator', email: 'admin@acme.example' },
  { id: 'globex-admin', name: 'Globex administrator', email: 'admin@globex.example' },
  { id: 'consultant', name: 'Consultant in both organizations', email: 'consultant@example.com' },
  { id: PLATFORM_ADMIN, name: 'Platform administrator', email: 'admin@platform.example' },
  { id: SUPPORT_AGENT, name: 'Platform support agent', email: 'support@platform.example' },
] as const;

export const FIRST_ORGANIZATIONS = [
  { id: 'acme', name: 'Acme', admin: 'acme-admin', plan: 'Business', features: FEATURES, consultantRole: 'Editor' },
  {
    id: 'globex',
    name: 'Globex',
    admin: 'globex-admin',
    plan: 'Starter',
    features: ['invoices', 'customers'],
    consultantRole: 'Viewer',
  },
] as const;

type Result<T> = { readonly ok: true; readonly data: T } | { readonly ok: false; readonly code: string };

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.code);
  return result.data;
}

function roleIdOf(roles: readonly { readonly id: string; readonly name: string }[], name: string): string {
  const role = roles.find((candidate) => candidate.name === name);
  if (!role) throw new Error(`The ${name} role is missing`);
  return role.id;
}

const emailOf = (userId: string) => FIRST_USERS.find(({ id }) => id === userId)!.email;

export async function createAccess() {
  // The memory store starts empty on every restart. Use PostgreSQL or MongoDB to keep changes.
  const storage = createMemoryAdapter({ tenancy: 'multi' });
  // These are roles of your own team. They give nothing inside an organization.
  await seed({
    storage,
    catalog,
    operations,
    starterRoles: [{ name: 'Support', permissions: { tenants: ['view'], 'support-access': ['view', 'create'] } }],
  });
  await bootstrapAdmin({ storage, userId: PLATFORM_ADMIN, signInName: emailOf(PLATFORM_ADMIN) });
  const rbac = createRbac({ tenancy: 'multi', catalog, operations, storage });
  const { platform } = rbac;

  const staffRoles = unwrap(await platform.admin.listRoles(PLATFORM_ADMIN));
  unwrap(
    await platform.admin.createUser(PLATFORM_ADMIN, {
      userId: SUPPORT_AGENT,
      signInName: emailOf(SUPPORT_AGENT),
      roleId: roleIdOf(staffRoles, 'Support'),
    }),
  );

  for (const { id, name, admin, plan, features, consultantRole } of FIRST_ORGANIZATIONS) {
    unwrap(
      await platform.createTenant(PLATFORM_ADMIN, {
        tenantId: id,
        name,
        admin: { userId: admin, signInName: emailOf(admin) },
        starterRoles: STARTER_ROLES,
      }),
    );
    for (const feature of features) {
      unwrap(await platform.grantEntitlement(PLATFORM_ADMIN, { tenantId: id, feature, origin: `${plan} plan` }));
    }
    const tenantId: TenantId = unwrap(parseTenantId(id));
    const roles = unwrap(await rbac.admin.listRoles(tenantId, admin));
    // The same person holds a different role in each organization.
    unwrap(
      await rbac.admin.createUser(tenantId, admin, {
        userId: 'consultant',
        signInName: emailOf('consultant'),
        roleId: roleIdOf(roles, consultantRole),
      }),
    );
  }

  const releases = unwrap(await platform.listPlatformFeatures(PLATFORM_ADMIN));
  const { version } = releases.find(({ key }) => key === 'reports')!;
  unwrap(
    await platform.updatePlatformFeature(PLATFORM_ADMIN, {
      key: 'reports',
      previewTenants: ['acme'],
      expectedVersion: version,
    }),
  );
  return rbac;
}
