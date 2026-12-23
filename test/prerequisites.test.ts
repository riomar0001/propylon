import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRbac, defineCatalog, defineOperations, parseTenantId } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';
import { createFakeClock } from 'propylon/testing';
import { code, data, NOW } from './helpers.ts';

/** `exports` needs `reports`, which needs both `invoices` and `customers`. */
const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on', defaultTenantStatus: 'on' },
  customers: { name: 'Customers', defaultStatus: 'on', defaultTenantStatus: 'on' },
  reports: {
    name: 'Reports',
    defaultStatus: 'on',
    defaultTenantStatus: 'on',
    requires: ['invoices', 'customers'],
  },
  exports: { name: 'Exports', defaultStatus: 'on', defaultTenantStatus: 'on', requires: ['reports'] },
});
type Key = 'invoices' | 'customers' | 'reports' | 'exports';

const operations = defineOperations(catalog, {
  readInvoices: { access: 'permission', require: { invoices: ['view'] } },
  readCustomers: { access: 'permission', require: { customers: ['view'] } },
  readReports: { access: 'permission', require: { reports: ['view'] } },
  readExports: { access: 'permission', require: { exports: ['view'] } },
});

const starterRoles = [
  {
    name: 'Analyst',
    permissions: { invoices: ['view'], customers: ['view'], reports: ['view'], exports: ['view'] },
  },
  { name: 'Switcher', permissions: { features: ['view', 'edit'] } },
] as const;

async function createWorld() {
  const storage = createMemoryAdapter();
  const clock = createFakeClock(NOW);
  await seed({ storage, catalog, operations, starterRoles, clock });
  await bootstrapAdmin({ storage, userId: 'root', signInName: 'root@example.com', clock });
  const rbac = createRbac({ tenancy: 'single', catalog, operations, storage, clock });
  const { admin } = rbac;
  const roles = data(await admin.listRoles('root'));
  const roleId = (name: string) => roles.find((role) => role.name === name)?.id ?? '';
  data(await admin.createUser('root', { userId: 'ann', signInName: 'ann@example.com', roleId: roleId('Analyst') }));
  const view = async (key: Key) => {
    const feature = data(await admin.listFeatures('root')).find((candidate) => candidate.key === key);
    assert.ok(feature);
    return feature;
  };
  const set = async (key: Key, status: 'on' | 'internal' | 'off', actor = 'root') =>
    admin.setFeatureStatus(actor, { key, status, expectedVersion: (await view(key)).version });
  const can = async (userId: string, operation: 'readInvoices' | 'readReports' | 'readExports') =>
    (await rbac.checkOperation(userId, operation)).allowed;
  return { rbac, admin, roleId, view, set, can };
}

test('a closed prerequisite closes every feature behind it, and opening it brings them back', async () => {
  const { admin, view, set, can } = await createWorld();
  assert.equal(await can('ann', 'readExports'), true);
  assert.deepEqual((await view('exports')).blockedBy, []);

  data(await set('invoices', 'off'));
  assert.equal(await can('ann', 'readReports'), false);
  assert.equal(await can('ann', 'readExports'), false);
  assert.equal(await can('root', 'readExports'), false);
  assert.deepEqual(data(await admin.myAccess('ann')).permissions, { customers: ['view'] });

  const { status, requires, blockedBy } = await view('reports');
  assert.deepEqual(
    { status, requires, blockedBy },
    {
      status: 'on',
      requires: ['invoices', 'customers'],
      blockedBy: ['invoices'],
    },
  );
  assert.deepEqual((await view('exports')).blockedBy, ['reports']);

  data(await set('invoices', 'on'));
  assert.equal(await can('ann', 'readExports'), true);
});

test('an internal prerequisite leaves the feature to System Admins', async () => {
  const { set, can } = await createWorld();
  data(await set('customers', 'internal'));
  assert.equal(await can('ann', 'readExports'), false);
  assert.equal(await can('root', 'readExports'), true);
  assert.equal(await can('ann', 'readInvoices'), true);
});

test('a feature cannot be opened further than its prerequisites', async () => {
  const { set, view } = await createWorld();
  data(await set('reports', 'off'));
  data(await set('invoices', 'internal'));
  data(await set('customers', 'off'));

  const refused = await set('reports', 'on');
  assert.equal(code(refused), 'PREREQUISITE_REQUIRED');
  assert.ok(!refused.ok);
  assert.equal(refused.httpStatus, 409);
  assert.deepEqual(refused.details, { requires: ['invoices', 'customers'] });
  assert.equal((await view('reports')).status, 'off');

  data(await set('customers', 'internal'));
  assert.equal(code(await set('reports', 'on')), 'PREREQUISITE_REQUIRED');
  data(await set('reports', 'internal'));
  // Closing never needs a prerequisite.
  data(await set('customers', 'off'));
  data(await set('reports', 'off'));
});

test('explain names the prerequisite that is closed', async () => {
  const { rbac, set } = await createWorld();
  data(await set('invoices', 'off'));
  const { permissions } = data(await rbac.explain('ann', 'readReports', { requestedBy: 'root' }));
  assert.equal(permissions[0]?.gate, 'off');
  assert.deepEqual(permissions[0]?.blockedBy, ['invoices']);
  const invoices = data(await rbac.explain('ann', 'readInvoices', { requestedBy: 'root' })).permissions[0];
  assert.ok(invoices && !('blockedBy' in invoices));
});

