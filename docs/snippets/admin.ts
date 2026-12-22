import { rbac } from './start.ts';

// #region role
const created = await rbac.admin.createRole('ada', {
  name: 'Auditor',
  permissions: { invoices: ['view'] },
});
if (!created.ok) throw new Error(created.code);
// #endregion role

// #region user
const user = await rbac.admin.createUser('ada', {
  userId: 'ben',
  signInName: 'ben@example.com',
  roleId: created.data.id,
  period: { endsAt: '2090-01-01T00:00:00Z' },
});
// #endregion user
if (!user.ok) throw new Error(user.code);

// #region grant
const grant = await rbac.admin.grantPermission('ada', {
  userId: 'ben',
  feature: 'invoices',
  action: 'edit',
  period: { startsAt: '2089-12-01T09:00:00Z', endsAt: '2089-12-05T17:00:00Z' },
  reason: 'Covers for the clerk during year end',
});
// #endregion grant
if (!grant.ok) throw new Error(grant.code);

// #region update
const updated = await rbac.admin.updateRole('ada', {
  roleId: created.data.id,
  expectedVersion: created.data.version,
  permissions: { invoices: ['view', 'edit'] },
});

if (!updated.ok && updated.code === 'VERSION_CONFLICT') {
  // Somebody saved this role first. Load it again and show the difference.
}
// #endregion update
if (!updated.ok) throw new Error(updated.code);

// #region gate
const features = await rbac.admin.listFeatures('ada');
if (!features.ok) throw new Error(features.code);

const reports = features.data.find((feature) => feature.key === 'reports');
if (reports === undefined) throw new Error('The catalog has no reports feature');

const opened = await rbac.admin.setFeatureStatus('ada', {
  key: 'reports',
  status: 'on',
  expectedVersion: reports.version,
});
// #endregion gate
if (!opened.ok) throw new Error(opened.code);

// #region audit
const page = await rbac.admin.readAuditLog('ada', { targetId: 'ben', limit: 20 });

if (page.ok && page.data.nextBeforeSequence !== null) {
  await rbac.admin.readAuditLog('ada', {
    targetId: 'ben',
    limit: 20,
    beforeSequence: page.data.nextBeforeSequence,
  });
}
// #endregion audit
if (!page.ok || page.data.entries.length === 0) throw new Error('The audit log has no entry for ben');

// #region sign-in
await rbac.admin.ensureDefaultRole('ben');
// #endregion sign-in
