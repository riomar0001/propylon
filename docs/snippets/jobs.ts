import { rbac } from './start.ts';

// #region job
const job = rbac.asJob({ actorId: 'export-worker', onBehalfOf: 'ada' });

await job.assertAllowed('exportInvoices');
// #endregion job

// #region connection
const guard = rbac.createConnectionGuard({
  userId: 'ada',
  operation: 'listInvoices',
  onDenied: (decision) => console.log('close the socket:', decision.code),
});

// When the connection closes:
guard.stop();
// #endregion connection

// #region explain
const explanation = await rbac.explain('ada', 'editInvoice', { requestedBy: 'ada' });

if (!explanation.ok) throw new Error(explanation.code);

const reasons = explanation.data.permissions.map(
  ({ feature, action, granted, gate, sources }) => ({ feature, action, granted, gate, sources }),
);
// #endregion explain
if (!reasons.every(({ granted }) => granted)) throw new Error('A System Admin holds every open permission');
