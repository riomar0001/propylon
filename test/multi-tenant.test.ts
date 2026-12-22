import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRbac, parseTenantId, type SupportAccess, type TenantId } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';
import { createFakeClock } from 'propylon/testing';
import { catalog, code, data, NOW, operations, STARTER_ROLES } from './helpers.ts';

const HOUR = 3_600_000;
const at = (ms: number) => new Date(Date.parse(NOW) + ms).toISOString();
const tenant = (id: string): TenantId => data(parseTenantId(id));
const A = tenant('a');
const B = tenant('b');

async function createMultiWorld(supportAccess?: SupportAccess) {
  const storage = createMemoryAdapter({ tenancy: 'multi' });
  const clock = createFakeClock(NOW);
  const errors: unknown[] = [];
  await seed({
    storage,
    catalog,
    operations,
    clock,
    starterRoles: [
      { name: 'Support', permissions: { 'support-access': ['view', 'create'] } },
      { name: 'Operations', permissions: { tenants: ['view', 'edit'] } },
    ],
  });
  await bootstrapAdmin({ storage, userId: 'platform-root', signInName: 'platform-root', clock });
  const rbac = createRbac({
    tenancy: 'multi',
    catalog,
    operations,
    storage,
    clock,
    onError: (error) => errors.push(error),
    ...(supportAccess === undefined ? {} : { supportAccess }),
  });
  const { platform } = rbac;
  for (const id of [A, B]) {
    data(
      await platform.createTenant('platform-root', {
        tenantId: id,
        name: `Tenant ${id}`,
        admin: { userId: `admin-${id}`, signInName: `admin-${id}@example.com` },
        starterRoles: STARTER_ROLES,
      }),
    );
    for (const feature of ['docs', 'mail', 'beta'] as const) {
      data(await platform.grantEntitlement('platform-root', { tenantId: id, feature, origin: 'plan' }));
    }
  }
  const staffRoles = data(await platform.admin.listRoles('platform-root'));
  const addStaff = async (userId: string, role: string) =>
    data(
      await platform.admin.createUser('platform-root', {
        userId,
        signInName: userId,
        roleId: staffRoles.find((candidate) => candidate.name === role)?.id ?? '',
      }),
    );
  await addStaff('helper', 'Support');
  const roleId = async (id: TenantId, name: string) => {
    const role = data(await rbac.admin.listRoles(id, `admin-${id}`)).find((candidate) => candidate.name === name);
    assert.ok(role);
    return role.id;
  };
  const addMember = async (id: TenantId, userId: string, role?: string) =>
    data(
      await rbac.admin.createUser(id, `admin-${id}`, {
        userId,
        signInName: `${userId}@example.com`,
        ...(role === undefined ? {} : { roleId: await roleId(id, role) }),
      }),
    );
  return { storage, clock, errors, rbac, platform, roleId, addMember, addStaff };
}

test('a tenant ID is required by the compiler and at runtime (LIB-5, MT-4)', async () => {
  const { rbac, errors } = await createMultiWorld();
  // @ts-expect-error a raw string is not a parsed tenant ID
  await rbac.checkOperation('a', 'admin-a', 'readDoc');
  const decision = await rbac.checkOperation('' as TenantId, 'admin-a', 'readDoc');
  assert.equal(decision.allowed ? null : decision.code, 'INTERNAL_ERROR');
  assert.equal(code(await rbac.admin.listRoles(undefined as unknown as TenantId, 'admin-a')), 'INTERNAL_ERROR');
  assert.equal(errors.length, 2);
});

test('the same person has different access in two tenants (MT-28)', async () => {
  const { rbac, addMember } = await createMultiWorld();
  await addMember(A, 'ann', 'Writer');
  await addMember(B, 'ann', 'Reader');
  assert.equal((await rbac.checkOperation(A, 'ann', 'editDoc')).allowed, true);
  assert.equal((await rbac.checkOperation(B, 'ann', 'editDoc')).allowed, false);
  assert.equal((await rbac.checkOperation(B, 'ann', 'readDoc')).allowed, true);
});

