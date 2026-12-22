import { userIdFromCookie } from './sign-in.ts';
import { catalog, operations } from './start.ts';
// #region setup
import { createRbac, parseTenantId } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

const storage = createMemoryAdapter({ tenancy: 'multi' });

await seed({
  storage,
  catalog,
  operations,
  starterRoles: [{ name: 'Support', permissions: { 'support-access': ['view', 'create'] } }],
});
await bootstrapAdmin({ storage, userId: 'olga', signInName: 'olga@platform.example' });

const rbac = createRbac({ tenancy: 'multi', catalog, operations, storage });
// #endregion setup

// #region create
const tenant = await rbac.platform.createTenant('olga', {
  tenantId: 'acme',
  name: 'Acme',
  admin: { userId: 'ada', signInName: 'ada@acme.example' },
  starterRoles: [{ name: 'Clerk', permissions: { invoices: ['view'] }, isDefault: true }],
});
if (!tenant.ok) throw new Error(tenant.code);

await rbac.platform.grantEntitlement('olga', {
  tenantId: 'acme',
  feature: 'invoices',
  origin: 'plan-basic',
});
// #endregion create

// #region tenant-gate
const acme = parseTenantId('acme');
if (!acme.ok) throw new Error(acme.code);

const features = await rbac.admin.listFeatures(acme.data, 'ada');
if (!features.ok) throw new Error(features.code);
const invoices = features.data.find((feature) => feature.key === 'invoices');
if (invoices === undefined) throw new Error('Acme has no invoices feature');

await rbac.admin.setFeatureStatus(acme.data, 'ada', {
  key: 'invoices',
  status: 'on',
  expectedVersion: invoices.version,
});
// #endregion tenant-gate

// #region check
const decision = await rbac.checkOperation(acme.data, 'ada', 'listInvoices');
// #endregion check
if (!decision.allowed) throw new Error(decision.code);

// #region support
const staff = await rbac.platform.admin.listRoles('olga');
if (!staff.ok) throw new Error(staff.code);
const support = staff.data.find((role) => role.name === 'Support');
if (support === undefined) throw new Error('The Support role is missing');

await rbac.platform.admin.createUser('olga', {
  userId: 'sam',
  signInName: 'sam@platform.example',
  roleId: support.id,
});

const session = await rbac.platform.requestSupportSession('sam', {
  tenantId: 'acme',
  roleName: 'Clerk',
  reason: 'Ticket 4711',
  endsAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
});
if (!session.ok) throw new Error(session.code);

await rbac.supportSessions.approve(acme.data, 'ada', { sessionId: session.data.id });
// #endregion support

// #region invite
const invitation = await rbac.invitations.create(acme.data, 'ada', { signInName: 'ben@acme.example' });
if (!invitation.ok) throw new Error(invitation.code);

const joined = await rbac.invitations.accept(acme.data, {
  secret: invitation.data.secret,
  userId: 'ben',
  verifiedSignInName: 'ben@acme.example',
});
// #endregion invite
if (!joined.ok) throw new Error(joined.code);

// #region guard
import { protect } from 'propylon/http';

export const GET = protect(
  rbac,
  'listInvoices',
  (_request, access) => Response.json({ tenant: access.tenantId }),
  {
    getUserId: (request) => userIdFromCookie(request.headers.get('cookie')),
    getTenantId: (request) => new URL(request.url).hostname.split('.')[0],
  },
);
// #endregion guard
