import assert from 'node:assert/strict';
import { test } from 'node:test';
import { code, createWorld, data } from './helpers.ts';

const FEB = '2030-02-01T00:00:00.000Z';
const MAR = '2030-03-01T00:00:00.000Z';

test('every administration method checks the permission of its operation (LIB-21)', async () => {
  const { admin, addUser, roleId } = await createWorld();
  await addUser('ann', 'Reader');
  await addUser('bob');
  const reader = roleId('Reader');
  const results = await Promise.all([
    admin.listFeatures('ann'),
    admin.setFeatureStatus('ann', { key: 'docs', status: 'off', expectedVersion: 1 }),
    admin.listRoles('ann'),
    admin.getRole('ann', { roleId: reader }),
    admin.createRole('ann', { name: 'X', permissions: {} }),
    admin.updateRole('ann', { roleId: roleId('Writer'), expectedVersion: 1, permissions: {} }),
    admin.deleteRole('ann', { roleId: roleId('Writer') }),
    admin.assignRole('ann', { userId: 'bob', roleId: reader }),
    admin.changeAssignmentPeriod('ann', { userId: 'bob', roleId: reader, period: {} }),
    admin.revokeRole('ann', { userId: 'bob', roleId: reader }),
    admin.grantPermission('ann', { userId: 'bob', feature: 'docs', action: 'view', reason: 'x' }),
    admin.revokeGrant('ann', { grantId: 'nope' }),
    admin.createUser('ann', { userId: 'eve', signInName: 'eve' }),
    admin.suspendUser('ann', { userId: 'bob' }),
    admin.reactivateUser('ann', { userId: 'bob' }),
    admin.readAuditLog('ann'),
  ]);
  assert.deepEqual(new Set(results.map(code)), new Set(['MISSING_PERMISSIONS']));
  assert.equal(code(await admin.listRoles(null)), 'UNAUTHENTICATED');
  assert.equal(code(await admin.listRoles('ghost')), 'MISSING_PERMISSIONS');
});

test('myAccess returns open features and supported actions only (API-1)', async () => {
  const { admin, addUser } = await createWorld();
  await addUser('ann', 'Tester');
  assert.deepEqual(data(await admin.myAccess('ann')).permissions, {});
  const root = data(await admin.myAccess('root'));
  assert.equal(root.isSystemAdmin, true);
  assert.deepEqual(root.permissions['beta'], ['view']);
  assert.equal(root.permissions['old'], undefined);
});

test('ADM-1 and ADM-2: nobody gives more, or for longer, than they hold', async () => {
  const { admin, addUser, roleId } = await createWorld();
  await addUser('temp', 'Manager', { endsAt: FEB });
  await addUser('ann');
  assert.equal(
    code(await admin.assignRole('manager', { userId: 'ann', roleId: roleId('Mailer') })),
    'MISSING_PERMISSIONS',
  );
  assert.equal(code(await admin.assignRole('temp', { userId: 'ann', roleId: roleId('Reader') })), 'OUTLASTS_GIVER');
  const until = (endsAt: string) => ({ userId: 'ann', roleId: roleId('Reader'), period: { endsAt } });
  assert.equal(code(await admin.assignRole('temp', until(MAR))), 'OUTLASTS_GIVER');
  assert.equal(code(await admin.assignRole('temp', until(FEB))), 'OK');
  assert.equal(
    code(await admin.grantPermission('manager', { userId: 'ann', feature: 'mail', action: 'view', reason: 'help' })),
    'MISSING_PERMISSIONS',
  );
});

test('ADM-3: a temporary holder cannot put a permission into a role or make a role the default', async () => {
  const { admin, addUser, roleId } = await createWorld();
  await addUser('temp', 'Manager', { endsAt: FEB });
  const permissions = { docs: ['view'] } as const;
  assert.equal(code(await admin.createRole('temp', { name: 'New', permissions })), 'OUTLASTS_GIVER');
  assert.equal(
    code(
      await admin.updateRole('temp', { roleId: roleId('Reader'), expectedVersion: 1, permissions, isDefault: true }),
    ),
    'OUTLASTS_GIVER',
  );
});