test('ADM-13: opening a prerequisite cannot give the actor access to the features behind it', async () => {
  const { admin, roleId, set } = await createWorld();
  data(await admin.createRole('root', { name: 'Exporter', permissions: { exports: ['view'] } }));
  const exporter = data(await admin.listRoles('root')).find((role) => role.name === 'Exporter')?.id ?? '';
  data(await admin.createUser('root', { userId: 'sam', signInName: 'sam@example.com', roleId: roleId('Switcher') }));
  data(await set('invoices', 'off'));
  data(await set('invoices', 'on', 'sam'));

  data(await admin.assignRole('root', { userId: 'sam', roleId: exporter }));
  data(await set('invoices', 'off'));
  assert.equal(code(await set('invoices', 'on', 'sam')), 'SYSTEM_ROLE_RESTRICTED');
  data(await set('exports', 'off'));
  data(await set('invoices', 'on', 'sam'));
});

test('defineCatalog refuses prerequisites that cannot work', () => {
  const docs = { name: 'Docs' };
  // @ts-expect-error unknown feature
  assert.throws(() => defineCatalog({ docs: { name: 'Docs', requires: ['nope'] } }), /unknown feature "nope"/);
  // @ts-expect-error a feature cannot require itself
  assert.throws(() => defineCatalog({ docs: { name: 'Docs', requires: ['docs'] } }), /docs > docs/);
  // @ts-expect-error a core feature is always on
  assert.throws(() => defineCatalog({ docs: { name: 'Docs', requires: ['users'] } }), /always on/);
  assert.throws(
    () =>
      defineCatalog({
        a: { name: 'A', requires: ['b'] },
        b: { name: 'B', requires: ['c'] },
        c: { name: 'C', requires: ['a'] },
      }),
    /a > b > c > a/,
  );
  assert.throws(() => defineCatalog({ docs, mail: { name: 'Mail', requires: ['docs', 'docs'] } }), /twice/);
  // @ts-expect-error not a list
  assert.throws(() => defineCatalog({ docs, mail: { name: 'Mail', requires: 'docs' } }), /list/);
  assert.throws(() => defineCatalog({ docs, users: { name: 'Users', requires: ['docs'] } }), /core feature/);
});

test('the snapshot lists prerequisites', () => {
  const snapshot = catalog.snapshot(operations);
  assert.deepEqual(snapshot['reports']?.requires, ['invoices', 'customers']);
  assert.ok(!('requires' in (snapshot['invoices'] ?? {})));
});

test('a tenant needs the prerequisite in its plan, its settings and the release', async () => {
  const storage = createMemoryAdapter({ tenancy: 'multi' });
  const clock = createFakeClock(NOW);
  await seed({ storage, catalog, operations, starterRoles: [], clock });
  await bootstrapAdmin({ storage, userId: 'staff', signInName: 'staff@example.com', clock });
  const { platform, admin, checkOperation } = createRbac({ tenancy: 'multi', catalog, operations, storage, clock });
  const tenant = data(parseTenantId('acme'));
  const owner = { userId: 'owner', signInName: 'owner@example.com' };
  data(await platform.createTenant('staff', { tenantId: tenant, name: 'Acme', admin: owner, starterRoles }));
  const grant = async (feature: Key) =>
    data(await platform.grantEntitlement('staff', { tenantId: tenant, feature, origin: 'plan' }));
  const canRead = async () => (await checkOperation(tenant, 'owner', 'readReports')).allowed;
  const tenantView = async (key: Key) =>
    data(await admin.listFeatures(tenant, 'owner')).find((candidate) => candidate.key === key);

  await grant('customers');
  await grant('reports');
  assert.equal(await canRead(), false);
  assert.deepEqual((await tenantView('reports'))?.blockedBy, ['invoices']);
  const { id: entitlementId } = await grant('invoices');
  assert.equal(await canRead(), true);

  const setTenant = async (key: Key, status: 'on' | 'off') =>
    admin.setFeatureStatus(tenant, 'owner', {
      key,
      status,
      expectedVersion: (await tenantView(key))?.version ?? -1,
    });
  data(await setTenant('reports', 'off'));
  data(await setTenant('customers', 'off'));
  assert.equal(code(await setTenant('reports', 'on')), 'PREREQUISITE_REQUIRED');
  data(await setTenant('customers', 'on'));
  data(await setTenant('reports', 'on'));
  assert.equal(await canRead(), true);

  data(await platform.revokeEntitlement('staff', { tenantId: tenant, entitlementId }));
  assert.equal(await canRead(), false);
  await grant('invoices');

  const setRelease = async (key: Key, status: 'on' | 'off') => {
    const release = data(await platform.listPlatformFeatures('staff')).find((candidate) => candidate.key === key);
    return platform.updatePlatformFeature('staff', { key, status, expectedVersion: release?.version ?? -1 });
  };
  data(await setRelease('invoices', 'off'));
  assert.equal(await canRead(), false);
  // The tenant may not know that an unreleased feature exists (MT-14).
  const hidden = await tenantView('reports');
  assert.deepEqual([hidden?.requires, hidden?.blockedBy, hidden?.available], [['customers'], [], false]);
  const { permissions } = data(await admin.myAccess(tenant, 'owner'));
  assert.ok(!('reports' in permissions));

  data(await setRelease('reports', 'off'));
  const refused = await setRelease('reports', 'on');
  assert.equal(code(refused), 'PREREQUISITE_REQUIRED');
  assert.deepEqual(!refused.ok && refused.details, { requires: ['invoices'] });
  data(await setRelease('invoices', 'on'));
  data(await setRelease('reports', 'on'));
  assert.equal(await canRead(), true);
});
