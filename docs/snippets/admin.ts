import { rbac } from './start.ts';

// #region role
const auditor = await rbac.admin.createRole('ada', {
  name: 'Auditor',
  permissions: { invoices: ['view'] },
});
if (!auditor.ok) throw new Error(auditor.code);
// #endregion role

// #region user
const ben = await rbac.admin.createUser('ada', {
  userId: 'ben',
  signInName: 'ben@example.com',
  roleId: auditor.data.id,
});
// #endregion user
if (!ben.ok) throw new Error(ben.code);

// #region grant
const inOneWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

const grant = await rbac.admin.grantPermission('ada', {
  userId: 'ben',
  feature: 'invoices',
  action: 'edit',
  period: { endsAt: inOneWeek },
  reason: 'Covers for Carla during the holidays',
});
// #endregion grant
if (!grant.ok) throw new Error(grant.code);

// #region update
const role = await rbac.admin.getRole('ada', { roleId: auditor.data.id });
if (!role.ok) throw new Error(role.code);

const saved = await rbac.admin.updateRole('ada', {
  roleId: role.data.id,
  expectedVersion: role.data.version,
  permissions: { invoices: ['view', 'edit'] },
});

if (!saved.ok && saved.code === 'VERSION_CONFLICT') {
  console.log('Somebody else saved this role first. Load it again.');
}
// #endregion update
if (!saved.ok) throw new Error(saved.code);

// #region feature
const features = await rbac.admin.listFeatures('ada');
if (!features.ok) throw new Error(features.code);

const reports = features.data.find((feature) => feature.key === 'reports');
if (reports === undefined) throw new Error('There is no reports feature');

const opened = await rbac.admin.setFeatureStatus('ada', {
  key: 'reports',
  status: 'on',
  expectedVersion: reports.version,
});
// #endregion feature
if (!opened.ok) throw new Error(opened.code);

// #region remove
const revoked = await rbac.admin.revokeRole('ada', { userId: 'ben', roleId: auditor.data.id });

const suspended = await rbac.admin.suspendUser('ada', {
  userId: 'ben',
  reason: 'Left the company',
});
// #endregion remove
if (!revoked.ok) throw new Error(revoked.code);
if (!suspended.ok) throw new Error(suspended.code);

// #region audit
const page = await rbac.admin.readAuditLog('ada', { targetId: 'ben', limit: 20 });
if (!page.ok) throw new Error(page.code);

for (const entry of page.data.entries) {
  console.log(entry.at, entry.actorId, entry.operation, entry.reason);
}
// #endregion audit
if (page.data.entries[0]?.operation !== 'suspend_user')
  throw new Error('The newest entry must come first');

// #region audit-next
if (page.data.nextBeforeSequence !== null) {
  await rbac.admin.readAuditLog('ada', {
    targetId: 'ben',
    limit: 20,
    beforeSequence: page.data.nextBeforeSequence,
  });
}
// #endregion audit-next

// #region default-role
await rbac.admin.createRole('ada', {
  name: 'Reader',
  permissions: { invoices: ['view'] },
  isDefault: true,
});
// #endregion default-role

const carla = await rbac.admin.createUser('ada', {
  userId: 'carla',
  signInName: 'carla@example.com',
});
if (!carla.ok) throw new Error(carla.code);

// #region sign-in
await rbac.admin.ensureDefaultRole('carla');
// #endregion sign-in
const access = await rbac.checkOperation('carla', 'listInvoices');
if (!access.allowed) throw new Error('Carla must have the default role');
