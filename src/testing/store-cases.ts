import { machineActor, newAuditEntry } from '../admin/change.js';
import { resolveState } from '../runtime/state.js';
import type {
  AssignmentRecord,
  AtomicResult,
  AuditEntry,
  GrantRecord,
  RoleRecord,
  Scope,
  ScopeTx,
  Tenancy,
} from '../storage.js';
import { codeOf, ConformanceError, dataOf, expectEqual, expectRejected } from './expect.js';
import type { Case } from './vector-cases.js';
import {
  catalog,
  createWorld,
  operations,
  overrideStorage,
  raceStorage,
  type CreateAdapter,
  type World,
} from './world.js';

const HOUR = 3_600_000;

function newRole(name: string, extra: Partial<RoleRecord> = {}): RoleRecord {
  const base = { description: '', isSystem: false, isDefault: false, permissions: {}, version: 1 };
  return { id: crypto.randomUUID(), name, ...base, ...extra };
}

function newAssignment(userId: string, roleId: string, extra: Partial<AssignmentRecord> = {}): AssignmentRecord {
  const base = { startsAt: null, endsAt: null, givenBy: 'root', revokedAt: null, revokedBy: null };
  return { id: crypto.randomUUID(), userId, roleId, ...base, ...extra };
}

function newGrant(userId: string, extra: Partial<GrantRecord> = {}): GrantRecord {
  const base = { startsAt: null, endsAt: null, reason: 'r', givenBy: 'root', revokedAt: null, revokedBy: null };
  return { id: crypto.randomUUID(), userId, featureKey: 'docs', action: 'view', ...base, ...extra };
}

function newAudit(tx: ScopeTx, at: string, targetId: string, extra: Partial<AuditEntry> = {}): AuditEntry {
  const details = { operation: 'case', target: { type: 'case', id: targetId } };
  return { ...newAuditEntry(tx, machineActor('case'), at, details), ...extra };
}

function saved<T>(result: AtomicResult<T>, what: string): T {
  if (result.ok) return result.data;
  throw new ConformanceError(`${what}: expected it to be saved, found ${result.code}`);
}

async function revisionOf(world: World): Promise<number> {
  return (await world.storage.loadDecisionSnapshot(world.scope, 'root')).scopeRevision;
}

async function listRoles(world: World): Promise<readonly RoleRecord[]> {
  return saved(await world.change((tx) => tx.listRoles()), 'reading the roles');
}

async function systemRoleOf(world: World): Promise<RoleRecord> {
  const role = (await listRoles(world)).find((candidate) => candidate.isSystem);
  if (role === undefined) throw new ConformanceError('the scope has no system role');
  return role;
}

/** The change must be refused as a conflict and must leave nothing behind. */
async function expectConflict(world: World, work: (tx: ScopeTx) => Promise<unknown>, what: string): Promise<void> {
  const before = await revisionOf(world);
  const result = await world.change(work);
  expectEqual(result.ok ? 'saved' : result.code, 'CONFLICT', what);
  expectEqual(await revisionOf(world), before, `${what}: the revision`);
}

