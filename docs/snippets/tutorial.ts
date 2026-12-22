// #region describe
import { createRbac, defineCatalog, defineOperations } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on' },
});

const operations = defineOperations(catalog, {
  listInvoices: { access: 'permission', require: { invoices: ['view'] } },
  editInvoice: { access: 'permission', require: { invoices: ['view', 'edit'] } },
  deleteInvoice: { access: 'permission', require: { invoices: ['view', 'delete'] } },
});
// #endregion describe

// #region setup
const storage = createMemoryAdapter();

await seed({ storage, catalog, operations });
await bootstrapAdmin({ storage, userId: 'ada', signInName: 'ada@example.com' });

const rbac = createRbac({ tenancy: 'single', catalog, operations, storage });
// #endregion setup

// #region ben
const clerk = await rbac.admin.createRole('ada', {
  name: 'Clerk',
  permissions: { invoices: ['view', 'edit'] },
});
if (!clerk.ok) throw new Error(clerk.code);

const ben = await rbac.admin.createUser('ada', {
  userId: 'ben',
  signInName: 'ben@example.com',
  roleId: clerk.data.id,
});
if (!ben.ok) throw new Error(ben.code);
// #endregion ben

// #region ask
console.log('Can Ben edit an invoice?');
console.log(await rbac.checkOperation('ben', 'editInvoice'));

console.log('Can Ben delete an invoice?');
console.log(await rbac.checkOperation('ben', 'deleteInvoice'));
// #endregion ask

// #region switch-off
const features = await rbac.admin.listFeatures('ada');
if (!features.ok) throw new Error(features.code);

const invoices = features.data.find((feature) => feature.key === 'invoices');
if (invoices === undefined) throw new Error('There is no invoices feature');

const switchedOff = await rbac.admin.setFeatureStatus('ada', {
  key: 'invoices',
  status: 'off',
  expectedVersion: invoices.version,
});
if (!switchedOff.ok) throw new Error(switchedOff.code);

console.log('Can Ben edit an invoice while the feature is off?');
console.log(await rbac.checkOperation('ben', 'editInvoice'));
// #endregion switch-off
