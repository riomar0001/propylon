import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRbac, defineCatalog, defineOperations, type OwnerPolicy, type TenantId } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, RbacSetupError, recoverAdmin, seed } from 'propylon/setup';
import { createFakeClock } from 'propylon/testing';
import { catalog, code, createWorld, data, NOW, operations, STARTER_ROLES } from './helpers.ts';

test('seeding twice changes nothing, and keeps roles that people edited (ST-1)', async () => {
  const { storage, clock, admin, roleId } = await createWorld();
  const edited = { roleId: roleId('Reader'), expectedVersion: 1, permissions: { docs: ['view', 'edit'] } } as const;
  data(await admin.updateRole('root', edited));
  const before = await storage.getRevisions?.({ kind: 'app' });
  const input = { storage, catalog, operations, starterRoles: STARTER_ROLES, clock };
  assert.deepEqual(await seed(input), { createdFeatures: [], createdRoles: [] });
  assert.deepEqual(await storage.getRevisions?.({ kind: 'app' }), before);
  assert.deepEqual(data(await admin.getRole('root', { roleId: roleId('Reader') })).permissions, edited.permissions);
});

test('seeding adds what a new release brings, and sets core features back to on (ST-1, MOD-6)', async () => {
  const { storage, clock, admin } = await createWorld();
  await storage.runAtomicScopeChange({ kind: 'app' }, (tx) => tx.setFeatureStatus('roles', 'off'));
  const nextCatalog = defineCatalog({ docs: { name: 'Docs' }, chat: { name: 'Chat', defaultStatus: 'on' } });
  const nextOperations = defineOperations(nextCatalog, {
    readChat: { access: 'permission', require: { chat: ['view'] } },
  });
  const result = await seed({ storage, catalog: nextCatalog, operations: nextOperations, clock });
  assert.deepEqual(result.createdFeatures, ['chat']);
  assert.equal(code(await admin.listRoles('root')), 'OK');
  const { entries } = data(await admin.readAuditLog('root', { actorId: 'setup', limit: 200 }));
  assert.deepEqual([entries[0]?.actorKind, entries.some((entry) => entry.target.id === 'chat')], ['setup', true]);
});

test('starter roles are checked before anything is saved', async () => {
  const storage = createMemoryAdapter();
  const base = { storage, catalog, operations };
  const refused = async (starterRoles: unknown) =>
    assert.rejects(seed({ ...base, starterRoles: starterRoles as [] }), RbacSetupError);
  await refused([{ name: 'X', permissions: { docs: ['edit'] } }]);
  await refused([{ name: 'X', permissions: { docs: ['view', 'delete'] } }]);
  await refused([{ name: 'X', permissions: { nope: ['view'] } }]);
  await refused([
    { name: 'X', permissions: {}, isDefault: true },
    { name: 'Y', permissions: {}, isDefault: true },
  ]);
  assert.deepEqual(await storage.getRevisions?.({ kind: 'app' }), { scopeRevision: 0, platformRevision: null });
});

test('bootstrapAdmin works once, for one person (ST-2)', async () => {
  const { storage, clock } = await createWorld();
  await bootstrapAdmin({ storage, userId: 'root', signInName: 'root@example.com', clock });
  await assert.rejects(
    bootstrapAdmin({ storage, userId: 'eve', signInName: 'eve@example.com', clock }),
    /recoverAdmin/,
  );
});

test('bootstrapAdmin explains that the setup did not run', async () => {
  await assert.rejects(bootstrapAdmin({ storage: createMemoryAdapter(), userId: 'a', signInName: 'a' }), /setup first/);
});

test('recovery restores a suspended administrator and names the others (ST-7, ST-8)', async () => {
  const { storage, clock, rbac, admin } = await createWorld();
  await storage.runAtomicScopeChange({ kind: 'app' }, (tx) => tx.updateUser('root', { status: 'suspended' }));
  const base = { storage, clock, userId: 'root' };
  await assert.rejects(recoverAdmin(base), /configured owner/);
  await assert.rejects(recoverAdmin({ ...base, configuredOwnerId: 'other' }), /configured owner/);
  assert.deepEqual(await recoverAdmin({ ...base, configuredOwnerId: 'root' }), { notify: ['manager'] });
  clock.advanceBy(30_000);
  assert.equal((await rbac.checkOperation('root', 'status')).allowed, true);
  const { entries } = data(await admin.readAuditLog('root', { operation: 'recover_admin' }));
  assert.equal(entries.length, 1);
});

test('recovery creates a missing account, and with "sole" it leaves one System Admin', async () => {
  for (const [ownerPolicy, rootIsAdmin] of [
    ['none', true],
    ['protected', true],
    ['sole', false],
  ] as [OwnerPolicy, boolean][]) {
    const { storage, clock, admin } = await createWorld({ ownerPolicy });
    const input = { storage, clock, userId: 'new', signInName: 'new', ownerPolicy };
    await recoverAdmin(ownerPolicy === 'none' ? input : { ...input, configuredOwnerId: 'new' });
    clock.advanceBy(30_000);
    assert.equal(data(await admin.myAccess('new')).isSystemAdmin, true, ownerPolicy);
    assert.equal(data(await admin.myAccess('root')).isSystemAdmin, rootIsAdmin, ownerPolicy);
  }
});

test('recovery brings back a platform administrator whose account is suspended', async () => {
  const storage = createMemoryAdapter({ tenancy: 'multi' });
  const clock = createFakeClock(NOW);
  await seed({ storage, catalog, operations, clock });
  await bootstrapAdmin({ storage, userId: 'root', signInName: 'root', clock });
  await storage.runAtomicScopeChange({ kind: 'platform' }, async (tx) =>
    tx.platform?.setAccountStatus('root', 'suspended'),
  );
  const rbac = createRbac({ tenancy: 'multi', catalog, operations, storage, clock });
  assert.equal((await rbac.platform.checkOperation('root', 'viewTenants')).allowed, false);
  await recoverAdmin({ storage, clock, userId: 'root', configuredOwnerId: 'root' });
  clock.advanceBy(30_000);
  assert.equal((await rbac.platform.checkOperation('root', 'viewTenants')).allowed, true);
  assert.equal((await rbac.checkOperation('t' as TenantId, 'root', 'profile')).allowed, false);
});
