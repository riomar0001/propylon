import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRbac, RbacDeniedError, type ExternalCache, type StorageAdapter } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { createFakeClock } from 'propylon/testing';
import { catalog, code, createWorld, data, NOW, operations } from './helpers.ts';

const MISSING = (missing: object) => ({ allowed: false, code: 'MISSING_PERMISSIONS', missing, httpStatus: 403 });

test('each access class lets in the right people (DEC-7)', async () => {
  const { rbac, addUser, admin } = await createWorld();
  await addUser('ann', 'Reader');
  await addUser('sue', 'Reader');
  data(await admin.suspendUser('root', { userId: 'sue' }));
  const unauthenticated = { allowed: false, code: 'UNAUTHENTICATED', httpStatus: 401 };
  const suspended = { allowed: false, code: 'ACCOUNT_SUSPENDED', httpStatus: 403 };

  assert.deepEqual(await rbac.checkOperation(null, 'health'), { allowed: true });
  assert.deepEqual(await rbac.checkOperation(null, 'profile'), unauthenticated);
  assert.deepEqual(await rbac.checkOperation('', 'profile'), unauthenticated);
  assert.deepEqual(await rbac.checkOperation('ann', 'profile'), { allowed: true });
  assert.deepEqual(await rbac.checkOperation('sue', 'profile'), suspended);
  assert.equal((await rbac.checkOperation('ghost', 'profile')).allowed, false);
  assert.deepEqual(await rbac.checkOperation('ann', 'readDoc'), { allowed: true });
  assert.deepEqual(await rbac.checkOperation('ann', 'editDoc'), MISSING({ docs: ['edit'] }));
  assert.deepEqual(await rbac.checkOperation('sue', 'readDoc'), suspended);
  assert.equal((await rbac.checkOperation('ann', 'status')).allowed, false);
  assert.deepEqual(await rbac.checkOperation('root', 'status'), { allowed: true });
});

test('extra accepts only declared conditional permissions and is checked with the rest (DEC-10)', async () => {
  const { rbac, addUser, errors } = await createWorld();
  await addUser('ann', 'Reader');
  assert.deepEqual(await rbac.checkOperation('ann', 'exportDocs'), { allowed: true });
  assert.deepEqual(
    await rbac.checkOperation('ann', 'exportDocs', { extra: { mail: ['view'] } }),
    MISSING({ mail: ['view'] }),
  );
  assert.equal(errors.length, 0);
  const undeclared = await rbac.checkOperation('root', 'exportDocs', { extra: { mail: ['view', 'edit'] } });
  assert.deepEqual(undeclared, { allowed: false, code: 'INTERNAL_ERROR', httpStatus: 500 });
  assert.equal(errors.length, 1);
});

test('an unknown operation is refused by the compiler and denied at runtime', async () => {
  const { rbac, errors } = await createWorld();
  // @ts-expect-error unknown operation name
  const decision = await rbac.checkOperation('root', 'editInvoice');
  assert.equal(decision.allowed ? null : decision.code, 'INTERNAL_ERROR');
  // @ts-expect-error inherited names are not operations
  assert.equal((await rbac.checkOperation('root', 'constructor')).allowed, false);
  assert.equal(errors.length, 2);
});

test('a store failure denies, reaches onError, and is not in the answer (DEC-4)', async () => {
  const { rbac, storage, errors } = await createWorld();
  storage.faults.failNextRead(new Error('secret host 10.0.0.1'));
  const decision = await rbac.checkOperation('root', 'readDoc');
  assert.deepEqual(decision, { allowed: false, code: 'INTERNAL_ERROR', httpStatus: 500 });
  assert.match(String(errors[0]), /10\.0\.0\.1/);
  assert.deepEqual(await rbac.checkOperation('root', 'readDoc'), { allowed: true });
});

test('a failing onError hook does not turn a denial into an exception', async () => {
  const storage = createMemoryAdapter();
  const rbac = createRbac({
    tenancy: 'single',
    catalog,
    operations,
    storage,
    onError: () => {
      throw new Error('logger down');
    },
  });
  storage.faults.failNextRead();
  assert.equal((await rbac.checkOperation('root', 'readDoc')).allowed, false);
});

