// #region declare
import { createRbac, defineCatalog, defineOperations } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

export const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on' },
  reports: { name: 'Reports', defaultStatus: 'internal' },
});

export const operations = defineOperations(catalog, {
  health: { access: 'public' },
  profile: { access: 'signed-in' },
  listInvoices: { access: 'permission', require: { invoices: ['view'] } },
  editInvoice: { access: 'permission', require: { invoices: ['view', 'edit'] } },
  exportInvoices: {
    access: 'permission',
    require: { invoices: ['view'] },
    conditionalRequire: { reports: ['view'] },
  },
});
// #endregion declare

// #region store
const storage = createMemoryAdapter();
// #endregion store

// #region setup
await seed({
  storage,
  catalog,
  operations,
  starterRoles: [{ name: 'Clerk', permissions: { invoices: ['view', 'edit'] } }],
});
await bootstrapAdmin({ storage, userId: 'ada', signInName: 'ada@example.com' });
// #endregion setup

// #region create
export const rbac = createRbac({ tenancy: 'single', catalog, operations, storage });
// #endregion create

// #region check
const decision = await rbac.checkOperation('ada', 'editInvoice');

if (!decision.allowed) {
  console.log(decision.httpStatus, decision.code, decision.missing);
}
// #endregion check