const CASES: Readonly<Record<string, (world: World) => Promise<void>>> = {
  'STO-1: a role name is unique, ignoring case': async (world) => {
    await expectConflict(world, (tx) => tx.insertRole(newRole('READER')), 'a second "reader"');
    const roleId = await world.roleId('Mailer');
    await expectConflict(world, (tx) => tx.updateRole(roleId, { name: 'reader' }), 'a renamed role');
  },

  'STO-1: a scope has one system role and at most one default role': async (world) => {
    await expectConflict(world, (tx) => tx.insertRole(newRole('Second', { isSystem: true })), 'a second system role');
    await expectConflict(world, (tx) => tx.insertRole(newRole('Second', { isDefault: true })), 'a second default role');
  },

  'STO-1: one assignment that is not revoked for each user and role': async (world) => {
    await world.addUser('ann', 'Reader');
    const roleId = await world.roleId('Reader');
    await expectConflict(world, (tx) => tx.insertAssignment(newAssignment('ann', roleId)), 'a second assignment');
    const replacing = await world.change(async (tx) => {
      const [old] = await tx.listAssignments({ userId: 'ann', roleId });
      if (old !== undefined) await tx.revokeAssignment(old.id, world.clock.now().toISOString(), 'root');
      await tx.insertAssignment(newAssignment('ann', roleId));
    });
    saved(replacing, 'a new assignment after the old one is revoked');
  },

  'STO-1: one grant that is not revoked for each user and permission': async (world) => {
    await world.addUser('ann');
    saved(await world.change((tx) => tx.insertGrant(newGrant('ann'))), 'the first grant');
    await expectConflict(world, (tx) => tx.insertGrant(newGrant('ann')), 'a second grant');
    saved(await world.change((tx) => tx.insertGrant(newGrant('ann', { action: 'edit' }))), 'another action');
  },

  'a user ID and a sign-in name exist once': async (world) => {
    const user = { status: 'active', version: 1, defaultRolePending: false } as const;
    await expectConflict(world, (tx) => tx.insertUser({ ...user, id: 'root', signInName: 'x@a.test' }), 'the user ID');
    await expectConflict(world, (tx) => tx.insertUser({ ...user, id: 'eve', signInName: 'ROOT@a.test' }), 'the name');
  },

  'an assignment or grant needs a user and a role that exist': async (world) => {
    const roleId = await world.roleId('Reader');
    await expectConflict(world, (tx) => tx.insertAssignment(newAssignment('ghost', roleId)), 'a missing user');
    await expectConflict(world, (tx) => tx.insertAssignment(newAssignment('root', 'ghost')), 'a missing role');
    await expectConflict(world, (tx) => tx.insertGrant(newGrant('ghost')), 'a grant for a missing user');
  },

  'a snapshot and the lists hold no revoked records': async (world) => {
    await world.addUser('ann', 'Reader');
    const at = world.clock.now().toISOString();
    const changing = await world.change(async (tx) => {
      const grant = newGrant('ann');
      await tx.insertGrant(grant);
      await tx.revokeGrant(grant.id, at, 'root');
      for (const { id } of await tx.listAssignments({ userId: 'ann' })) await tx.revokeAssignment(id, at, 'root');
      return [await tx.listAssignments({ userId: 'ann' }), await tx.listGrants({ userId: 'ann' })];
    });
    expectEqual(saved(changing, 'the change'), [[], []], 'the lists');
    const { assignments, grants, roles } = await world.storage.loadDecisionSnapshot(world.scope, 'ann');
    expectEqual([assignments, grants, roles], [[], [], []], 'the snapshot');
  },

  'STO-3: a change raises the revision by one, and reading does not': async (world) => {
    const before = await revisionOf(world);
    await listRoles(world);
    expectEqual(await revisionOf(world), before, 'after reading');
    const changing = await world.change(async (tx) => {
      await tx.setFeatureStatus('docs', 'internal');
      await tx.setFeatureStatus('docs', 'on');
    });
    saved(changing, 'the change');
    expectEqual(await revisionOf(world), before + 1, 'after one change with two writes');
    if (world.storage.getRevisions === undefined) return;
    const { scopeRevision, platformRevision } = await world.storage.loadDecisionSnapshot(world.scope, 'root');
    expectEqual(await world.storage.getRevisions(world.scope), { scopeRevision, platformRevision }, 'getRevisions');
  },

  'STO-4: a change that stops half-way saves nothing, also no audit entry': async (world) => {
    await world.addUser('ann', 'Reader');
    const before = await world.storage.loadDecisionSnapshot(world.scope, 'ann');
    const log = await world.storage.readAuditLog(world.scope, { limit: 200 });
    const stop = new Error('the process stopped');
    let caught: unknown = null;
    try {
      await world.change(async (tx) => {
        await tx.insertRole(newRole('Half'));
        await tx.insertGrant(newGrant('ann', { featureKey: 'mail' }));
        await tx.setFeatureStatus('mail', 'off');
        await tx.appendAudit(newAudit(tx, world.clock.now().toISOString(), 'half'));
        throw stop;
      });
    } catch (error) {
      caught = error;
    }
    expectEqual(caught === stop, true, 'the error passes through unchanged');
    expectEqual(await world.storage.loadDecisionSnapshot(world.scope, 'ann'), before, 'the access');
    expectEqual(await world.storage.readAuditLog(world.scope, { limit: 200 }), log, 'the audit log');
    expectEqual(
      (await listRoles(world)).some((role) => role.name === 'Half'),
      false,
      'the new role',
    );
  },

  'a change reads its own writes': async (world) => {
    const result = await world.change(async (tx) => {
      const role = newRole('Fresh', { permissions: { docs: ['view'] } });
      await tx.insertRole(role);
      await tx.insertUser({ id: 'ann', signInName: 'ann', status: 'active', version: 1, defaultRolePending: true });
      await tx.insertAssignment(newAssignment('ann', role.id));
      const snapshot = await tx.loadDecisionSnapshot('ann');
      return [snapshot.user?.defaultRolePending, snapshot.roles.map((r) => r.name), snapshot.assignments.length];
    });
    expectEqual(saved(result, 'the change'), [true, ['Fresh'], 1], 'inside the change');
  },

  'STO-9 and STO-15: periods and unknown permissions come back as they were saved': async (world) => {
    await world.addUser('ann');
    const permissions = { docs: ['view', 'edit'], 'gone-feature': ['view', 'fly'] };
    const role = newRole('Old one', { description: 'Zeile 1\nZeile 2 – “ü”', permissions });
    const assignment = newAssignment('ann', role.id, {
      startsAt: '2028-02-29T23:59:59.999Z',
      endsAt: '2031-03-31T00:59:59.001Z',
    });
    const grant = newGrant('ann', { startsAt: '2040-01-01T00:00:00.000Z', reason: 'it\'s 100% "fine"' });
    const saving = await world.change(async (tx) => {
      await tx.insertRole(role);
      await tx.insertAssignment(assignment);
      await tx.insertGrant(grant);
    });
    saved(saving, 'the records');
    const snapshot = await world.storage.loadDecisionSnapshot(world.scope, 'ann');
    expectEqual(
      snapshot.roles.find((r) => r.id === role.id),
      role,
      'the role',
    );
    expectEqual(
      snapshot.assignments.find((a) => a.id === assignment.id),
      assignment,
      'the assignment',
    );
    expectEqual(snapshot.grants, [grant], 'the grant');
  },

  'BND-12: a caller cannot change stored records through a returned object': async (world) => {
    const first = await world.storage.loadDecisionSnapshot(world.scope, 'root');
    const expected: unknown = JSON.parse(JSON.stringify(first));
    const { roles, user } = first as unknown as { roles: { permissions: object }[]; user: { status: string } };
    for (const role of roles) Object.assign(role.permissions, { docs: ['view'] });
    user.status = 'suspended';
    expectEqual(await world.storage.loadDecisionSnapshot(world.scope, 'root'), expected, 'the stored snapshot');
  },

  'ADM-14 to ADM-16: the audit log is complete, newest first, and can be filtered': async (world) => {
    const entries: AuditEntry[] = [];
    const saving = await world.change(async (tx) => {
      for (const id of ['one', 'two', 'three']) {
        const extra = { before: { a: [1, null] }, after: null, reason: 'why', requestId: 'req-1', onBehalfOf: 'ann' };
        const entry = newAudit(tx, world.clock.now().toISOString(), id, extra);
        entries.push(entry);
        await tx.appendAudit(entry);
      }
    });
    saved(saving, 'the entries');
    const read = (filter: object) =>
      world.storage.readAuditLog(world.scope, { limit: 200, operation: 'case', ...filter });
    const found = await read({});
    const contents = found.map(({ sequence: _sequence, ...entry }) => entry);
    expectEqual(contents, [...entries].reverse(), 'the entries');
    const sequences = found.map((entry) => entry.sequence);
    const isFalling = sequences.every((value, index) => index === 0 || value < (sequences[index - 1] ?? 0));
    expectEqual(isFalling, true, 'the order');
    expectEqual(
      (await read({ beforeSequence: sequences[0] })).map((e) => e.target.id),
      ['two', 'one'],
      'the next page',
    );
    expectEqual(
      (await read({ limit: 1 })).map((e) => e.target.id),
      ['three'],
      'the limit',
    );
    expectEqual((await read({ targetId: 'one' })).length, 1, 'by target');
    expectEqual((await read({ actorId: 'nobody' })).length, 0, 'by actor');
  },

  'STO-2 and ADM-11: two administrators who revoke each other do not both succeed': async (world) => {
    const { id: roleId, name } = await systemRoleOf(world);
    await world.addUser('ada', name);
    await world.addUser('ben', name);
    const { admin } = world.through(raceStorage(world.storage, 2));
    const results = await Promise.all([
      admin.revokeRole('ada', { userId: 'ben', roleId }),
      admin.revokeRole('ben', { userId: 'ada', roleId }),
    ]);
    expectEqual(results.filter((result) => result.ok).length, 1, 'the changes that succeed');
    const left = saved(await world.change((tx) => tx.listAssignments({ roleId })), 'reading');
    expectEqual(left.length, 2, 'the administrators that remain');
  },

  'STO-1: the same role assigned twice at the same time gives one assignment': async (world) => {
    await world.addUser('ann');
    const roleId = await world.roleId('Reader');
    const { admin } = world.through(raceStorage(world.storage, 2));
    const results = await Promise.all([
      admin.assignRole('root', { userId: 'ann', roleId }),
      admin.assignRole('root', { userId: 'ann', roleId }),
    ]);
    expectEqual(results.map(codeOf), ['OK', 'OK'], 'both answers');
    expectEqual(new Set(results.map((result) => dataOf(result).id)).size, 1, 'the assignments that they name');
    const { assignments } = await world.storage.loadDecisionSnapshot(world.scope, 'ann');
    expectEqual(assignments.filter((record) => record.roleId === roleId).length, 1, 'the stored assignments');
  },

  'STO-5: an old role form is refused and changes nothing': async (world) => {
    const roleId = await world.roleId('Reader');
    const old = { roleId, expectedVersion: 1 };
    dataOf(await world.admin.updateRole('root', { ...old, permissions: {} }));
    const before = dataOf(await world.admin.getRole('root', { roleId }));
    const result = await world.admin.updateRole('root', { ...old, permissions: { docs: ['view'] } });
    expectEqual(codeOf(result), 'VERSION_CONFLICT', 'the second save');
    expectEqual(dataOf(await world.admin.getRole('root', { roleId })), before, 'the role');
  },

  'STO-6: a name saved during a suspension does not undo it': async (world) => {
    await world.addUser('ann');
    const race = raceStorage(world.storage, 2);
    const rename = async (attempts: number): Promise<void> => {
      const work = (tx: ScopeTx) => tx.updateUser('ann', { signInName: 'new-ann' });
      const result = await race.runAtomicScopeChange(world.scope, work);
      if (!result.ok && attempts > 1) await rename(attempts - 1);
    };
    const [suspended] = await Promise.all([
      world.through(race).admin.suspendUser('root', { userId: 'ann' }),
      rename(3),
    ]);
    expectEqual(codeOf(suspended), 'OK', 'the suspension');
    const { user } = await world.storage.loadDecisionSnapshot(world.scope, 'ann');
    expectEqual([user?.status, user?.signInName], ['suspended', 'new-ann'], 'the user');
  },

  'a role that is assigned while it is deleted leaves no broken assignment': async (world) => {
    await world.addUser('ann');
    const roleId = await world.roleId('Reader');
    const { admin } = world.through(raceStorage(world.storage, 2));
    const [assigned, deleted] = await Promise.all([
      admin.assignRole('root', { userId: 'ann', roleId }),
      admin.deleteRole('root', { roleId }),
    ]);
    const codes = [codeOf(assigned), codeOf(deleted)].join();
    expectEqual(['OK,ROLE_IN_USE', 'NOT_FOUND,OK'].includes(codes), true, `one of them wins (${codes})`);
    const { assignments, roles } = await world.storage.loadDecisionSnapshot(world.scope, 'ann');
    const isWhole = assignments.every((assignment) => roles.some((role) => role.id === assignment.roleId));
    expectEqual(isWhole, true, 'every assignment has its role');
  },

  'the store refuses to delete a role that somebody holds': async (world) => {
    await world.addUser('ann', 'Reader');
    const roleId = await world.roleId('Reader');
    await expectConflict(world, (tx) => tx.deleteRole(roleId, world.clock.now().toISOString()), 'a role in use');
  },

  'STO-9: temporary access ends while its snapshot is cached': async (world) => {
    const endsAt = new Date(world.clock.now().getTime() + 10_000).toISOString();
    await world.addUser('ann', 'Mailer', { endsAt });
    let reads = 0;
    const counted = world.through(
      overrideStorage(world.storage, {
        loadDecisionSnapshot: (scope, userId) => {
          reads += 1;
          return world.storage.loadDecisionSnapshot(scope, userId);
        },
      }),
    );
    expectEqual(await counted.may('ann', 'changeMail'), true, 'before the end');
    world.clock.advanceBy(10_000);
    expectEqual(await counted.may('ann', 'changeMail'), false, 'at the end');
    expectEqual(reads, 1, 'the reads');
  },

  'ST-5: a pending default role is given at the next sign-in, and only once': async (world) => {
    const user = { id: 'ann', signInName: 'ann', status: 'active', version: 1, defaultRolePending: true } as const;
    saved(await world.change((tx) => tx.insertUser(user)), 'the user');
    expectEqual(await world.may('ann', 'readDoc'), false, 'before the sign-in');
    expectEqual(dataOf(await world.admin.ensureDefaultRole('ann')), { assigned: true }, 'the first sign-in');
    expectEqual(await world.may('ann', 'readDoc'), true, 'after the sign-in');
    dataOf(await world.admin.revokeRole('root', { userId: 'ann', roleId: await world.roleId('Basic') }));
    expectEqual(dataOf(await world.admin.ensureDefaultRole('ann')), { assigned: false }, 'the next sign-in');
    expectEqual(await world.may('ann', 'readDoc'), false, 'a removed role stays removed');
  },

  'DEC-4: a store that fails gives no access': async (world) => {
    const broken = overrideStorage(world.storage, {
      loadDecisionSnapshot: () => Promise.reject(new Error('down')),
      runAtomicScopeChange: () => Promise.reject(new Error('down')),
    });
    const { may, admin } = world.through(broken);
    expectEqual(await may('root', 'readDoc'), false, 'a check');
    expectEqual(codeOf(await admin.listRoles('root')), 'INTERNAL_ERROR', 'an administration call');
  },

  'the whole life of access: give, extend, end, revoke, suspend': async (world) => {
    const { admin } = world;
    await world.addUser('ann');
    const roleId = await world.roleId('Mailer');
    const target = { userId: 'ann', roleId };
    const until = (hours: number) => ({ endsAt: new Date(world.clock.now().getTime() + hours * HOUR).toISOString() });
    dataOf(await admin.assignRole('root', { ...target, period: until(1) }));
    dataOf(await admin.changeAssignmentPeriod('root', { ...target, period: until(2) }));
    world.clock.advanceBy(HOUR);
    expectEqual(await world.may('ann', 'changeMail'), true, 'within the longer period');
    world.clock.advanceBy(HOUR);
    expectEqual(await world.may('ann', 'changeMail'), false, 'after the period');
    dataOf(await admin.assignRole('root', target));
    expectEqual(await world.may('ann', 'changeMail'), true, 'given again');
    const grantInput = { userId: 'ann', feature: 'docs', action: 'edit', reason: 'x' } as const;
    const { id: grantId } = dataOf(await admin.grantPermission('root', grantInput));
    dataOf(await admin.revokeGrant('root', { grantId }));
    expectEqual(dataOf(await admin.revokeGrant('root', { grantId })), { grantId }, 'a repeated revoke');
    dataOf(await admin.suspendUser('root', { userId: 'ann' }));
    expectEqual(await world.may('ann', 'changeMail'), false, 'suspended');
    dataOf(await admin.reactivateUser('root', { userId: 'ann' }));
    expectEqual(await world.may('ann', 'changeMail'), true, 'active again');
    dataOf(await admin.revokeRole('root', target));
    dataOf(await admin.deleteRole('root', { roleId }));
    expectEqual(await world.may('ann', 'changeMail'), false, 'after the role is deleted');
  },

  'ADM-12: the owner changes in a transfer': async (world) => {
    await world.addUser('ann');
    dataOf(await world.admin.startOwnerTransfer('root', { userId: 'ann' }));
    expectEqual(dataOf(await world.admin.acceptOwnerTransfer('ann')), { ownerId: 'ann' }, 'the answer');
    const owner = saved(await world.change((tx) => tx.getScope()), 'reading');
    expectEqual(owner, { ownerId: 'ann', pendingOwnerId: null }, 'the stored owner');
  },

  'MT-4: a scope that does not fit the store is refused': async ({ storage }) => {
    const other = storage.tenancy === 'multi' ? { kind: 'app' } : { kind: 'tenant', tenantId: 'a' };
    for (const scope of [other, { kind: 'nope' }] as unknown as readonly Scope[]) {
      const what = `a call for "${scope.kind}"`;
      await expectRejected(() => storage.loadDecisionSnapshot(scope, 'root'), what);
      await expectRejected(() => storage.runAtomicScopeChange(scope, (tx) => tx.listRoles()), what);
      await expectRejected(() => storage.readAuditLog(scope, { limit: 1 }), what);
    }
  },

  'a person outside the scope has an empty snapshot': async ({ storage, scope, clock }) => {
    const snapshot = await storage.loadDecisionSnapshot(scope, 'ghost');
    expectEqual([snapshot.user, snapshot.assignments, snapshot.grants], [null, [], []], 'the snapshot');
    const options = { isTenant: storage.tenancy === 'multi', withSupport: true };
    const { userStatus } = resolveState(snapshot, { catalog, operations }, clock.now(), options);
    expectEqual(userStatus, null, 'the status');
  },
};

/** What every store must guarantee, in one scope. */
export function storeCases(createAdapter: CreateAdapter, tenancy: Tenancy): readonly Case[] {
  return Object.entries(CASES).map(([name, run]) => ({
    name,
    run: async () => run(await createWorld(createAdapter, tenancy)),
  }));
}
