import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Document, MongoClient } from 'mongodb';
import type { MultiTenantStorageAdapter, Scope, StorageAdapter } from 'propylon';
import { createMongoAdapter } from 'propylon/mongodb';
import { runConformanceSuite } from 'propylon/testing';
import { startTestServer, whyNoDocker, type TestServer } from './mongodb-server.ts';

const APP: Scope = { kind: 'app' };
const PLATFORM: Scope = { kind: 'platform' };
const TENANT_A: Scope = { kind: 'tenant', tenantId: 'a' };

const member = (id: string) =>
  ({ id, signInName: id, status: 'active', version: 1, defaultRolePending: false }) as const;

const newRole = (id: string, name: string) =>
  ({ id, name, description: '', isSystem: false, isDefault: false, permissions: {}, version: 1 }) as const;

test('MongoDB', { skip: await whyNoDocker() }, async (t) => {
  const server = await startTestServer();
  try {
    await runCases(t, server);
  } finally {
    await server.stop();
  }
});

test('MongoDB without a replica set is refused, and nothing is saved', { skip: await whyNoDocker() }, async () => {
  const server = await startTestServer({ replicaSet: false });
  try {
    const storage = createMongoAdapter({ client: await server.connect(), databaseName: 'app' });
    await assert.rejects(
      storage.seedScope(APP, (tx) => tx.insertUser(member('ann'))),
      /replica set/i,
    );
  } finally {
    await server.stop();
  }
});

