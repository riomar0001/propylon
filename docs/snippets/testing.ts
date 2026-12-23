import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRbac } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';
import { catalog, operations } from './start.ts';

// #region snapshot
test('the catalog changes only on purpose', () => {
  const { reports } = catalog.snapshot(operations);
  assert.deepEqual(reports, {
    name: 'Reports',
    isCore: false,
    defaultStatus: 'internal',
    supportedActions: ['view'],
  });
});
// #endregion snapshot

// #region clock
import { createFakeClock } from 'propylon/testing';

test('access ends at the end of the period', async () => {
  const clock = createFakeClock('2030-01-01T09:00:00Z');
  const storage = createMemoryAdapter();
  await seed({ storage, catalog, operations, clock });
  await bootstrapAdmin({
    storage,
    userId: 'admin-1',
    signInName: 'admin-1@example.com',
    clock,
  });
  const rbac = createRbac({
    tenancy: 'single',
    catalog,
    operations,
    storage,
    clock,
  });

  await rbac.admin.createUser('admin-1', {
    userId: 'user-1',
    signInName: 'user-1@example.com',
  });
  await rbac.admin.grantPermission('admin-1', {
    userId: 'user-1',
    feature: 'invoices',
    action: 'view',
    period: { endsAt: '2030-01-01T10:00:00Z' },
    reason: 'One hour of access',
  });
  assert.equal(
    (await rbac.checkOperation('user-1', 'listInvoices')).allowed,
    true,
  );

  clock.advanceBy(60 * 60 * 1000);
  assert.equal(
    (await rbac.checkOperation('user-1', 'listInvoices')).allowed,
    false,
  );
});
// #endregion clock

// #region fault
test('a store that fails gives no access', async () => {
  const storage = createMemoryAdapter();
  const rbac = createRbac({
    tenancy: 'single',
    catalog,
    operations,
    storage,
    onError: () => {},
  });

  storage.faults.failNextRead();
  const decision = await rbac.checkOperation('admin-1', 'listInvoices');
  assert.equal(
    decision.allowed ? null : decision.code,
    'INTERNAL_ERROR',
  );
});
// #endregion fault

const createEmptyStore = () =>
  createMemoryAdapter({ tenancy: 'multi' });

// #region conformance
import { runConformanceSuite } from 'propylon/testing';

await runConformanceSuite({
  tenancy: 'multi',
  createAdapter: createEmptyStore,
  test,
});
// #endregion conformance
