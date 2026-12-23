import { protect } from '../http/index.js';
import type { TenantId } from '../core/parse.js';
import type { MultiTenantRbac } from '../runtime/rbac.js';
import {
  PLATFORM_SCOPE,
  type AssignmentRecord,
  type MultiTenantStorageAdapter,
  type Scope,
  type ScopeTx,
} from '../storage.js';
import { codeOf, dataOf, expectEqual, expectRejected } from './expect.js';
import type { Case } from './vector-cases.js';
import {
  adminOf,
  createWorld,
  findRole,
  raceStorage,
  STAFF,
  TENANT_A,
  TENANT_B,
  type CreateAdapter,
  type World,
} from './world.js';

interface TenantWorld extends World {
  readonly multi: MultiTenantRbac;
  readonly store: MultiTenantStorageAdapter;
}

const HOUR = 3_600_000;
const SCOPE_B: Scope = { kind: 'tenant', tenantId: TENANT_B };

async function addToB({ multi }: TenantWorld, userId: string, role: string): Promise<void> {
  const adminB = adminOf(multi, TENANT_B);
  const roleId = await findRole(adminB, 'root-b', role);
  dataOf(await adminB.createUser('root-b', { userId, signInName: `${userId}@a.test`, roleId }));
}

async function countSessions({ storage, scope }: World): Promise<number> {
  return (await storage.loadDecisionSnapshot(scope, STAFF)).supportSessions.length;
}