test('assertAllowed throws a typed error with a public payload only (LIB-19)', async () => {
  const { rbac, addUser } = await createWorld();
  await addUser('ann', 'Reader');
  await rbac.assertAllowed('ann', 'readDoc');
  await assert.rejects(rbac.assertAllowed('ann', 'editDoc'), (error) => {
    assert.ok(error instanceof RbacDeniedError);
    assert.equal(error.httpStatus, 403);
    assert.deepEqual(JSON.parse(JSON.stringify(error)), {
      code: 'MISSING_PERMISSIONS',
      message: 'You do not have the required permission.',
      missing: { docs: ['edit'] },
    });
    return true;
  });
});

test('a rejected async error hook leaves the denial intact', async () => {
  const storage = createMemoryAdapter();
  const rbac = createRbac({
    tenancy: 'single',
    catalog,
    operations,
    storage,
    onError: async () => {
      throw new Error('logger offline');
    },
  });
  storage.faults.failNextRead();
  assert.equal((await rbac.checkOperation('root', 'readDoc')).allowed, false);
});

test('parallel checks share one read and retry after a failed load', async () => {
  const { storage, rbac } = await createWorld();
  const reads = countReads(storage);
  storage.faults.failNextRead();
  const failed = await Promise.all([rbac.checkOperation('root', 'readDoc'), rbac.checkOperation('root', 'editDoc')]);
  assert.ok(failed.every((result) => !result.allowed && result.code === 'INTERNAL_ERROR'));
  assert.equal(reads(), 1);
  assert.equal((await rbac.checkOperation('root', 'readDoc')).allowed, true);
  assert.equal(reads(), 2);
});

function countReads(storage: StorageAdapter) {
  let reads = 0;
  const load = storage.loadDecisionSnapshot.bind(storage);
  storage.loadDecisionSnapshot = (scope, userId) => {
    reads += 1;
    return load(scope, userId);
  };
  return () => reads;
}

test('the local cache serves repeated checks and expires on the monotonic clock (STO-7, VAL-12)', async () => {
  const { rbac, storage, clock } = await createWorld();
  const reads = countReads(storage);
  await rbac.checkOperation('root', 'readDoc');
  await rbac.checkOperation('root', 'editDoc');
  assert.equal(reads(), 1);
  clock.set('2030-01-15T13:00:00Z');
  await rbac.checkOperation('root', 'readDoc');
  assert.equal(reads(), 1, 'a jump of the wall clock does not expire the entry');
  clock.advanceBy(29_999);
  await rbac.checkOperation('root', 'readDoc');
  assert.equal(reads(), 1);
  clock.advanceBy(1);
  await rbac.checkOperation('root', 'readDoc');
  assert.equal(reads(), 2);
});

test('cacheTtlMs 0 reads the store on every check', async () => {
  const { rbac, storage } = await createWorld({ cacheTtlMs: 0 });
  const reads = countReads(storage);
  await rbac.checkOperation('root', 'readDoc');
  await rbac.checkOperation('root', 'readDoc');
  assert.equal(reads(), 2);
});

test('temporary access ends inside a cached snapshot (STO-9)', async () => {
  const { rbac, storage, addUser, clock } = await createWorld();
  await addUser('ann', 'Reader', { endsAt: '2030-01-15T12:00:10Z' });
  const reads = countReads(storage);
  assert.equal((await rbac.checkOperation('ann', 'readDoc')).allowed, true);
  clock.advanceBy(10_000);
  assert.equal((await rbac.checkOperation('ann', 'readDoc')).allowed, false);
  assert.equal(reads(), 1);
});

test('a local change is visible at once, and guards never read the cache (STO-8, STO-10)', async () => {
  const { rbac, admin, addUser, roleId, storage, clock } = await createWorld();
  await addUser('ann', 'Reader');
  assert.equal((await rbac.checkOperation('ann', 'readDoc')).allowed, true);
  data(await admin.revokeRole('root', { userId: 'ann', roleId: roleId('Reader') }));
  assert.equal((await rbac.checkOperation('ann', 'readDoc')).allowed, false);

  const other = createRbac({ tenancy: 'single', catalog, operations, storage, clock });
  assert.equal((await rbac.checkOperation('manager', 'readDoc')).allowed, true);
  data(await other.admin.suspendUser('root', { userId: 'manager' }));
  assert.equal((await rbac.checkOperation('manager', 'readDoc')).allowed, true, 'cached for up to the TTL');
  assert.equal(code(await admin.listRoles('manager')), 'ACCOUNT_SUSPENDED');
});

