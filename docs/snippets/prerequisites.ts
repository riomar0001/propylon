import assert from 'node:assert/strict';
import { createRbac, defineCatalog, defineOperations } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

// #region catalog
export const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on' },
  customers: { name: 'Customers', defaultStatus: 'on' },
  reports: {
    name: 'Reports',
    requires: ['invoices', 'customers'],
  },
});
// #endregion catalog

const operations = defineOperations(catalog, {
  readReports: { access: 'permission', require: { reports: ['view'] } },
});
const storage = createMemoryAdapter();
await seed({ storage, catalog, operations });
await bootstrapAdmin({
  storage,
  userId: 'admin-1',
  signInName: 'admin-1@example.com',
});
const rbac = createRbac({
  tenancy: 'single',
  catalog,
  operations,
  storage,
});
await rbac.admin.setFeatureStatus('admin-1', {
  key: 'invoices',
  status: 'off',
  expectedVersion: 1,
});

// #region open
const opened = await rbac.admin.setFeatureStatus('admin-1', {
  key: 'reports',
  status: 'on',
  expectedVersion: 1,
});
if (!opened.ok && opened.code === 'PREREQUISITE_REQUIRED') {
  console.log('Open these first:', opened.details?.['requires']);
}
// #endregion open

assert.ok(!opened.ok);
assert.deepEqual(opened.details, { requires: ['invoices'] });