async function runCases(t: TestContext, server: TestServer): Promise<void> {
  const client = await server.connect();
  const admin = client.db('admin');

  /** The indexes stay, because a test that creates them each time takes far longer. */
  async function empty(databaseName: string): Promise<void> {
    const db = client.db(databaseName);
    const collections = await db.listCollections({}, { nameOnly: true }).toArray();
    await Promise.all(collections.map(({ name }) => db.collection(name).deleteMany({})));
  }

  async function emptySingle(from: MongoClient = client): Promise<StorageAdapter> {
    await empty('single');
    return createMongoAdapter({ client: from, databaseName: 'single' });
  }

  async function emptyMulti(): Promise<MultiTenantStorageAdapter> {
    await empty('multi');
    return createMongoAdapter({ client, databaseName: 'multi', tenancy: 'multi' });
  }

  async function withAnn(from?: MongoClient): Promise<StorageAdapter> {
    const storage = await emptySingle(from);
    assert.equal((await storage.seedScope(APP, (tx) => tx.insertUser(member('ann')))).ok, true);
    return storage;
  }

  async function withTwoTenants(): Promise<MultiTenantStorageAdapter> {
    const storage = await emptyMulti();
    await storage.seedScope(PLATFORM, (tx) => tx.insertUser(member('staff')));
    for (const id of ['a', 'b']) {
      const created = await storage.createTenantAtomically(
        { id, name: id, status: 'active' },
        async (_platform, tx) => {
          await tx.insertUser(member(`user-${id}`));
          await tx.insertRole(newRole(`role-${id}`, 'Reader'));
        },
      );
      assert.equal(created.ok, true);
    }
    return storage;
  }

  /** Makes the server fail for real. `mode` says how often. */
  async function whileFailing(point: Document, work: () => Promise<void>): Promise<void> {
    await admin.command(point);
    try {
      await work();
    } finally {
      await admin.command({ configureFailPoint: point['configureFailPoint'], mode: 'off' });
    }
  }

  const named = (name: string, run: () => Promise<void>) => t.test(`mongodb ${name}`, run);
  await runConformanceSuite({ tenancy: 'single', createAdapter: () => emptySingle(), test: named });
  await runConformanceSuite({ tenancy: 'multi', createAdapter: emptyMulti, test: named });

  await t.test('the setup creates the unique indexes, and can run again', async () => {
    const storage = await withAnn();
    assert.equal((await storage.seedScope(APP, (tx) => tx.setFeatureStatus('docs', 'on'))).ok, true);
    const roles = client.db('single').collection('propylon_roles');
    const role = { scopeId: '@app', isSystem: false, isDefault: false };
    await roles.insertOne({ ...role, id: '1', nameKey: 'reader' });
    await assert.rejects(roles.insertOne({ ...role, id: '2', nameKey: 'reader' }), { code: 11000 });
  });

  await t.test('a check reads every collection through an index', async () => {
    const storage = await withTwoTenants();
    const feature = { key: 'docs', status: 'on', previewTenants: [], defaultTenantStatus: 'on' };
    await storage.runAtomicScopeChange(PLATFORM, async (tx) => tx.platform?.setPlatformFeature(feature));
    const watched = await server.connect({ monitorCommands: true });
    const commands: Document[] = [];
    watched.on('commandStarted', ({ commandName, command }) => {
      if (commandName === 'aggregate') commands.push(command as Document);
    });
    const watching = createMongoAdapter({ client: watched, databaseName: 'multi', tenancy: 'multi' });
    assert.equal((await watching.loadDecisionSnapshot(TENANT_A, 'user-a')).user?.id, 'user-a');
    assert.equal(commands.length, 1, 'one query, so a snapshot shows one moment');
    assert.equal(commands[0]?.['readConcern'].level, 'snapshot');
    const { pipeline } = commands[0] as Document;
    const scopes = client.db('multi').collection('propylon_scopes');
    const { stages } = await scopes.aggregate(pipeline as Document[]).explain('executionStats');
    const indexes = Object.fromEntries(
      (stages as Document[]).flatMap((stage) =>
        stage['$lookup'] === undefined ? [] : [[stage['$lookup'].as, stage['indexesUsed'].join()]],
      ),
    );
    assert.deepEqual(indexes, {
      scope: '_id_',
      account: '_id_',
      member: 'scopeId_1_id_1',
      features: 'scopeId_1_key_1',
      assignments: 'scopeId_1_userId_1_roleId_1',
      grants: 'scopeId_1_userId_1_featureKey_1_action_1',
      staff: 'scopeId_1_id_1',
      sessions: 'scopeId_1_staffId_1',
      // The features of the platform are the same for every tenant, so all of them are read.
      platformFeatures: '',
      entitlements: 'scopeId_1_id_1',
    });
  });

  await t.test('two changes in one scope that write different records do not both succeed', async () => {
    const storage = await withAnn();
    const result = await storage.runAtomicScopeChange(APP, async (tx) => {
      await tx.getUser('ann');
      assert.equal((await storage.runAtomicScopeChange(APP, (other) => other.setFeatureStatus('mail', 'on'))).ok, true);
      await tx.setFeatureStatus('docs', 'on');
    });
    assert.deepEqual(result, { ok: false, code: 'CONFLICT' });
    assert.deepEqual(
      (await storage.loadDecisionSnapshot(APP, 'ann')).features.map(({ key }) => key),
      ['mail'],
    );
  });

  await t.test('every tenant collides with a platform change, also one that is not saved yet', async () => {
    const storage = await withTwoTenants();
    const tenants = Array.from({ length: 12 }, (_, index) => `t${index}`);
    for (const id of tenants) {
      const tenant = { id, name: id, status: 'active' } as const;
      assert.equal(
        (await storage.createTenantAtomically(tenant, async (_p, tx) => tx.setFeatureStatus('x', 'on'))).ok,
        true,
      );
    }
    for (const tenantId of tenants) {
      const result = await storage.runAtomicScopeChange({ kind: 'tenant', tenantId }, async (tx) => {
        await tx.getScope();
        const platform = await storage.runAtomicScopeChange(PLATFORM, (p) => p.setFeatureStatus('x', 'on'));
        assert.equal(platform.ok, true);
        await tx.setFeatureStatus('x', 'off');
      });
      assert.deepEqual(result, { ok: false, code: 'CONFLICT' }, tenantId);
    }
  });

  await t.test('changes in two tenants do not disturb each other', async () => {
    const storage = await withTwoTenants();
    const result = await storage.runAtomicScopeChange(TENANT_A, async (tx) => {
      await tx.getScope();
      const scopeB: Scope = { kind: 'tenant', tenantId: 'b' };
      assert.equal((await storage.runAtomicScopeChange(scopeB, (b) => b.setFeatureStatus('docs', 'on'))).ok, true);
      await tx.setFeatureStatus('docs', 'on');
    });
    assert.equal(result.ok, true);
  });

  await t.test('LIB-35: a query that takes too long stops, and the store can be used again', async () => {
    const storage = await withAnn();
    await whileFailing({ configureFailPoint: 'maxTimeAlwaysTimeOut', mode: 'alwaysOn' }, async () => {
      await assert.rejects(storage.loadDecisionSnapshot(APP, 'ann'), { code: 50 });
      await assert.rejects(storage.readAuditLog(APP, { limit: 1 }), { code: 50 });
      await assert.rejects(
        storage.runAtomicScopeChange(APP, (tx) => tx.getUser('ann')),
        { code: 50 },
      );
    });
    assert.equal((await storage.loadDecisionSnapshot(APP, 'ann')).user?.id, 'ann');
  });

  await t.test('LIB-35: hostile text and hostile objects stay data', async () => {
    const id = `$where'; db.dropDatabase() //`;
    const storage = await emptySingle();
    await storage.seedScope(APP, async (tx) => {
      await tx.insertUser(member(id));
      await tx.insertRole({ ...newRole('role', '$name'), permissions: { '$set.a': ['view'], 'a.b': ['$ne'] } });
    });
    assert.equal((await storage.loadDecisionSnapshot(APP, id)).user?.signInName, id);
    const roles = await storage.runAtomicScopeChange(APP, (tx) => tx.listRoles());
    assert.deepEqual(roles.ok && roles.data[0]?.permissions, { '$set.a': ['view'], 'a.b': ['$ne'] });
    // A caller without types can pass anything here.
    const anybody = { $ne: null } as unknown as string;
    assert.equal((await storage.loadDecisionSnapshot(APP, anybody)).user, null);
    const reading = await storage.runAtomicScopeChange(APP, async (tx) => [
      await tx.getUser(anybody),
      await tx.findIdentities(anybody, 'nobody'),
      await tx.listAssignments({ userId: anybody }),
    ]);
    assert.deepEqual(reading, { ok: true, data: [null, [], []] });
  });

  await t.test(
    'a lost connection during a change fails the call and saves nothing, and the store recovers',
    async () => {
      const storage = await withAnn();
      const data = { failCommands: ['update'], closeConnection: true };
      await whileFailing({ configureFailPoint: 'failCommand', mode: { skip: 1 }, data }, async () => {
        const change = storage.runAtomicScopeChange(APP, async (tx) => {
          await tx.setFeatureStatus('docs', 'on');
          await tx.setFeatureStatus('mail', 'on');
        });
        await assert.rejects(change);
      });
      assert.deepEqual((await storage.loadDecisionSnapshot(APP, 'ann')).features, []);
    },
  );

  await t.test('a commit that loses its answer a few times is sent again', async () => {
    const storage = await withAnn();
    const data = { failCommands: ['commitTransaction'], closeConnection: true };
    await whileFailing({ configureFailPoint: 'failCommand', mode: { times: 4 }, data }, async () => {
      const result = await storage.runAtomicScopeChange(APP, (tx) => tx.setFeatureStatus('docs', 'on'));
      assert.equal(result.ok, true);
    });
    const { features, scopeRevision } = await storage.loadDecisionSnapshot(APP, 'ann');
    assert.deepEqual([features, scopeRevision], [[{ key: 'docs', status: 'on', version: 1 }], 2]);
  });

  await t.test('a commit that never gets an answer is an error, and never a conflict', async () => {
    // Its own database, because the server keeps such a transaction open for a minute.
    await empty('lost');
    const storage = createMongoAdapter({ client, databaseName: 'lost', operationTimeoutMs: 1_000 });
    await storage.seedScope(APP, (tx) => tx.insertUser(member('ann')));
    const data = { failCommands: ['commitTransaction'], closeConnection: true };
    await whileFailing({ configureFailPoint: 'failCommand', mode: 'alwaysOn', data }, async () => {
      await assert.rejects(storage.runAtomicScopeChange(APP, (tx) => tx.setFeatureStatus('docs', 'on')));
    });
  });

  await t.test('a refused write is a conflict also when the change hides the error', async () => {
    const storage = await withAnn();
    const hiding = (work: Parameters<typeof storage.runAtomicScopeChange>[1]) =>
      storage.runAtomicScopeChange(APP, async (tx) => {
        await tx.setFeatureStatus('docs', 'on');
        await work(tx).catch(() => {});
      });
    const conflict = { ok: false, code: 'CONFLICT' };
    assert.deepEqual(await hiding((tx) => tx.insertUser(member('ann'))), conflict);
    const period = { startsAt: null, endsAt: null, givenBy: 'x', revokedAt: null, revokedBy: null };
    const broken = { id: 'x', userId: 'ann', roleId: 'ghost', ...period };
    assert.deepEqual(await hiding((tx) => tx.insertAssignment(broken)), conflict);
    assert.deepEqual((await storage.loadDecisionSnapshot(APP, 'ann')).features, []);
  });

  await t.test('a failed read reaches the caller also when the change hides it', async () => {
    const storage = await withAnn();
    const data = { failCommands: ['find'], errorCode: 8000 };
    await whileFailing({ configureFailPoint: 'failCommand', mode: { times: 1 }, data }, async () => {
      const change = storage.runAtomicScopeChange(APP, (tx) => tx.getUser('ann').catch(() => null));
      await assert.rejects(change, { code: 8000 });
    });
  });

  await t.test('dates without an offset are refused', async () => {
    const storage = await withTwoTenants();
    const base = { userId: 'user-a', roleId: 'role-a', startsAt: null, givenBy: 'x', revokedAt: null, revokedBy: null };
    for (const endsAt of ['tomorrow', '2030-01-01', '2030-01-01T00:00:00']) {
      const change = storage.runAtomicScopeChange(TENANT_A, (tx) => tx.insertAssignment({ id: 'x', endsAt, ...base }));
      await assert.rejects(change, TypeError, endsAt);
    }
  });

  await t.test('a role with only ended records can be deleted', async () => {
    const storage = await withTwoTenants();
    const now = '2030-01-01T00:00:00.000Z';
    const base = { startsAt: null, givenBy: 'x', revokedAt: null, revokedBy: null };
    const result = await storage.runAtomicScopeChange(TENANT_A, async (tx) => {
      await tx.insertAssignment({ id: 'x', userId: 'user-a', roleId: 'role-a', endsAt: now, ...base });
      await tx.deleteRole('role-a', now);
      return [await tx.listAssignments({}), await tx.listRoles()];
    });
    assert.deepEqual(result, { ok: true, data: [[], []] });
  });

  await t.test('a change cannot be used after it ended', async () => {
    const storage = await emptySingle();
    const kept = await storage.seedScope(APP, async (tx) => {
      await tx.insertUser(member('ann'));
      return tx;
    });
    assert.ok(kept.ok);
    await assert.rejects(kept.data.getUser('ann'), /ended/);
  });

  await t.test('a write before the setup says what is missing', async () => {
    const storage = await emptySingle();
    const change = storage.runAtomicScopeChange(APP, (tx) => tx.setFeatureStatus('docs', 'on'));
    await assert.rejects(change, /Run the setup first/);
  });

  await t.test('the adapter does not depend on how the client reads and writes values', async () => {
    const odd = await server.connect({
      promoteValues: false,
      ignoreUndefined: true,
      readPreference: 'secondaryPreferred',
      writeConcern: { w: 1 },
    });
    const storage = await withAnn(odd);
    const { scopeRevision, user } = await storage.loadDecisionSnapshot(APP, 'ann');
    assert.deepEqual([scopeRevision, user], [1, member('ann')]);
    assert.deepEqual(await storage.getRevisions?.(APP), { scopeRevision: 1, platformRevision: null });
  });

  await t.test('invalid options are refused', () => {
    assert.throws(() => createMongoAdapter({ client: {} as never }), TypeError);
    for (const operationTimeoutMs of [0, -1, 1.5, Number.NaN, Infinity]) {
      assert.throws(() => createMongoAdapter({ client, operationTimeoutMs }), TypeError);
    }
    assert.throws(() => createMongoAdapter({ client, tenancy: 'other' as never }), TypeError);
  });
}