test('a stranger cannot tell a tenant that exists from one that does not (MT-6)', async () => {
  const { rbac } = await createMultiWorld();
  const real = await rbac.checkOperation(B, 'admin-a', 'readDoc');
  assert.deepEqual(await rbac.checkOperation(tenant('ghost'), 'admin-a', 'readDoc'), real);
  assert.deepEqual(real, { allowed: false, code: 'MISSING_PERMISSIONS', httpStatus: 403 });
  assert.deepEqual(await rbac.admin.listRoles(tenant('ghost'), 'admin-a'), await rbac.admin.listRoles(B, 'admin-a'));
});

test('a record of another tenant is NOT_FOUND (MT-5, MT-6)', async () => {
  const { rbac, roleId, addMember } = await createMultiWorld();
  const { admin } = rbac;
  await addMember(A, 'ann');
  await addMember(B, 'bob');
  const foreign = await roleId(B, 'Reader');
  const grant = data(
    await admin.grantPermission(B, 'admin-b', { userId: 'bob', feature: 'docs', action: 'view', reason: 'x' }),
  );
  const results = [
    await admin.getRole(A, 'admin-a', { roleId: foreign }),
    await admin.updateRole(A, 'admin-a', { roleId: foreign, expectedVersion: 1, permissions: {} }),
    await admin.deleteRole(A, 'admin-a', { roleId: foreign }),
    await admin.assignRole(A, 'admin-a', { userId: 'ann', roleId: foreign }),
    await admin.assignRole(A, 'admin-a', { userId: 'bob', roleId: await roleId(A, 'Reader') }),
    await admin.revokeGrant(A, 'admin-a', { grantId: grant.id }),
    await admin.suspendUser(A, 'admin-a', { userId: 'bob' }),
  ];
  assert.deepEqual(
    results.map(code),
    results.map(() => 'NOT_FOUND'),
  );
  const log = JSON.stringify(data(await admin.readAuditLog(A, 'admin-a', { limit: 200 })));
  assert.ok(!log.includes('bob'));
});

test('an entitlement gates a feature by its period, and permissions stay (MT-13)', async () => {
  const { rbac, platform, addMember, clock } = await createMultiWorld();
  await addMember(A, 'ann', 'Reader');
  const [docs] = data(await platform.listEntitlements('platform-root', { tenantId: A })).filter(
    (entitlement) => entitlement.featureKey === 'docs',
  );
  assert.ok(docs);
  data(await platform.revokeEntitlement('platform-root', { tenantId: A, entitlementId: docs.id }));
  assert.equal((await rbac.checkOperation(A, 'ann', 'readDoc')).allowed, false);
  data(
    await platform.grantEntitlement('platform-root', {
      tenantId: A,
      feature: 'docs',
      origin: 'trial',
      period: { endsAt: at(HOUR) },
    }),
  );
  assert.equal((await rbac.checkOperation(A, 'ann', 'readDoc')).allowed, true);
  clock.set(at(HOUR));
  assert.equal((await rbac.checkOperation(A, 'ann', 'readDoc')).allowed, false, 'also inside a cached snapshot');
});

test('a denial does not name a feature that the platform has not released to the tenant (API-8)', async () => {
  const { rbac, addMember } = await createMultiWorld();
  await addMember(A, 'ann');
  assert.deepEqual(await rbac.checkOperation(A, 'ann', 'readOld'), {
    allowed: false,
    code: 'MISSING_PERMISSIONS',
    httpStatus: 403,
  });
  const keys = data(await rbac.admin.listFeatures(A, 'admin-a')).map((feature) => feature.key);
  assert.ok(keys.includes('docs') && !keys.includes('old') && !keys.includes('beta'));
  assert.equal(
    code(await rbac.admin.setFeatureStatus(A, 'admin-a', { key: 'old', status: 'on', expectedVersion: 0 })),
    'NOT_FOUND',
  );
});

test('an administration error does not name such a feature either (API-8)', async () => {
  const { rbac, addMember, roleId, storage } = await createMultiWorld();
  await addMember(A, 'boss', 'Manager');
  await addMember(A, 'ann');
  const mixed = { docs: ['view', 'edit'], mail: ['view'], beta: ['view'] };
  const id = await roleId(A, 'Mailer');
  await storage.runAtomicScopeChange({ kind: 'tenant', tenantId: A }, (tx) =>
    tx.updateRole(id, { permissions: mixed }),
  );
  const result = await rbac.admin.assignRole(A, 'boss', { userId: 'ann', roleId: id });
  assert.equal(code(result), 'MISSING_PERMISSIONS');
  assert.deepEqual(result.ok ? null : result.details, { missing: { mail: ['view'] } });
});

