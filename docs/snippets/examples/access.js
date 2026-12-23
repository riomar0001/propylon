import { createRbac, defineCatalog, defineOperations } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

// Turning invoices on makes the feature available for permission checks.
// A user still needs permission from a role or grant.
const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on' },
});

// Your server asks about an operation by name. Listing needs only view,
// while deleting needs both view and delete. A Viewer can list
// invoices without being able to delete them.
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

// A new user gets Viewer when no other role is specified.
// An admin can use rbac.admin.updateRole() to edit Viewer for everyone
// who holds it, or make another role the default for future users.
const viewer = {
  name: 'Viewer',
  permissions: { invoices: ['view'] },
  isDefault: true,
};

// Each demo run starts with an empty store, so seed creates Viewer.
// In a database, seed keeps the changes an admin made to Viewer.
const storage = createMemoryAdapter();
await seed({ storage, catalog, operations, starterRoles: [viewer] });

// Someone needs permission to create the first users. This one-time
// setup gives the first administrator that authority.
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

// The first argument tells Propylon whose permissions to check.
// The administrator creates a separate account for the new user.
const newUser = await rbac.admin.createUser('admin-1', {
  userId: 'user-1',
  signInName: 'user-1@example.com',
});
if (!newUser.ok) throw new Error(newUser.code);
