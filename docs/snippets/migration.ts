import assert from 'node:assert/strict';
import { createMemoryAdapter } from 'propylon/memory';

// #region policy
import { createRbac, defineCatalog, defineOperations } from 'propylon';

const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on' },
});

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
// #endregion policy

const storage = createMemoryAdapter();

// #region instance
const rbac = createRbac({
  tenancy: 'single',
  catalog,
  operations,
  storage,
});
// #endregion instance

// #region setup
import { bootstrapAdmin, seed } from 'propylon/setup';

await seed({
  storage,
  catalog,
  operations,
  starterRoles: [
    { name: 'Viewer', permissions: { invoices: ['view'] } },
    {
      name: 'Billing manager',
      permissions: { invoices: ['view', 'delete'] },
    },
  ],
});

// Use the existing account ID of your designated access administrator.
const adminId = 'admin-1';
await bootstrapAdmin({
  storage,
  userId: adminId,
  signInName: 'admin@example.com',
});
// #endregion setup

// #region accounts
const accounts = [
  { id: '101', email: 'viewer@example.com', role: 'reader' },
  { id: '102', email: 'manager@example.com', role: 'billing' },
];
// #endregion accounts

// #region import
const roles = await rbac.admin.listRoles(adminId);
if (!roles.ok) throw new Error(roles.code);

const mapping = new Map([
  ['reader', 'Viewer'],
  ['billing', 'Billing manager'],
]);

// Check the whole batch before creating any users.
const batch = accounts.map((account) => {
  const name = mapping.get(account.role);
  const role = roles.data.find((r) => !r.isSystem && r.name === name);
  if (!role) throw new Error(`Review role for user ${account.id}`);
  return {
    userId: String(account.id),
    signInName: account.email,
    roleId: role.id,
  };
});

for (const user of batch) {
  const result = await rbac.admin.createUser(adminId, user);
  if (!result.ok) {
    throw new Error(`Import stopped at ${user.userId}: ${result.code}`);
  }
}
// #endregion import

// #region compare
for (const account of accounts) {
  const oldAllowed = account.role === 'billing';
  const decision = await rbac.checkOperation(
    String(account.id),
    'deleteInvoice',
  );

  if (oldAllowed !== decision.allowed) {
    console.warn('Review invoice deletion', {
      userId: account.id,
      oldAllowed,
      newAllowed: decision.allowed,
    });
  }
}
// #endregion compare

for (const [id, operation, allowed] of [
  ['101', 'listInvoices', true],
  ['101', 'deleteInvoice', false],
  ['102', 'listInvoices', true],
  ['102', 'deleteInvoice', true],
  ['103', 'deleteInvoice', false],
  [null, 'listInvoices', false],
] as const) {
  const decision = await rbac.checkOperation(id, operation);
  assert.equal(decision.allowed, allowed);
}
const suspended = await rbac.admin.suspendUser(adminId, {
  userId: '102',
  reason: 'Verify that suspension overrides the billing role',
});
assert.ok(suspended.ok);
const denied = await rbac.checkOperation('102', 'deleteInvoice');
assert.ok(!denied.allowed);
assert.equal(denied.code, 'ACCOUNT_SUSPENDED');
console.log('Migration checks passed.');