test('platform status, preview tenants and the tenant status combine (MT-11, MT-12)', async () => {
  const { rbac, platform } = await createMultiWorld();
  const beta = async () => {
    const feature = data(await platform.listPlatformFeatures('platform-root')).find((f) => f.key === 'beta');
    assert.ok(feature);
    return feature;
  };
  assert.equal((await rbac.checkOperation(A, 'admin-a', 'readBeta')).allowed, false);
  data(
    await platform.updatePlatformFeature('platform-root', {
      key: 'beta',
      expectedVersion: (await beta()).version,
      previewTenants: [A],
    }),
  );
  assert.equal((await rbac.checkOperation(A, 'admin-a', 'readBeta')).allowed, true);
  assert.equal((await rbac.checkOperation(B, 'admin-b', 'readBeta')).allowed, false);
  assert.equal(
    code(await platform.updatePlatformFeature('platform-root', { key: 'beta', expectedVersion: 1, status: 'on' })),
    'VERSION_CONFLICT',
  );
  assert.equal(
    code(await platform.updatePlatformFeature('platform-root', { key: 'roles', expectedVersion: 1, status: 'off' })),
    'CORE_FEATURE_LOCKED',
  );
  for (const attempt of [
    platform.updatePlatformFeature('admin-a', { key: 'beta', expectedVersion: 2, status: 'on' }),
    platform.grantEntitlement('admin-a', { tenantId: A, feature: 'old', origin: 'plan' }),
    platform.setTenantStatus('admin-a', { tenantId: A, status: 'active' }),
    platform.createTenant('admin-a', { tenantId: tenant('c'), name: 'C', admin: { userId: 'x', signInName: 'x' } }),
  ]) {
    assert.equal(code(await attempt), 'MISSING_PERMISSIONS');
  }
});

test('a suspended tenant or account has no access anywhere (MT-17, MT-19)', async () => {
  const { rbac, platform, addMember } = await createMultiWorld();
  await addMember(A, 'ann', 'Reader');
  await addMember(B, 'ann', 'Reader');
  data(await platform.setTenantStatus('platform-root', { tenantId: A, status: 'suspended', reason: 'unpaid' }));
  assert.equal((await rbac.checkOperation(A, 'admin-a', 'readDoc')).allowed, false);
  assert.equal(code(await rbac.admin.listRoles(A, 'admin-a')), 'MISSING_PERMISSIONS');
  assert.equal((await rbac.checkOperation(B, 'ann', 'readDoc')).allowed, true);
  data(await platform.setTenantStatus('platform-root', { tenantId: A, status: 'active' }));
  assert.equal((await rbac.checkOperation(A, 'ann', 'readDoc')).allowed, true);

  data(await platform.suspendAccount('platform-root', { userId: 'ann' }));
  for (const id of [A, B]) {
    const decision = await rbac.checkOperation(id, 'ann', 'readDoc');
    assert.equal(decision.allowed ? null : decision.code, 'ACCOUNT_SUSPENDED');
  }
  data(await platform.reactivateAccount('platform-root', { userId: 'ann' }));
  assert.equal((await rbac.checkOperation(A, 'ann', 'readDoc')).allowed, true);

  data(await platform.setTenantStatus('platform-root', { tenantId: B, status: 'closed' }));
  assert.equal(
    code(await platform.setTenantStatus('platform-root', { tenantId: B, status: 'active' })),
    'INVALID_INPUT',
  );
});

test('suspending the account of platform staff passes the guards of the platform scope', async () => {
  const { platform, addStaff } = await createMultiWorld();
  const { id } = data(
    await platform.admin.createRole('platform-root', { name: 'Accounts', permissions: { users: ['view', 'edit'] } }),
  );
  data(await platform.admin.createUser('platform-root', { userId: 'desk', signInName: 'desk', roleId: id }));
  await addStaff('ops', 'Operations');
  assert.equal(code(await platform.suspendAccount('desk', { userId: 'platform-root' })), 'SYSTEM_ROLE_RESTRICTED');
  assert.equal(code(await platform.suspendAccount('desk', { userId: 'ops' })), 'MISSING_PERMISSIONS');
  assert.equal(code(await platform.suspendAccount('desk', { userId: 'admin-a' })), 'OK');
  assert.equal(code(await platform.suspendAccount('desk', { userId: 'nobody' })), 'NOT_FOUND');
});