test('a snapshot that loads during a change is not cached', async () => {
  const { rbac, admin, storage, addUser, roleId } = await createWorld();
  await addUser('ann', 'Reader');
  const load = storage.loadDecisionSnapshot.bind(storage);
  let release = (): void => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  storage.loadDecisionSnapshot = async (scope, userId) => {
    const snapshot = await load(scope, userId);
    await held;
    return snapshot;
  };
  const slow = rbac.checkOperation('ann', 'readDoc');
  data(await admin.revokeRole('root', { userId: 'ann', roleId: roleId('Reader') }));
  release();
  await slow;
  assert.equal((await rbac.checkOperation('ann', 'readDoc')).allowed, false);
});

test('the cache stays within maxEntries (RES-3)', async () => {
  const { storage, clock } = await createWorld();
  const reads = countReads(storage);
  const rbac = createRbac({ tenancy: 'single', catalog, operations, storage, clock, cache: { maxEntries: 2 } });
  for (const user of ['a', 'b', 'a', 'c', 'a', 'b']) await rbac.checkOperation(user, 'readDoc');
  assert.equal(reads(), 4, 'c pushes out b, the least recently used');
});

test('a shared cache returning another account at the same revision forces a fresh read', async () => {
  const { storage, clock } = await createWorld();
  let entry: string | null = null;
  const store: ExternalCache = {
    get: async () => entry,
    set: async (_, value) => {
      entry = value;
    },
    delete: async () => {
      entry = null;
    },
  };
  const errors: unknown[] = [];
  const rbac = createRbac({
    tenancy: 'single',
    catalog,
    operations,
    storage,
    clock,
    cache: { mode: 'shared', store },
    onError: (error) => errors.push(error),
  });
  const reads = countReads(storage);
  assert.equal((await rbac.checkOperation('root', 'readDoc')).allowed, true);
  assert.equal((await rbac.checkOperation('unknown', 'readDoc')).allowed, false);
  assert.equal((await rbac.checkOperation('unknown', 'readDoc')).allowed, false);
  assert.equal(reads(), 2);
  assert.equal(errors.length, 1);
});

test('the shared mode sees a change of another instance at once (LIB-36, STO-8)', async () => {
  const { storage, clock, admin, addUser, roleId } = await createWorld();
  await addUser('ann', 'Reader');
  const entries = new Map<string, string>();
  const errors: unknown[] = [];
  const store: ExternalCache = {
    get: async (key) => entries.get(key) ?? null,
    set: async (key, value) => void entries.set(key, value),
    delete: async (key) => void entries.delete(key),
  };
  const reads = countReads(storage);
  const config = { tenancy: 'single', catalog, operations, storage, clock } as const;
  const shared = createRbac({ ...config, cache: { mode: 'shared', store }, onError: (error) => errors.push(error) });
  assert.equal((await shared.checkOperation('ann', 'readDoc')).allowed, true);
  assert.equal((await shared.checkOperation('ann', 'readDoc')).allowed, true);
  assert.equal(reads(), 1);

  for (const key of entries.keys()) entries.set(key, '{"broken":');
  assert.equal((await shared.checkOperation('ann', 'readDoc')).allowed, true, 'a damaged entry is loaded again');
  assert.equal(errors.length, 1);

  data(await admin.revokeRole('root', { userId: 'ann', roleId: roleId('Reader') }));
  assert.equal((await shared.checkOperation('ann', 'readDoc')).allowed, false);

  store.get = async () => {
    throw new Error('cache down');
  };
  assert.equal((await shared.checkOperation('root', 'readDoc')).allowed, true, 'the store still answers');
});