test('ADM-4 and ADM-6: only a System Admin gives the system role or touches a System Admin', async () => {
  const { admin, addUser, roleId } = await createWorld();
  const systemRole = roleId('System Admin');
  await addUser('ann');
  await addUser('second', 'System Admin');
  data(await admin.assignRole('root', { userId: 'second', roleId: roleId('Reader') }));
  for (const attempt of [
    admin.assignRole('manager', { userId: 'ann', roleId: systemRole }),
    admin.revokeRole('manager', { userId: 'second', roleId: roleId('Reader') }),
    admin.revokeRole('manager', { userId: 'second', roleId: systemRole }),
    admin.suspendUser('manager', { userId: 'second' }),
  ]) {
    assert.equal(code(await attempt), 'SYSTEM_ROLE_RESTRICTED');
  }
});

test('ADM-5: an unsupported permission cannot be added', async () => {
  const { admin } = await createWorld();
  assert.equal(
    code(await admin.createRole('root', { name: 'New', permissions: { mail: ['view', 'delete'] } })),
    'INVALID_PERMISSIONS',
  );
  assert.equal(
    code(await admin.grantPermission('root', { userId: 'manager', feature: 'mail', action: 'delete', reason: 'x' })),
    'INVALID_PERMISSIONS',
  );
});

test('ADM-7: with strict removal a lower role cannot strip or suspend a higher one, with open it can', async () => {
  for (const removalPolicy of ['strict', 'open'] as const) {
    const { admin, addUser, roleId } = await createWorld({ removalPolicy });
    const expected = removalPolicy === 'strict' ? 'MISSING_PERMISSIONS' : 'OK';
    await addUser('ann', 'Mailer');
    await addUser('bob', 'Mailer');
    await addUser('cat', 'Mailer', { endsAt: MAR });
    data(await admin.grantPermission('root', { userId: 'cat', feature: 'mail', action: 'view', reason: 'x' }));
    const mailer = roleId('Mailer');
    assert.equal(code(await admin.revokeRole('manager', { userId: 'ann', roleId: mailer })), expected);
    assert.equal(code(await admin.suspendUser('manager', { userId: 'bob' })), expected);
    const shorter = { userId: 'cat', roleId: mailer, period: { endsAt: FEB } };
    assert.equal(code(await admin.changeAssignmentPeriod('manager', shorter)), expected);
    const smaller = { roleId: mailer, expectedVersion: 1, permissions: {} };
    assert.equal(code(await admin.updateRole('manager', smaller)), expected);
  }
});

test('ADM-7: strict removal also protects a role that starts later', async () => {
  const { admin, addUser, roleId } = await createWorld();
  await addUser('ann', 'Mailer', { startsAt: FEB });
  assert.equal(
    code(await admin.revokeRole('manager', { userId: 'ann', roleId: roleId('Mailer') })),
    'MISSING_PERMISSIONS',
  );
});

test('ADM-7: removing a role is allowed when the target keeps the same access elsewhere', async () => {
  const { admin, addUser, roleId } = await createWorld();
  await addUser('ann', 'Mailer');
  const copy = data(await admin.createRole('root', { name: 'Mail copy', permissions: { mail: ['view', 'edit'] } }));
  data(await admin.assignRole('root', { userId: 'ann', roleId: copy.id }));
  assert.equal(code(await admin.revokeRole('manager', { userId: 'ann', roleId: roleId('Mailer') })), 'OK');
});

test('ADM-8: a role that people hold, or will hold, and the default role cannot be deleted', async () => {
  const { admin, addUser, roleId, clock } = await createWorld();
  await addUser('ann', 'Reader', { startsAt: FEB, endsAt: MAR });
  assert.equal(code(await admin.deleteRole('root', { roleId: roleId('Reader') })), 'ROLE_IN_USE');
  clock.set(MAR);
  assert.equal(code(await admin.deleteRole('root', { roleId: roleId('Reader') })), 'OK');
  assert.equal(code(await admin.deleteRole('root', { roleId: roleId('Reader') })), 'NOT_FOUND');
  assert.equal(code(await admin.deleteRole('root', { roleId: roleId('System Admin') })), 'SYSTEM_ROLE_READ_ONLY');

  const fallback = data(await admin.createRole('root', { name: 'Basic', permissions: {}, isDefault: true }));
  assert.equal(code(await admin.deleteRole('root', { roleId: fallback.id })), 'DEFAULT_ROLE');
});