test('platform changes for one tenant are in both logs (MT-32)', async () => {
  const { rbac, platform } = await createMultiWorld();
  const find = (entries: readonly { operation: string; actorId: string; actorKind: string }[]) =>
    entries.filter((entry) => entry.operation === 'grant_entitlement').map((e) => [e.actorId, e.actorKind]);
  const own = data(await rbac.admin.readAuditLog(A, 'admin-a', { limit: 200 })).entries;
  assert.deepEqual(find(own)[0], ['platform-root', 'support']);
  assert.equal(find(own).length, 3);
  assert.equal(find(data(await platform.admin.readAuditLog('platform-root', { limit: 200 })).entries).length, 6);
});

test('createTenant makes everything in one change, and starter roles are copies (MT-15, MT-16)', async () => {
  const { rbac, platform, storage, roleId } = await createMultiWorld();
  const C = tenant('c');
  const input = { tenantId: C, name: 'C', admin: { userId: 'cat', signInName: 'cat' }, starterRoles: STARTER_ROLES };
  storage.faults.crashAfterWrites(4);
  assert.equal(code(await platform.createTenant('platform-root', input)), 'INTERNAL_ERROR');
  assert.equal((await rbac.checkOperation(C, 'cat', 'profile')).allowed, false);
  data(await platform.createTenant('platform-root', input));
  assert.equal(data(await rbac.admin.myAccess(C, 'cat')).isSystemAdmin, true);
  assert.equal(code(await platform.createTenant('platform-root', input)), 'ALREADY_EXISTS');
  data(
    await rbac.admin.updateRole(A, 'admin-a', {
      roleId: await roleId(A, 'Reader'),
      expectedVersion: 1,
      permissions: {},
    }),
  );
  const reader = data(await rbac.admin.getRole(B, 'admin-b', { roleId: await roleId(B, 'Reader') }));
  assert.deepEqual(reader.permissions, { docs: ['view'] });
});

test('staff enter a tenant only with an approved support session (MT-20, MT-21, MT-22)', async () => {
  const { rbac, platform, clock } = await createMultiWorld();
  assert.equal((await rbac.checkOperation(A, 'helper', 'readDoc')).allowed, false);
  assert.equal((await rbac.checkOperation(A, 'platform-root', 'readDoc')).allowed, false);
  const request = { tenantId: A, roleName: 'Manager', reason: 'Ticket 7', endsAt: at(HOUR) };
  assert.equal(code(await platform.requestSupportSession('admin-a', request)), 'MISSING_PERMISSIONS');
  assert.equal(
    code(await platform.requestSupportSession('helper', { ...request, roleName: 'Tenant Admin' })),
    'SYSTEM_ROLE_RESTRICTED',
  );
  assert.equal(
    code(await platform.requestSupportSession('helper', { ...request, endsAt: at(9 * HOUR) })),
    'INVALID_PERIOD',
  );
  const session = data(await platform.requestSupportSession('helper', request));
  assert.equal(session.status, 'pending');
  assert.deepEqual(session.notify, ['admin-a']);
  assert.equal((await rbac.checkOperation(A, 'helper', 'readDoc')).allowed, false);

  assert.equal(code(await rbac.supportSessions.approve(B, 'admin-b', { sessionId: session.id })), 'NOT_FOUND');
  assert.equal(code(await rbac.supportSessions.approve(A, 'helper', { sessionId: session.id })), 'MISSING_PERMISSIONS');
  data(await rbac.supportSessions.approve(A, 'admin-a', { sessionId: session.id }));
  assert.equal((await rbac.checkOperation(A, 'helper', 'editDoc')).allowed, true);
  assert.equal(code(await rbac.admin.listRoles(A, 'helper')), 'OK');
  assert.equal(code(await rbac.admin.createRole(A, 'helper', { name: 'X', permissions: {} })), 'MISSING_PERMISSIONS');
  assert.deepEqual(data(await rbac.admin.myAccess(A, 'helper')).permissions['roles'], ['view']);
  assert.equal((await rbac.checkOperation(B, 'helper', 'readDoc')).allowed, false);
  const log = data(await rbac.admin.readAuditLog(A, 'admin-a', { operation: 'request_support_session' })).entries;
  assert.deepEqual([log[0]?.actorId, log[0]?.actorKind, log[0]?.reason], ['helper', 'support', 'Ticket 7']);

  clock.set(at(HOUR));
  assert.equal((await rbac.checkOperation(A, 'helper', 'editDoc')).allowed, false);
});

