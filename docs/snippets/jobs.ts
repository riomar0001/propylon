import { rbac } from './start.ts';

// #region job
const job = rbac.asJob({ actorId: 'export-worker', onBehalfOf: 'ada' });

await job.assertAllowed('exportInvoices');
// Ada may still export. Do the work here.
// #endregion job

// #region connection
const guard = rbac.createConnectionGuard({
  userId: 'ada',
  operation: 'listInvoices',
  onDenied: (decision) => console.log('close the socket:', decision.code),
});

// When the connection closes for any other reason:
guard.stop();
// #endregion connection

await rbac.admin.createUser('ada', { userId: 'ben', signInName: 'ben@example.com' });

// #region explain
const why = await rbac.explain('ben', 'editInvoice', { requestedBy: 'ada' });
if (!why.ok) throw new Error(why.code);

for (const { feature, action, granted, gate, sources } of why.data.permissions) {
  console.log(`${feature}:${action}`, { granted, featureState: gate, sources });
}
// #endregion explain
if (why.data.permissions.length !== 2) throw new Error('Editing an invoice needs two permissions');