test('ADM-10: nobody changes their own access or a role they hold', async () => {
  const { admin, roleId } = await createWorld();
  const manager = roleId('Manager');
  assert.equal(
    code(await admin.assignRole('manager', { userId: 'manager', roleId: roleId('Reader') })),
    'SELF_MODIFICATION',
  );
  assert.equal(code(await admin.revokeRole('manager', { userId: 'manager', roleId: manager })), 'SELF_MODIFICATION');
  assert.equal(
    code(
      await admin.changeAssignmentPeriod('manager', { userId: 'manager', roleId: manager, period: { endsAt: FEB } }),
    ),
    'SELF_MODIFICATION',
  );
  assert.equal(
    code(await admin.grantPermission('manager', { userId: 'manager', feature: 'docs', action: 'view', reason: 'x' })),
    'SELF_MODIFICATION',
  );
  assert.equal(code(await admin.suspendUser('manager', { userId: 'manager' })), 'SELF_MODIFICATION');
  assert.equal(
    code(await admin.updateRole('manager', { roleId: manager, expectedVersion: 1, permissions: {} })),
    'OWN_ROLE',
  );
  assert.equal(code(await admin.deleteRole('manager', { roleId: manager })), 'OWN_ROLE');
});

test('ADM-11: the last permanent administrator cannot be revoked, shortened or suspended', async () => {
  const { admin, addUser, roleId } = await createWorld({ ownerPolicy: 'none' });
  await addUser('temp', 'System Admin', { endsAt: MAR });
  const target = { userId: 'root', roleId: roleId('System Admin') };
  assert.equal(code(await admin.revokeRole('temp', target)), 'LAST_ADMIN');
  assert.equal(code(await admin.changeAssignmentPeriod('temp', { ...target, period: { endsAt: FEB } })), 'LAST_ADMIN');
  assert.equal(code(await admin.suspendUser('temp', { userId: 'root' })), 'LAST_ADMIN');

  await addUser('second', 'System Admin');
  data(await admin.suspendUser('root', { userId: 'second' }));
  assert.equal(code(await admin.revokeRole('temp', target)), 'LAST_ADMIN', 'a suspended administrator does not count');
  data(await admin.reactivateUser('root', { userId: 'second' }));
  assert.equal(code(await admin.revokeRole('temp', target)), 'OK');
});

test('ADM-12: protected keeps the owner, sole allows no other System Admin', async () => {
  const world = await createWorld();
  await world.addUser('second', 'System Admin');
  const target = { userId: 'root', roleId: world.roleId('System Admin') };
  assert.equal(code(await world.admin.revokeRole('second', target)), 'OWNER_PROTECTED');
  assert.equal(code(await world.admin.suspendUser('second', { userId: 'root' })), 'OWNER_PROTECTED');
  assert.equal(
    code(await world.admin.changeAssignmentPeriod('second', { ...target, period: { endsAt: FEB } })),
    'OWNER_PROTECTED',
  );

  const sole = await createWorld({ ownerPolicy: 'sole' });
  await sole.addUser('ann');
  assert.equal(
    code(await sole.admin.assignRole('root', { userId: 'ann', roleId: sole.roleId('System Admin') })),
    'OWNER_PROTECTED',
  );
});

test('ADM-12: the owner changes only when the owner starts and the new owner accepts', async () => {
  const { admin, addUser, roleId } = await createWorld({ ownerPolicy: 'sole' });
  await addUser('ann', 'Reader');
  await addUser('bob');
  assert.equal(code(await admin.startOwnerTransfer('manager', { userId: 'ann' })), 'OWNER_PROTECTED');
  assert.equal(code(await admin.acceptOwnerTransfer('ann')), 'NOT_FOUND');
  data(await admin.startOwnerTransfer('root', { userId: 'ann' }));
  assert.equal(code(await admin.acceptOwnerTransfer('bob')), 'NOT_FOUND');
  data(await admin.acceptOwnerTransfer('ann'));
  assert.equal(data(await admin.myAccess('ann')).isSystemAdmin, true);
  assert.equal(data(await admin.myAccess('root')).isSystemAdmin, false);
  assert.equal(code(await admin.acceptOwnerTransfer('ann')), 'NOT_FOUND');
  assert.equal(code(await admin.revokeRole('ann', { userId: 'root', roleId: roleId('System Admin') })), 'OK');
});