test('a support session ends when the tenant or the platform ends it, or the staff member leaves', async () => {
  const { rbac, platform } = await createMultiWorld('notify');
  const start = async () =>
    data(
      await platform.requestSupportSession('helper', {
        tenantId: A,
        roleName: 'Reader',
        reason: 'Ticket 8',
        endsAt: at(HOUR),
      }),
    );
  const isIn = async () => (await rbac.checkOperation(A, 'helper', 'readDoc')).allowed;
  const first = await start();
  assert.equal(first.status, 'approved', 'with notify it starts at once');
  assert.equal(await isIn(), true);
  data(await rbac.supportSessions.end(A, 'admin-a', { sessionId: first.id }));
  assert.equal(await isIn(), false);

  const second = await start();
  data(await platform.endSupportSession('helper', { tenantId: A, sessionId: second.id }));
  assert.equal(await isIn(), false);

  await start();
  assert.equal(data(await rbac.supportSessions.list(A, 'admin-a')).length, 3);
  data(await platform.admin.suspendUser('platform-root', { userId: 'helper' }));
  assert.equal(await isIn(), false);
});

test('an invitation works once, for the invited name, before it expires (MT-24, MT-25)', async () => {
  const { rbac, roleId, clock, storage } = await createMultiWorld();
  const invite = async () =>
    data(
      await rbac.invitations.create(A, 'admin-a', { signInName: 'New@example.com', roleId: await roleId(A, 'Reader') }),
    );
  const first = await invite();
  const accept = (secret: string, verifiedSignInName = 'new@example.com', userId = 'new', id = A) =>
    rbac.invitations.accept(id, { secret, userId, verifiedSignInName });
  assert.equal(code(await accept(first.secret, 'other@example.com')), 'NOT_FOUND');
  assert.equal(code(await accept(first.secret, 'new@example.com', 'new', B)), 'NOT_FOUND');
  assert.equal(code(await accept('wrong')), 'NOT_FOUND');
  data(await accept(first.secret));
  assert.equal((await rbac.checkOperation(A, 'new', 'readDoc')).allowed, true);
  assert.equal(code(await accept(first.secret, 'new@example.com', 'again')), 'NOT_FOUND');

  const second = await invite();
  data(await rbac.invitations.revoke(A, 'admin-a', { invitationId: second.invitationId }));
  assert.equal(code(await accept(second.secret, 'new@example.com', 'x')), 'NOT_FOUND');

  const third = await invite();
  clock.set(third.expiresAt);
  assert.equal(code(await accept(third.secret, 'new@example.com', 'x')), 'NOT_FOUND');

  const stored = JSON.stringify(await storage.readAuditLog({ kind: 'tenant', tenantId: A }, { limit: 200 }));
  assert.ok(!stored.includes(first.secret), 'the audit log holds no secret (ADM-17)');
});

test('the inviter is checked again when the invitation is accepted (MT-26)', async () => {
  const { rbac, roleId, addMember } = await createMultiWorld();
  await addMember(A, 'boss', 'Manager');
  assert.equal(
    code(await rbac.invitations.create(A, 'boss', { signInName: 'm', roleId: await roleId(A, 'Mailer') })),
    'MISSING_PERMISSIONS',
  );
  const { secret } = data(
    await rbac.invitations.create(A, 'boss', { signInName: 'new', roleId: await roleId(A, 'Reader') }),
  );
  data(await rbac.admin.suspendUser(A, 'admin-a', { userId: 'boss' }));
  const result = await rbac.invitations.accept(A, { secret, userId: 'new', verifiedSignInName: 'new' });
  assert.equal(code(result), 'NOT_FOUND');
  data(await rbac.admin.reactivateUser(A, 'admin-a', { userId: 'boss' }));
  assert.equal(code(await rbac.invitations.accept(A, { secret, userId: 'new', verifiedSignInName: 'new' })), 'OK');
});

