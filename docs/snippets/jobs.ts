import { rbac } from './start.ts';

// #region job
const job = rbac.asJob({
  actorId: 'export-worker',
  onBehalfOf: 'admin-1',
});

await job.assertAllowed('exportInvoices');
// The job runs only if the requester can still export invoices.
// #endregion job

// #region connection
const guard = rbac.createConnectionGuard({
  userId: 'admin-1',
  operation: 'listInvoices',
  onDenied: (decision) =>
    console.log('close the socket:', decision.code),
});

// When the connection closes for any other reason:
guard.stop();
// #endregion connection

await rbac.admin.createUser('admin-1', {
  userId: 'user-1',
  signInName: 'user-1@example.com',
});

// #region explain
// An administrator checks why a user cannot edit an invoice.
const why = await rbac.explain('user-1', 'editInvoice', {
  requestedBy: 'admin-1',
});
if (!why.ok) throw new Error(why.code);

for (const permission of why.data.permissions) {
  const { feature, action } = permission;
  console.log(`${feature}:${action}`, {
    granted: permission.granted,
    featureState: permission.gate,
    sources: permission.sources,
  });
}
// #endregion explain
if (why.data.permissions.length !== 2)
  throw new Error('Editing an invoice needs two permissions');