test('ADM-13: an actor who is not a System Admin cannot widen a feature to gain access', async () => {
  const { admin, addUser, roleId } = await createWorld();
  const version = async (key: string) =>
    data(await admin.listFeatures('root')).find((f) => f.key === key)?.version ?? -1;
  data(await admin.assignRole('root', { userId: 'manager', roleId: roleId('Tester'), period: { startsAt: FEB } }));
  const widen = async (key: 'beta' | 'old') =>
    code(await admin.setFeatureStatus('manager', { key, status: 'on', expectedVersion: await version(key) }));
  assert.equal(await widen('beta'), 'SYSTEM_ROLE_RESTRICTED');
  assert.equal(await widen('old'), 'OK');
  await addUser('ann', 'Tester');
  data(await admin.setFeatureStatus('root', { key: 'beta', status: 'on', expectedVersion: await version('beta') }));
  assert.deepEqual(data(await admin.myAccess('ann')).permissions, { beta: ['view'] });
});

test('MOD-6: a core feature stays on, and an old form is refused', async () => {
  const { admin } = await createWorld();
  assert.equal(
    code(await admin.setFeatureStatus('root', { key: 'roles', status: 'off', expectedVersion: 1 })),
    'CORE_FEATURE_LOCKED',
  );
  // @ts-expect-error unknown feature
  const unknown = await admin.setFeatureStatus('root', { key: 'nope', status: 'off', expectedVersion: 1 });
  assert.equal(code(unknown), 'NOT_FOUND');
  assert.equal(
    code(await admin.setFeatureStatus('root', { key: 'docs', status: 'off', expectedVersion: 9 })),
    'VERSION_CONFLICT',
  );
  assert.equal(
    code(await admin.setFeatureStatus('root', { key: 'docs', status: 'maybe' as 'on', expectedVersion: 1 })),
    'INVALID_INPUT',
  );
});

test('updateRole needs permissions and the current version, and writes only given fields (API-3, STO-5, STO-6)', async () => {
  const { admin, roleId } = await createWorld();
  const id = roleId('Reader');
  const noPermissions = { roleId: id, expectedVersion: 1, name: 'X' } as unknown as Parameters<
    typeof admin.updateRole
  >[1];
  assert.equal(code(await admin.updateRole('root', noPermissions)), 'INVALID_PERMISSIONS');
  const permissions = { docs: ['view'] } as const;
  const renamed = data(await admin.updateRole('root', { roleId: id, expectedVersion: 1, name: 'Viewer', permissions }));
  assert.equal(renamed.version, 2);
  const old = await admin.updateRole('root', { roleId: id, expectedVersion: 1, permissions: {} });
  assert.equal(code(old), 'VERSION_CONFLICT');
  assert.deepEqual(data(await admin.getRole('root', { roleId: id })).permissions, permissions);
  assert.equal(
    code(await admin.updateRole('root', { roleId: id, expectedVersion: 2, name: 'WRITER', permissions })),
    'ALREADY_EXISTS',
  );
  assert.equal(
    code(await admin.updateRole('root', { roleId: roleId('System Admin'), expectedVersion: 1, permissions })),
    'SYSTEM_ROLE_READ_ONLY',
  );
  const extra = { roleId: id, expectedVersion: 2, permissions, isSystem: true } as Parameters<
    typeof admin.updateRole
  >[1];
  assert.equal(code(await admin.updateRole('root', extra)), 'INVALID_INPUT');
});

test('saved permissions that the app does not check are listed apart and kept until removed (API-2, UI-6)', async () => {
  const { admin, storage, roleId } = await createWorld();
  const id = roleId('Mailer');
  const saved = { mail: ['view', 'edit', 'delete'], gone: ['view'] };
  await storage.runAtomicScopeChange({ kind: 'app' }, (tx) => tx.updateRole(id, { permissions: saved }));

  const role = data(await admin.getRole('root', { roleId: id }));
  assert.deepEqual(role.permissions, { mail: ['view', 'edit'] });
  assert.deepEqual(role.unusedPermissions, { gone: ['view'], mail: ['delete'] });

  const kept = data(
    await admin.updateRole('root', { roleId: id, expectedVersion: role.version, permissions: { mail: ['view'] } }),
  );
  assert.deepEqual(kept.unusedPermissions, { gone: ['view'], mail: ['delete'] });
  const cleared = data(
    await admin.updateRole('root', {
      roleId: id,
      expectedVersion: kept.version,
      permissions: { mail: ['view'] },
      removeUnused: true,
    }),
  );
  assert.deepEqual(cleared.unusedPermissions, {});
});