test('createRbac refuses a bad configuration at startup (LIB-17)', () => {
  const storage = createMemoryAdapter();
  const good = { tenancy: 'single', catalog, operations, storage } as const;
  const bad = (extra: object) => () => createRbac({ ...good, ...extra } as typeof good);
  assert.throws(bad({ cacheTtlMs: -1 }), /cacheTtlMs/);
  assert.throws(bad({ cacheTtlMs: Number.NaN }), /cacheTtlMs/);
  assert.throws(bad({ ownerPolicy: 'some' }), /ownerPolicy/);
  assert.throws(bad({ removalPolicy: 'loose' }), /removalPolicy/);
  assert.throws(bad({ supportAccess: 'consent' }), /supportAccess/);
  assert.throws(bad({ tenancy: 'none' }), /tenancy/);
  assert.throws(bad({ storage: createMemoryAdapter({ tenancy: 'multi' }) }), /storage/);
  assert.throws(bad({ cache: { maxEntries: 0 } }), /maxEntries/);
  assert.throws(bad({ cacheTtl: 5 }), /cacheTtl/);
  assert.throws(bad({ clock: {} }), /clock/);
});

test('explain shows why, to System Admins and in local development only (LIB-22)', async () => {
  const { rbac, addUser, admin } = await createWorld();
  await addUser('ann', 'Reader', { startsAt: '2030-02-01T00:00:00Z' });
  data(await admin.grantPermission('root', { userId: 'ann', feature: 'docs', action: 'edit', reason: 'x' }));

  assert.equal(code(await rbac.explain('ann', 'editDoc')), 'SYSTEM_ROLE_RESTRICTED');
  assert.equal(code(await rbac.explain('ann', 'editDoc', { requestedBy: 'manager' })), 'SYSTEM_ROLE_RESTRICTED');
  const trace = data(await rbac.explain('ann', 'editDoc', { requestedBy: 'root' }));
  assert.equal(trace.decision.allowed, false);
  assert.equal(trace.userStatus, 'active');
  const [view, edit] = trace.permissions;
  assert.deepEqual([view?.action, view?.granted, view?.gate], ['view', false, 'on']);
  assert.deepEqual(
    view?.sources.map((s) => [s.type, s.name, s.state]),
    [['role', 'Reader', 'scheduled']],
  );
  assert.deepEqual([edit?.action, edit?.granted], ['edit', true]);

  process.env['NODE_ENV'] = 'development';
  try {
    assert.equal(code(await rbac.explain('ann', 'editDoc')), 'OK');
  } finally {
    delete process.env['NODE_ENV'];
  }
});

test('a job checks the person who started it again when it runs (DEC-11)', async () => {
  const { rbac, admin, addUser } = await createWorld();
  await addUser('ann', 'Reader');
  const queued = JSON.stringify(rbac.asJob({ actorId: 'worker', onBehalfOf: 'ann' }).actor);
  const { actorId, onBehalfOf } = JSON.parse(queued) as { actorId: string; onBehalfOf: string };
  const job = rbac.asJob({ actorId, onBehalfOf });
  assert.equal((await job.checkOperation('readDoc')).allowed, true);
  data(await admin.suspendUser('root', { userId: 'ann' }));
  assert.equal((await job.checkOperation('readDoc')).allowed, false);
  await assert.rejects(job.assertAllowed('readDoc'), RbacDeniedError);
  assert.throws(() => rbac.asJob({ actorId: '' }), TypeError);
});

test('a live connection closes once when access ends (DEC-12)', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { rbac, admin, addUser } = await createWorld();
  await addUser('ann', 'Reader');
  const codes: string[] = [];
  const guard = rbac.createConnectionGuard({
    userId: 'ann',
    operation: 'readDoc',
    onDenied: (decision) => codes.push(decision.code),
  });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(30_000);
  await settle();
  assert.deepEqual(codes, []);
  data(await admin.suspendUser('root', { userId: 'ann' }));
  t.mock.timers.tick(30_000);
  await settle();
  t.mock.timers.tick(90_000);
  await settle();
  assert.deepEqual(codes, ['ACCOUNT_SUSPENDED']);
  guard.stop();
  guard.stop();
});

test('a connection check that hangs counts as a denial (FLT-10)', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const storage = createMemoryAdapter();
  const rbac = createRbac({ tenancy: 'single', catalog, operations, storage, clock: createFakeClock(NOW) });
  storage.loadDecisionSnapshot = () => new Promise(() => {});
  const codes: string[] = [];
  rbac.createConnectionGuard({ userId: 'x', operation: 'readDoc', onDenied: (decision) => codes.push(decision.code) });
  t.mock.timers.tick(60_000);
  assert.deepEqual(codes, ['INTERNAL_ERROR']);
});