const CASES: Readonly<Record<string, (world: TenantWorld) => Promise<void>>> = {
  'MT-6: a record of another tenant is NOT_FOUND to read, change and delete': async (world) => {
    const { multi, admin, storage } = world;
    const adminB = adminOf(multi, TENANT_B);
    await world.addUser('ann');
    await addToB(world, 'bob', 'Reader');
    const roleB = await findRole(adminB, 'root-b', 'Mailer');
    const grantInput = { userId: 'bob', feature: 'docs', action: 'edit', reason: 'x' };
    const grant = dataOf(await adminB.grantPermission('root-b', grantInput));
    const invited = dataOf(await multi.invitations.create(TENANT_B, 'root-b', { signInName: 'carl' }));
    const readB = async () => [
      await storage.loadDecisionSnapshot(SCOPE_B, 'root-b'),
      await storage.loadDecisionSnapshot(SCOPE_B, 'bob'),
    ];
    const before = await readB();

    const roleA = await world.roleId('Reader');
    const answers = {
      getRole: await admin.getRole('root', { roleId: roleB }),
      updateRole: await admin.updateRole('root', { roleId: roleB, expectedVersion: 1, permissions: {} }),
      deleteRole: await admin.deleteRole('root', { roleId: roleB }),
      assignForeignRole: await admin.assignRole('root', { userId: 'ann', roleId: roleB }),
      assignToForeigner: await admin.assignRole('root', { userId: 'bob', roleId: roleA }),
      changePeriod: await admin.changeAssignmentPeriod('root', { userId: 'bob', roleId: roleB, period: {} }),
      revokeRole: await admin.revokeRole('root', { userId: 'bob', roleId: roleA }),
      grantToForeigner: await admin.grantPermission('root', grantInput),
      revokeGrant: await admin.revokeGrant('root', { grantId: grant.id }),
      suspendUser: await admin.suspendUser('root', { userId: 'bob' }),
      reactivateUser: await admin.reactivateUser('root', { userId: 'bob' }),
      revokeInvitation: await multi.invitations.revoke(TENANT_A, 'root', { invitationId: invited.invitationId }),
    };
    for (const [name, answer] of Object.entries(answers)) expectEqual(codeOf(answer), 'NOT_FOUND', name);
    expectEqual(await readB(), before, 'tenant B');
  },

  'MT-8: lists show nothing of another tenant': async (world) => {
    const adminB = adminOf(world.multi, TENANT_B);
    await addToB(world, 'bob', 'Reader');
    dataOf(await adminB.createRole('root-b', { name: 'Secret of B', permissions: {} }));
    const roles = dataOf(await world.admin.listRoles('root'));
    expectEqual(
      roles.some((role) => role.name === 'Secret of B'),
      false,
      'the roles',
    );
    const { entries } = dataOf(await world.admin.readAuditLog('root', { limit: 200 }));
    expectEqual(
      entries.every((entry) => entry.tenantId === TENANT_A),
      true,
      'the audit log',
    );
    expectEqual(JSON.stringify([roles, entries]).includes('bob'), false, 'the people');
  },

  'MT-3: a request for A with the ID of B in its body is refused': async ({ multi }) => {
    const handler = protect(multi, 'readDoc', () => new Response('ok'), {
      getUserId: () => 'root',
      getTenantId: () => TENANT_A,
    });
    const send = async (tenantId: string): Promise<number> => {
      const headers = { 'content-type': 'application/json' };
      const body = JSON.stringify({ tenantId });
      return (await handler(new Request('http://app.test', { method: 'POST', headers, body }))).status;
    };
    expectEqual(await send(TENANT_A), 200, 'its own ID');
    expectEqual(await send(TENANT_B), 422, 'the ID of B');
  },

  'MT-5: the store refuses a reference to a role of another tenant': async (world) => {
    await world.addUser('ann');
    const roleId = await findRole(adminOf(world.multi, TENANT_B), 'root-b', 'Reader');
    const base = { startsAt: null, endsAt: null, givenBy: 'root', revokedAt: null, revokedBy: null };
    const foreign: AssignmentRecord = { id: crypto.randomUUID(), userId: 'ann', roleId, ...base };
    const result = await world.change((tx) => tx.insertAssignment(foreign));
    expectEqual(result.ok ? 'saved' : result.code, 'CONFLICT', 'the assignment');
  },

  'MT-4: a data call without a tenant fails': async ({ store, multi }) => {
    const values: readonly unknown[] = ['', undefined, null, '@platform', "a' OR '1'='1"];
    const never = async (): Promise<never> => {
      throw new Error('unused');
    };
    for (const value of values) {
      // A caller without types can pass anything here.
      const tenantId = value as TenantId;
      const scope: Scope = { kind: 'tenant', tenantId };
      const what = `a call for ${JSON.stringify(value) ?? 'undefined'}`;
      await expectRejected(() => store.loadDecisionSnapshot(scope, 'root'), what);
      await expectRejected(() => store.runAtomicScopeChange(scope, (tx) => tx.listRoles()), what);
      await expectRejected(() => store.readAuditLog(scope, { limit: 1 }), what);
      await expectRejected(() => store.createSupportSession(tenantId, never), what);
      await expectRejected(() => store.createInvitation(tenantId, never), what);
      await expectRejected(() => store.consumeInvitation(tenantId, 'x', never), what);
      const tenant = { id: tenantId, name: 'x', status: 'active' } as const;
      await expectRejected(() => store.createTenantAtomically(tenant, never), what);
      expectEqual((await multi.checkOperation(tenantId, 'root', 'readDoc')).allowed, false, what);
    }
  },

  'MT-9: a job for A and then one for B share nothing': async (world) => {
    await world.addUser('ann', 'Reader');
    const jobIn = (tenantId: TenantId) => world.multi.asJob({ actorId: 'worker', onBehalfOf: 'ann', tenantId });
    const [inA, inB] = [jobIn(TENANT_A), jobIn(TENANT_B)];
    expectEqual((await inA.checkOperation('readDoc')).allowed, true, 'in A');
    expectEqual((await inB.checkOperation('readDoc')).allowed, false, 'in B');
    expectEqual((await inA.checkOperation('readDoc')).allowed, true, 'in A again');
  },

  'MT-28: one person has different access in A and B, also after switching': async (world) => {
    await world.addUser('ann', 'Mailer');
    await addToB(world, 'ann', 'Reader');
    const accessIn = async (tenantId: TenantId) => ({
      mail: (await world.multi.checkOperation(tenantId, 'ann', 'changeMail')).allowed,
      docs: (await world.multi.checkOperation(tenantId, 'ann', 'readDoc')).allowed,
    });
    for (const round of ['first', 'second']) {
      expectEqual(await accessIn(TENANT_A), { mail: true, docs: false }, `A, ${round} time`);
      expectEqual(await accessIn(TENANT_B), { mail: false, docs: true }, `B, ${round} time`);
    }
  },

  'MT-12: a tenant cannot raise its own entitlement': async (world) => {
    const input = { tenantId: TENANT_A, feature: 'old', origin: 'plan' };
    expectEqual(codeOf(await world.multi.platform.grantEntitlement('root', input)), 'MISSING_PERMISSIONS', 'the grant');
    const result = await world.storage.runAtomicScopeChange(world.scope, async (tx) => tx.platform === null);
    expectEqual(result, { ok: true, data: true }, 'a tenant change has no platform access');
    expectEqual(await world.may('root', 'readOld'), false, 'the feature');
  },

  'MT-13 and MT-31: platform changes count at once, and raise the platform revision': async (world) => {
    const { platform } = world.multi;
    await world.addUser('ann', 'Reader');
    const read = async () => (await world.storage.loadDecisionSnapshot(world.scope, 'ann')).platformRevision ?? -1;
    let last = await read();
    const expectChange = async (what: string, isAllowed: boolean): Promise<void> => {
      const next = await read();
      expectEqual(next > last, true, `${what}: the revision is higher`);
      last = next;
      expectEqual(await world.may('ann', 'readDoc'), isAllowed, `${what}: the access`);
    };

    const entitlements = dataOf(await platform.listEntitlements(STAFF, { tenantId: TENANT_A }));
    const entitlementId = entitlements.find((entitlement) => entitlement.featureKey === 'docs')?.id ?? '';
    dataOf(await platform.revokeEntitlement(STAFF, { tenantId: TENANT_A, entitlementId }));
    await expectChange('without an entitlement', false);
    const period = { endsAt: new Date(world.clock.now().getTime() + HOUR).toISOString() };
    dataOf(await platform.grantEntitlement(STAFF, { tenantId: TENANT_A, feature: 'docs', origin: 'trial', period }));
    await expectChange('with a trial', true);

    const features = dataOf(await platform.listPlatformFeatures(STAFF));
    const version = features.find((feature) => feature.key === 'docs')?.version ?? -1;
    const internal = { key: 'docs', status: 'internal' } as const;
    const forB = { ...internal, expectedVersion: version, previewTenants: [TENANT_B] };
    dataOf(await platform.updatePlatformFeature(STAFF, forB));
    await expectChange('a preview for B', false);
    const forA = { ...internal, expectedVersion: version + 1, previewTenants: [TENANT_A] };
    dataOf(await platform.updatePlatformFeature(STAFF, forA));
    await expectChange('a preview for A', true);

    dataOf(await platform.setTenantStatus(STAFF, { tenantId: TENANT_A, status: 'suspended' }));
    await expectChange('a suspended tenant', false);
    dataOf(await platform.setTenantStatus(STAFF, { tenantId: TENANT_A, status: 'active' }));
    await expectChange('an active tenant', true);
    dataOf(await platform.suspendAccount(STAFF, { userId: 'ann' }));
    await expectChange('a suspended account', false);
    dataOf(await platform.reactivateAccount(STAFF, { userId: 'ann' }));
    await expectChange('an active account', true);
    world.clock.advanceBy(HOUR);
    expectEqual(await world.may('ann', 'readDoc'), false, 'after the trial');
  },

  'STO-2: a tenant change that read old platform data is not saved': async (world) => {
    const result = await world.storage.runAtomicScopeChange(world.scope, async (tx) => {
      await tx.loadDecisionSnapshot('root');
      dataOf(await world.multi.platform.suspendAccount(STAFF, { userId: 'root' }));
      await tx.setFeatureStatus('docs', 'off');
    });
    expectEqual(result.ok ? 'saved' : result.code, 'CONFLICT', 'the change');
  },

  'MT-15: a tenant is created completely or not at all, and once': async ({ store, multi }) => {
    const tenant = { id: 'tenant-c', name: 'C', status: 'active' } as const;
    const fill = async (_platform: ScopeTx, tx: ScopeTx): Promise<void> => {
      await tx.setFeatureStatus('docs', 'on');
      throw new Error('the process stopped');
    };
    await expectRejected(() => store.createTenantAtomically(tenant, fill), 'the creation that stops');
    const input = { tenantId: 'tenant-c', name: 'C', admin: { userId: 'cat', signInName: 'cat' } };
    dataOf(await multi.platform.createTenant(STAFF, input));
    expectEqual(codeOf(await multi.platform.createTenant(STAFF, input)), 'ALREADY_EXISTS', 'a second creation');
    const again = await store.createTenantAtomically(tenant, async () => null);
    expectEqual(again.ok ? 'saved' : again.code, 'CONFLICT', 'a second creation in the store');
  },

  'MT-20 to MT-22: staff read a tenant only during an approved support session': async (world) => {
    const { multi } = world;
    const may = async () => (await multi.checkOperation(TENANT_A, STAFF, 'readDoc')).allowed;
    expectEqual(await may(), false, 'without a session');
    expectEqual(codeOf(await world.admin.listRoles(STAFF)), 'MISSING_PERMISSIONS', 'the roles');
    const endsAt = new Date(world.clock.now().getTime() + HOUR).toISOString();
    const input = { tenantId: TENANT_A, roleName: 'Manager', reason: 'Ticket 1', endsAt };
    const session = dataOf(await multi.platform.requestSupportSession(STAFF, input));
    expectEqual(await may(), false, 'before the approval');
    dataOf(await multi.supportSessions.approve(TENANT_A, 'root', { sessionId: session.id }));
    expectEqual(await may(), true, 'during the session');
    expectEqual((await multi.checkOperation(TENANT_B, STAFF, 'readDoc')).allowed, false, 'in another tenant');
    const created = await world.admin.createUser(STAFF, { userId: 'eve', signInName: 'eve' });
    expectEqual(codeOf(created), 'MISSING_PERMISSIONS', 'changing access');
    const { entries } = dataOf(await world.admin.readAuditLog('root', { operation: 'request_support_session' }));
    expectEqual(
      entries.map((entry) => [entry.actorId, entry.actorKind]),
      [[STAFF, 'support']],
      'the audit log',
    );
    world.clock.advanceBy(HOUR);
    expectEqual(await may(), false, 'after the session');
  },

  'MT-20: a support session gives nothing to a person who is no longer active staff': async (world) => {
    const { multi, storage } = world;
    const endsAt = new Date(world.clock.now().getTime() + HOUR).toISOString();
    const input = { tenantId: TENANT_A, roleName: 'Manager', reason: 'Ticket 1', endsAt };
    const { id: sessionId } = dataOf(await multi.platform.requestSupportSession(STAFF, input));
    dataOf(await multi.supportSessions.approve(TENANT_A, 'root', { sessionId }));
    expectEqual(await countSessions(world), 1, 'the sessions of active staff');
    const changing = await storage.runAtomicScopeChange(PLATFORM_SCOPE, (tx) =>
      tx.updateUser(STAFF, { status: 'suspended' }),
    );
    expectEqual(changing.ok, true, 'the suspension');
    expectEqual(await countSessions(world), 0, 'the sessions of suspended staff');
  },

  'MT-24 and MT-25: an invitation works once, for the invited person, until it ends': async (world) => {
    const { invitations } = world.multi;
    const roleId = await world.roleId('Reader');
    const invite = async () => dataOf(await invitations.create(TENANT_A, 'root', { signInName: 'new@a.test', roleId }));
    const accept = async (secret: string, userId = 'new', verifiedSignInName = 'new@a.test', tenantId = TENANT_A) =>
      codeOf(await invitations.accept(tenantId, { secret, userId, verifiedSignInName }));
    const first = await invite();
    expectEqual(await accept(first.secret, 'eve', 'eve@a.test'), 'NOT_FOUND', 'another person');
    expectEqual(await accept(first.secret, 'new', 'new@a.test', TENANT_B), 'NOT_FOUND', 'another tenant');
    expectEqual(await accept(first.secret), 'OK', 'the invited person');
    expectEqual(await world.may('new', 'readDoc'), true, 'the access');
    expectEqual(await accept(first.secret, 'new-2'), 'NOT_FOUND', 'a second use');
    const revoked = await invite();
    dataOf(await invitations.revoke(TENANT_A, 'root', { invitationId: revoked.invitationId }));
    expectEqual(await accept(revoked.secret, 'new-2'), 'NOT_FOUND', 'a revoked one');
    const late = await invite();
    world.clock.set(late.expiresAt);
    expectEqual(await accept(late.secret, 'new-2'), 'NOT_FOUND', 'an expired one');
  },

  'MT-24: an invitation used twice at the same time works once': async (world) => {
    const { invitations } = world.multi;
    const { secret } = dataOf(await invitations.create(TENANT_A, 'root', { signInName: 'new@a.test' }));
    const accept = (userId: string) =>
      invitations.accept(TENANT_A, { secret, userId, verifiedSignInName: 'new@a.test' });
    const codes = (await Promise.all([accept('new-1'), accept('new-2')])).map(codeOf).sort();
    expectEqual(codes, ['NOT_FOUND', 'OK'], 'the answers');
  },

  'MT-26: the inviter is checked again at acceptance': async (world) => {
    const { invitations } = world.multi;
    await world.addUser('boss', 'Manager');
    const roleId = await world.roleId('Reader');
    const { secret } = dataOf(await invitations.create(TENANT_A, 'boss', { signInName: 'new', roleId }));
    const accept = async () =>
      codeOf(await invitations.accept(TENANT_A, { secret, userId: 'new', verifiedSignInName: 'new' }));
    dataOf(await world.admin.updateRole('root', { roleId, expectedVersion: 1, permissions: { mail: ['view'] } }));
    expectEqual(await accept(), 'NOT_FOUND', 'a role that has grown');
    dataOf(await world.admin.updateRole('root', { roleId, expectedVersion: 2, permissions: { docs: ['view'] } }));
    dataOf(await world.admin.suspendUser('root', { userId: 'boss' }));
    expectEqual(await accept(), 'NOT_FOUND', 'an inviter who left');
    dataOf(await world.admin.reactivateUser('root', { userId: 'boss' }));
    expectEqual(await accept(), 'OK', 'an inviter who may invite again');
  },

  'ADM-10: a member may leave and come back': async (world) => {
    await world.addUser('ann', 'Reader');
    const grant = { userId: 'ann', feature: 'docs', action: 'edit', reason: 'x' };
    dataOf(await world.admin.grantPermission('root', grant));
    dataOf(await world.multi.leaveTenant(TENANT_A, 'ann'));
    const { user, accountStatus } = await world.storage.loadDecisionSnapshot(world.scope, 'ann');
    expectEqual([user, accountStatus], [null, 'active'], 'the membership ends and the account stays');
    await world.addUser('ann', 'Reader');
    const { grants } = await world.storage.loadDecisionSnapshot(world.scope, 'ann');
    expectEqual([await world.may('ann', 'readDoc'), grants], [true, []], 'the new membership');
  },

  'STO-2 and ADM-11: two administrators who leave at the same time do not both succeed': async (world) => {
    await world.addUser('ada', 'Tenant Admin');
    await world.addUser('ben', 'Tenant Admin');
    dataOf(await world.multi.platform.suspendAccount(STAFF, { userId: 'root' }));
    const { multi } = world.through(raceStorage(world.storage, 2));
    if (multi === null) throw new Error('propylon: the race needs a multi-tenant store');
    const leave = (userId: string) => multi.leaveTenant(TENANT_A, userId);
    const codes = (await Promise.all([leave('ada'), leave('ben')])).map(codeOf).sort();
    expectEqual(codes, ['LAST_ADMIN', 'OK'], 'the answers');
  },

  'MT-1: the platform and a tenant do not share people': async (world) => {
    const onPlatform = await world.storage.loadDecisionSnapshot(PLATFORM_SCOPE, STAFF);
    expectEqual(onPlatform.user?.id, STAFF, 'the staff member');
    expectEqual((await world.storage.loadDecisionSnapshot(world.scope, STAFF)).user, null, 'inside the tenant');
    expectEqual((await world.multi.platform.checkOperation('root', 'viewTenants')).allowed, false, 'a Tenant Admin');
  },
};

/** Isolation, the platform, and everything else that only a multi-tenant store has. */
export function tenantCases(createAdapter: CreateAdapter): readonly Case[] {
  return Object.entries(CASES).map(([name, run]) => ({
    name,
    run: async () => {
      const world = await createWorld(createAdapter, 'multi');
      if (world.multi === null) throw new Error('propylon: these cases need a multi-tenant store');
      await run({ ...world, multi: world.multi, store: world.storage as MultiTenantStorageAdapter });
    },
  }));
}