test('assignRole and revokeRole are safe to repeat, and an ended assignment is replaced (API-5, STO-1)', async () => {
  const { admin, addUser, roleId, clock, storage } = await createWorld();
  await addUser('ann');
  const input = { userId: 'ann', roleId: roleId('Reader'), period: { endsAt: FEB } };
  const first = data(await admin.assignRole('root', input));
  assert.deepEqual(data(await admin.assignRole('root', input)), first);
  assert.equal(code(await admin.assignRole('root', { ...input, period: { endsAt: MAR } })), 'ALREADY_EXISTS');
  clock.set(FEB);
  const second = data(await admin.assignRole('root', { ...input, period: { endsAt: MAR } }));
  assert.notEqual(second.id, first.id);

  data(await admin.revokeRole('root', { userId: 'ann', roleId: input.roleId }));
  const entries = async () => (await storage.readAuditLog({ kind: 'app' }, { limit: 200 })).length;
  const before = await entries();
  data(await admin.revokeRole('root', { userId: 'ann', roleId: input.roleId }));
  assert.equal(await entries(), before);
});

test('changeAssignmentPeriod checks giving when longer and removing when shorter', async () => {
  const { admin, addUser, roleId } = await createWorld();
  await addUser('temp', 'Manager', { endsAt: FEB });
  await addUser('ann', 'Reader', { endsAt: '2030-01-20T00:00:00Z' });
  const change = (endsAt?: string) =>
    admin.changeAssignmentPeriod('temp', { userId: 'ann', roleId: roleId('Reader'), period: endsAt ? { endsAt } : {} });
  assert.equal(code(await change()), 'OUTLASTS_GIVER');
  assert.equal(code(await change(MAR)), 'OUTLASTS_GIVER');
  assert.equal(code(await change(FEB)), 'OK');
  assert.equal(code(await change('2030-01-16T00:00:00Z')), 'OK');
  assert.equal(code(await change('2030-01-01T00:00:00Z')), 'INVALID_PERIOD');
  assert.equal(
    code(await admin.changeAssignmentPeriod('root', { userId: 'ann', roleId: roleId('Writer'), period: {} })),
    'NOT_FOUND',
  );
});

test('grants need a reason, and revoking one is safe to repeat (MOD-19, API-5)', async () => {
  const { admin, addUser, rbac } = await createWorld();
  await addUser('ann', 'Reader');
  const grant = { userId: 'ann', feature: 'docs', action: 'edit' } as const;
  assert.equal(code(await admin.grantPermission('manager', { ...grant, reason: ' ' })), 'INVALID_INPUT');
  const { id } = data(await admin.grantPermission('manager', { ...grant, reason: 'Covers for Bob' }));
  assert.equal(data(await admin.grantPermission('manager', { ...grant, reason: 'Covers for Bob' })).id, id);
  assert.deepEqual(await rbac.checkOperation('ann', 'editDoc'), { allowed: true });
  assert.equal(code(await admin.revokeGrant('manager', { grantId: id })), 'OK');
  assert.equal(code(await admin.revokeGrant('manager', { grantId: id })), 'OK');
  assert.equal(code(await admin.revokeGrant('manager', { grantId: 'nope' })), 'NOT_FOUND');
  assert.equal((await rbac.checkOperation('ann', 'editDoc')).allowed, false);
});

test('reactivating counts the complete access of the target, also what starts later', async () => {
  const { admin, addUser, roleId } = await createWorld();
  await addUser('ann', 'Reader');
  data(await admin.assignRole('root', { userId: 'ann', roleId: roleId('Mailer'), period: { startsAt: FEB } }));
  data(await admin.suspendUser('root', { userId: 'ann' }));
  assert.equal(code(await admin.reactivateUser('manager', { userId: 'ann' })), 'MISSING_PERMISSIONS');
  assert.equal(code(await admin.reactivateUser('root', { userId: 'ann' })), 'OK');
});

