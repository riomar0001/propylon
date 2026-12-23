import { rbac } from './start.ts';

// #region role
const auditor = await rbac.admin.createRole('admin-1', {
  name: 'Auditor',
  permissions: { invoices: ['view'] },
});
if (!auditor.ok) throw new Error(auditor.code);
// #endregion role

// #region user
const newUser = await rbac.admin.createUser('admin-1', {
  userId: 'user-1',
  signInName: 'user-1@example.com',
  roleId: auditor.data.id,
});
if (!newUser.ok) throw new Error(newUser.code);
// #endregion user

// #region grant
const inOneWeek = new Date(
  Date.now() + 7 * 24 * 60 * 60 * 1000,
).toISOString();

const grant = await rbac.admin.grantPermission('admin-1', {
  userId: 'user-1',
  feature: 'invoices',
  action: 'edit',
  period: { endsAt: inOneWeek },
  reason: 'Temporary holiday coverage',
});
if (!grant.ok) throw new Error(grant.code);
// #endregion grant

// #region update
const role = await rbac.admin.getRole('admin-1', {
  roleId: auditor.data.id,
});
if (!role.ok) throw new Error(role.code);

const saved = await rbac.admin.updateRole('admin-1', {
  roleId: role.data.id,
  expectedVersion: role.data.version,
  permissions: { invoices: ['view', 'edit'] },
});

if (!saved.ok && saved.code === 'VERSION_CONFLICT') {
  console.log('Somebody else saved this role first. Load it again.');
}
if (!saved.ok) throw new Error(saved.code);
// #endregion update

// #region feature
const features = await rbac.admin.listFeatures('admin-1');
if (!features.ok) throw new Error(features.code);

const reports = features.data.find(
  (feature) => feature.key === 'reports',
);
if (reports === undefined)
  throw new Error('There is no reports feature');

const opened = await rbac.admin.setFeatureStatus('admin-1', {
  key: 'reports',
  status: 'on',
  expectedVersion: reports.version,
});
if (!opened.ok) throw new Error(opened.code);
// #endregion feature

// #region remove
const revoked = await rbac.admin.revokeRole('admin-1', {
  userId: 'user-1',
  roleId: auditor.data.id,
});

if (!revoked.ok) throw new Error(revoked.code);

// Correlate this change with a server request.
const suspended = await rbac.admin.suspendUser(
  { actorId: 'admin-1', requestId: 'req-42' },
  {
    userId: 'user-1',
    reason: 'Left the company',
  },
);
if (!suspended.ok) throw new Error(suspended.code);
// #endregion remove

// #region audit
// Filter by the account affected, regardless of who made the change.
const filter = { targetId: 'user-1', limit: 2 };
const page = await rbac.admin.readAuditLog('admin-1', filter);
if (!page.ok) throw new Error(page.code);

for (const entry of page.data.entries) {
  console.log(entry.at, entry.actorId, entry.operation, entry.reason);
}
// #endregion audit
if (page.data.entries[0]?.operation !== 'suspend_user')
  throw new Error('The newest entry must come first');

if (
  page.data.entries[0].requestId !== 'req-42' ||
  page.data.nextBeforeSequence === null
)
  throw new Error('Expected a request ID and another page');

// #region audit-next
if (page.data.nextBeforeSequence !== null) {
  // Keep the same filters and ask for older entries.
  const next = await rbac.admin.readAuditLog('admin-1', {
    ...filter,
    beforeSequence: page.data.nextBeforeSequence,
  });
  if (!next.ok) throw new Error(next.code);
  console.log(next.data.entries.map((entry) => entry.operation));
}
// #endregion audit-next

// #region default-role
const reader = await rbac.admin.createRole('admin-1', {
  name: 'Reader',
  permissions: { invoices: ['view'] },
  isDefault: true,
});
if (!reader.ok) throw new Error(reader.code);
// #endregion default-role

const member = await rbac.admin.createUser('admin-1', {
  userId: 'user-2',
  signInName: 'user-2@example.com',
});
if (!member.ok) throw new Error(member.code);

// #region sign-in
await rbac.admin.ensureDefaultRole('user-2');
// #endregion sign-in
const access = await rbac.checkOperation('user-2', 'listInvoices');
if (!access.allowed)
  throw new Error('The new user must have the default role');