test('an invitation answer does not reveal an existing account (MT-27)', async () => {
  const { rbac } = await createMultiWorld();
  const known = data(await rbac.invitations.create(A, 'admin-a', { signInName: 'admin-b@example.com' }));
  const unknown = data(await rbac.invitations.create(A, 'admin-a', { signInName: 'nobody@example.com' }));
  assert.deepEqual(Object.keys(known), Object.keys(unknown));
  const taken = await rbac.admin.createUser(A, 'admin-a', { userId: 'x', signInName: 'admin-b@example.com' });
  assert.equal(code(taken), 'INVALID_INPUT');
});

test('a member may leave, but not the owner or the last administrator (ADM-10, ADM-11)', async () => {
  const { rbac, addMember, roleId } = await createMultiWorld();
  await addMember(A, 'ann', 'Reader');
  data(await rbac.leaveTenant(A, 'ann'));
  assert.equal((await rbac.checkOperation(A, 'ann', 'profile')).allowed, false);
  assert.equal(code(await rbac.leaveTenant(A, 'admin-a')), 'OWNER_PROTECTED');
  await addMember(A, 'ann', 'Reader');
  assert.equal(
    code(await rbac.admin.assignRole(A, 'admin-a', { userId: 'ann', roleId: await roleId(A, 'Mailer') })),
    'OK',
  );
});

test('two staff members restore a Tenant Admin together (MT-33)', async () => {
  const { rbac, platform, addStaff } = await createMultiWorld();
  await addStaff('ops1', 'Operations');
  await addStaff('ops2', 'Operations');
  const input = { tenantId: A, userId: 'new-boss', signInName: 'new-boss', reason: 'Procedure 12' };
  assert.equal(code(await platform.recoverTenantAdmin('ops1', input, 'ops1')), 'INVALID_INPUT');
  assert.equal(code(await platform.recoverTenantAdmin('ops1', input, 'helper')), 'MISSING_PERMISSIONS');
  const { notify } = data(await platform.recoverTenantAdmin('ops1', input, 'ops2'));
  assert.deepEqual(notify, ['admin-a']);
  assert.equal(data(await rbac.admin.myAccess(A, 'new-boss')).isSystemAdmin, true);
  const [entry] = data(await rbac.admin.readAuditLog(A, 'new-boss', { operation: 'recover_tenant_admin' })).entries;
  assert.deepEqual([entry?.actorId, entry?.reason], ['ops1', 'Procedure 12']);
});

test('jobs for two tenants in one process share nothing (MT-9)', async () => {
  const { rbac, addMember } = await createMultiWorld();
  await addMember(A, 'ann', 'Reader');
  const jobA = rbac.asJob({ actorId: 'worker', onBehalfOf: 'ann', tenantId: A });
  const jobB = rbac.asJob({ actorId: 'worker', onBehalfOf: 'ann', tenantId: B });
  assert.equal((await jobA.checkOperation('readDoc')).allowed, true);
  assert.equal((await jobB.checkOperation('readDoc')).allowed, false);
});

test('explain shows the levels of the tenant gate', async () => {
  const { rbac } = await createMultiWorld();
  const trace = data(await rbac.explain(A, 'admin-a', 'readBeta', { requestedBy: 'admin-a' }));
  const [beta] = trace.permissions;
  assert.deepEqual(
    [trace.tenantStatus, beta?.gate, beta?.platformStatus, beta?.entitled, beta?.granted],
    ['active', 'off', 'internal', true, false],
  );
  assert.equal(
    code(await rbac.explain(A, 'admin-a', 'readBeta', { requestedBy: 'admin-b' })),
    'SYSTEM_ROLE_RESTRICTED',
  );
});

test('a staff member who is also a Tenant Admin cannot approve their own support session (ADM-10, MT-20)', async () => {
  const { rbac, platform } = await createMultiWorld();
  const roles = data(await rbac.admin.listRoles(A, 'admin-a'));
  const roleId = roles.find((role) => role.isSystem)?.id ?? '';
  data(await rbac.admin.createUser(A, 'admin-a', { userId: 'helper', signInName: 'helper', roleId }));
  const request = { tenantId: A, roleName: 'Manager', reason: 'Ticket 7', endsAt: at(HOUR) };
  const { id: sessionId } = data(await platform.requestSupportSession('helper', request));
  assert.equal(code(await rbac.supportSessions.approve(A, 'helper', { sessionId })), 'SELF_MODIFICATION');
  assert.equal(code(await rbac.supportSessions.approve(A, 'admin-a', { sessionId })), 'OK');
});