test('suspending returns the live access that the person gave, for review', async () => {
  const { admin, addUser, roleId } = await createWorld();
  await addUser('ann');
  const given = data(await admin.assignRole('manager', { userId: 'ann', roleId: roleId('Reader') }));
  const { givenAccess } = data(await admin.suspendUser('root', { userId: 'manager' }));
  assert.deepEqual(
    givenAccess.assignments.map((assignment) => assignment.id),
    [given.id],
  );
});

test('createUser with a role passes the same guards as assignRole (API-6)', async () => {
  const { admin, roleId } = await createWorld();
  const { id } = data(await admin.createRole('root', { name: 'HR', permissions: { users: ['view', 'create'] } }));
  data(await admin.createUser('root', { userId: 'hr', signInName: 'hr', roleId: id }));
  assert.equal(code(await admin.createUser('hr', { userId: 'a', signInName: 'a' })), 'OK');
  assert.equal(
    code(await admin.createUser('hr', { userId: 'b', signInName: 'b', roleId: roleId('Reader') })),
    'MISSING_PERMISSIONS',
  );
  assert.equal(
    code(await admin.createUser('manager', { userId: 'b', signInName: 'b', roleId: roleId('Mailer') })),
    'MISSING_PERMISSIONS',
  );
  assert.equal(code(await admin.createUser('manager', { userId: 'a', signInName: 'other' })), 'ALREADY_EXISTS');
  assert.equal(code(await admin.createUser('manager', { userId: 'c', signInName: 'A' })), 'ALREADY_EXISTS');
});

test('the default role is given once and never again after an administrator removed it (ST-4, ST-5)', async () => {
  const { admin, storage, addUser } = await createWorld();
  const basic = data(
    await admin.createRole('root', { name: 'Basic', permissions: { docs: ['view'] }, isDefault: true }),
  );
  await addUser('ann');
  const roles = async (userId: string) => data(await admin.myAccess(userId)).roles.map((role) => role.name);
  assert.deepEqual(await roles('ann'), ['Basic']);
  data(await admin.revokeRole('root', { userId: 'ann', roleId: basic.id }));
  data(await admin.ensureDefaultRole('ann'));
  assert.deepEqual(await roles('ann'), []);

  await storage.runAtomicScopeChange({ kind: 'app' }, (tx) =>
    tx.insertUser({ id: 'bob', signInName: 'bob', status: 'active', version: 1, defaultRolePending: true }),
  );
  data(await admin.ensureDefaultRole('bob'));
  assert.deepEqual(await roles('bob'), ['Basic']);
});

test('a new default role replaces the old one, with an audit entry for both (ADM-14)', async () => {
  const { admin } = await createWorld();
  const first = data(await admin.createRole('root', { name: 'One', permissions: {}, isDefault: true }));
  data(await admin.createRole('root', { name: 'Two', permissions: {}, isDefault: true }));
  assert.equal(data(await admin.getRole('root', { roleId: first.id })).isDefault, false);
  const log = data(await admin.readAuditLog('root', { targetId: first.id }));
  assert.deepEqual(
    log.entries.map((entry) => entry.operation),
    ['clear_default_role', 'create_role'],
  );
});

test('every change writes one structured entry, and a failed audit write saves nothing (ADM-14, ADM-15)', async () => {
  const { admin, addUser, roleId, storage, errors } = await createWorld();
  await addUser('ann');
  data(
    await admin.assignRole(
      { actorId: 'root', requestId: 'req-1' },
      { userId: 'ann', roleId: roleId('Reader'), reason: 'New hire' },
    ),
  );
  const [entry] = data(await admin.readAuditLog('root', { limit: 1 })).entries;
  assert.ok(entry);
  assert.equal(entry.operation, 'assign_role');
  assert.equal(entry.actorId, 'root');
  assert.equal(entry.actorKind, 'user');
  assert.equal(entry.requestId, 'req-1');
  assert.equal(entry.reason, 'New hire');
  assert.equal(entry.at, '2030-01-15T12:00:00.000Z');
  assert.deepEqual(entry.target, { type: 'user', id: 'ann' });

  storage.faults.crashAfterWrites(1);
  const failed = await admin.revokeRole('root', { userId: 'ann', roleId: roleId('Reader') });
  assert.equal(code(failed), 'INTERNAL_ERROR');
  assert.equal(failed.ok ? null : failed.details, undefined);
  assert.equal(errors.length, 1);
  assert.equal(data(await admin.myAccess('ann')).roles.length, 1);
});

