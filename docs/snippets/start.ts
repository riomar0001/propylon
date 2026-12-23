import { createRbac, defineCatalog, defineOperations } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

export const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on' },
  reports: { name: 'Reports', defaultStatus: 'internal' },
});

// #region access
export const operations = defineOperations(catalog, {
  health: { access: 'public' },
  profile: { access: 'signed-in' },
  // The admin API checks whether this user can create roles.
  createRole: { access: 'signed-in' },

  listInvoices: {
    access: 'permission',
    require: { invoices: ['view'] },
  },
  editInvoice: {
    access: 'permission',
    require: { invoices: ['view', 'edit'] },
  },
  // #region conditional
  exportInvoices: {
    access: 'permission',
    require: { invoices: ['view'] },
    conditionalRequire: { reports: ['view'] },
  },
  // #endregion conditional
  clearCache: { access: 'system-admin' },
});
// #endregion access

const storage = createMemoryAdapter();
await seed({ storage, catalog, operations });
await bootstrapAdmin({
  storage,
  userId: 'admin-1',
  signInName: 'admin-1@example.com',
});

export const rbac = createRbac({
  tenancy: 'single',
  catalog,
  operations,
  storage,
});
