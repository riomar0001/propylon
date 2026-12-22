import {
  createRbac,
  defineCatalog,
  defineOperations,
} from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

// 1. The parts of your app
const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on' },
});

// 2. What your server can do, and what a person needs for it
const operations = defineOperations(catalog, {
  listInvoices: {
    access: 'permission',
    require: { invoices: ['view'] },
  },
  deleteInvoice: {
    access: 'permission',
    require: { invoices: ['view', 'delete'] },
  },
});

// 3. The first role, for an empty database. New users get it.
//    Later, an administrator can change it while the app runs
const viewer = {
  name: 'Viewer',
  permissions: { invoices: ['view'] },
  isDefault: true,
};

// 4. Two people: Ada is the administrator, Ben is a Viewer
const storage = createMemoryAdapter();
await seed({ storage, catalog, operations, starterRoles: [viewer] });
await bootstrapAdmin({
  storage,
  userId: 'ada',
  signInName: 'ada@example.com',
});

export const rbac = createRbac({
  tenancy: 'single',
  catalog,
  operations,
  storage,
});

await rbac.admin.createUser('ada', {
  userId: 'ben',
  signInName: 'ben@example.com',
});