test('the audit log pages from new to old', async () => {
  const { admin } = await createWorld();
  const first = data(await admin.readAuditLog('root', { limit: 2 }));
  assert.equal(first.entries.length, 2);
  assert.ok(first.nextBeforeSequence !== null);
  const rest = data(await admin.readAuditLog('root', { limit: 200, beforeSequence: first.nextBeforeSequence }));
  assert.equal(rest.nextBeforeSequence, null);
  assert.ok(rest.entries.every((entry) => entry.sequence < (first.entries[1]?.sequence ?? 0)));
  assert.equal(code(await admin.readAuditLog('root', { limit: 0 })), 'INVALID_INPUT');
});

test('a stop between two writes never leaves more access than before (STO-4)', async () => {
  for (let writes = 0; writes < 6; writes += 1) {
    const { admin, addUser, roleId, storage, clock, rbac } = await createWorld();
    await addUser('ann', 'Reader', { endsAt: FEB });
    clock.set(FEB);
    storage.faults.crashAfterWrites(writes, { persistPartial: true });
    const result = await admin.assignRole('root', { userId: 'ann', roleId: roleId('Reader') });
    const decision = await rbac.checkOperation('ann', 'readDoc');
    assert.ok(result.ok || writes >= 2 || !decision.allowed, `after ${writes} writes`);

    const transfer = await createWorld({ ownerPolicy: 'sole' });
    await transfer.addUser('ann');
    data(await transfer.admin.startOwnerTransfer('root', { userId: 'ann' }));
    transfer.storage.faults.crashAfterWrites(writes, { persistPartial: true });
    await transfer.admin.acceptOwnerTransfer('ann');
    const admins = [
      data(await transfer.admin.myAccess('ann')).isSystemAdmin,
      data(await transfer.admin.myAccess('root')).isSystemAdmin,
    ].filter(Boolean);
    assert.ok(admins.length <= 1, `two sole owners after ${writes} writes`);
  }
});

test('too many conflicts return CONFLICT, and a few are retried (LIB-29)', async () => {
  const { admin, storage } = await createWorld();
  storage.faults.conflictNext(2);
  assert.equal(code(await admin.createRole('root', { name: 'A', permissions: {} })), 'OK');
  storage.faults.conflictNext(3);
  assert.equal(code(await admin.createRole('root', { name: 'B', permissions: {} })), 'CONFLICT');
});

test('a job records who started it, and the guards apply to that person (DEC-11)', async () => {
  const { admin, rbac, addUser, roleId } = await createWorld();
  await addUser('ann');
  const job = rbac.asJob({ actorId: 'worker', onBehalfOf: 'manager' });
  assert.equal(
    code(await admin.assignRole(job.actor, { userId: 'ann', roleId: roleId('Mailer') })),
    'MISSING_PERMISSIONS',
  );
  assert.equal(
    code(await admin.assignRole(job.actor, { userId: 'manager', roleId: roleId('Reader') })),
    'SELF_MODIFICATION',
  );
  data(await admin.assignRole(job.actor, { userId: 'ann', roleId: roleId('Reader') }));
  const [entry] = data(await admin.readAuditLog('root', { limit: 1 })).entries;
  assert.deepEqual([entry?.actorId, entry?.actorKind, entry?.onBehalfOf], ['worker', 'job', 'manager']);
});

test('text that is not well-formed Unicode is refused, because a database cannot store it', async () => {
  const { admin } = await createWorld();
  for (const broken of ['\ud800', 'a\udc00b']) {
    assert.equal(code(await admin.createRole('root', { name: broken, permissions: {} })), 'INVALID_INPUT');
    const role = { name: 'Fine', permissions: {}, description: broken };
    assert.equal(code(await admin.createRole('root', role)), 'INVALID_INPUT');
  }
  assert.equal(code(await admin.createRole('root', { name: 'Team 🎉', permissions: {} })), 'OK');
});
