import { defineCatalog, defineOperations } from 'propylon';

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
