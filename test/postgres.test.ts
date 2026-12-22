import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type pg from 'pg';
import type { MultiTenantStorageAdapter, Scope } from 'propylon';
import { createPostgresAdapter } from 'propylon/postgres';
import { runConformanceSuite } from 'propylon/testing';
import { startTestServer, type TestServer } from './postgres-server.ts';

const APP: Scope = { kind: 'app' };
const PLATFORM: Scope = { kind: 'platform' };

const TABLES = ['scopes', 'accounts', 'members', 'roles', 'assignments', 'grants', 'features', 'audit_log'];
const TENANT_TABLES = ['platform_features', 'entitlements', 'support_sessions', 'invitations'];

const allTables = (names: readonly string[]): string => names.map((name) => `propylon_${name}`).join(', ');

// The parent test keeps the server alive until the last case. A root-level `after` would run between two cases.
test('PostgreSQL', async (t) => {
  const server = await startTestServer();
  try {
    await runCases(t, server);
  } finally {
    await server.stop();
  }
});

async function runCases(t: TestContext, server: TestServer): Promise<void> {
  await server.migrate('single', ['single/001_init.sql']);
  await server.migrate('multi', ['multi/001_init.sql']);
  await server.migrate('rls', ['multi/001_init.sql', 'multi-rls/001_row_security.sql']);

  const single = server.createPool('single');
  const multi = server.createPool('multi');
  const rlsOwner = server.createPool('rls');

  await server.createUser('app');
  await rlsOwner.query('GRANT USAGE ON SCHEMA rls TO app');
  await rlsOwner.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${allTables([...TABLES, ...TENANT_TABLES])} TO app`);
  await rlsOwner.query('REVOKE UPDATE, DELETE ON propylon_audit_log FROM app');
  const rls = server.createPool('rls', 'app');

  async function emptySingle() {
    await single.query(`TRUNCATE ${allTables(TABLES)}`);
    return createPostgresAdapter({ pool: single });
  }

  async function emptyMulti(owner: pg.Pool, pool = owner): Promise<MultiTenantStorageAdapter> {
    await owner.query(`TRUNCATE ${allTables([...TABLES, ...TENANT_TABLES])}`);
    return createPostgresAdapter({ pool, tenancy: 'multi' });
  }

  const named = (prefix: string) => (name: string, run: () => Promise<void>) => t.test(`${prefix} ${name}`, run);

  await runConformanceSuite({ tenancy: 'single', createAdapter: emptySingle, test: named('postgres') });
  await runConformanceSuite({ tenancy: 'multi', createAdapter: () => emptyMulti(multi), test: named('postgres') });
  await runConformanceSuite({
    tenancy: 'multi',
    createAdapter: () => emptyMulti(rlsOwner, rls),
    test: named('postgres with row security'),
  });

  const member = (id: string) =>
    ({ id, signInName: id, status: 'active', version: 1, defaultRolePending: false }) as const;

  async function withTwoTenants(owner: pg.Pool, pool: pg.Pool): Promise<MultiTenantStorageAdapter> {
    const storage = await emptyMulti(owner, pool);
    await storage.seedScope(PLATFORM, (tx) => tx.insertUser(member('staff')));
    for (const id of ['a', 'b']) {
      const created = await storage.createTenantAtomically(
        { id, name: id, status: 'active' },
        async (_platform, tx) => {
          await tx.insertUser(member(`user-${id}`));
          const base = { description: '', isSystem: false, isDefault: false, permissions: {}, version: 1 };
          await tx.insertRole({ id: `role-${id}`, name: 'Reader', ...base });
        },
      );
      assert.equal(created.ok, true);
    }
    return storage;
  }

  await t.test('LIB-33: the migrations can run again without a change', async () => {
    await server.migrate('single', ['single/001_init.sql']);
    await server.migrate('rls', ['multi/001_init.sql', 'multi-rls/001_row_security.sql']);
  });

  await t.test('LIB-33: the database refuses a reference to a role of another tenant', async () => {
    await withTwoTenants(multi, multi);
    const insert = `INSERT INTO propylon_assignments (tenant_id, id, user_id, role_id, given_by)
                    VALUES ('a', 'x', 'user-a', $1, 'setup')`;
    await assert.rejects(multi.query(insert, ['role-b']), { code: '23503' });
    await multi.query(insert, ['role-a']);
  });

  await t.test('STO-12: the database refuses a period that never ends in the text form of a date', async () => {
    await withTwoTenants(multi, multi);
    const insert = `INSERT INTO propylon_assignments (tenant_id, id, user_id, role_id, given_by, starts_at)
                    VALUES ('a', 'x', 'user-a', 'role-a', 'setup', 'infinity')`;
    await assert.rejects(multi.query(insert), { code: '23514' });
  });

  await t.test('LIB-34: with row security, a query without a tenant condition sees one tenant', async () => {
    await withTwoTenants(rlsOwner, rls);
    const client = await rls.connect();
    try {
      assert.equal((await client.query('SELECT * FROM propylon_roles')).rowCount, 0);
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.tenant_id', 'a', true)`);
      const { rows } = await client.query('SELECT id FROM propylon_roles');
      assert.deepEqual(rows, [{ id: 'role-a' }]);
      assert.equal((await client.query(`UPDATE propylon_roles SET name = 'x' WHERE tenant_id = 'b'`)).rowCount, 0);
      await assert.rejects(
        client.query(`INSERT INTO propylon_features (tenant_id, key, status, version) VALUES ('b', 'docs', 'on', 1)`),
        { code: '42501' },
      );
      await client.query('ROLLBACK');
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.tenant_id', 'a', true)`);
      await assert.rejects(
        client.query(`UPDATE propylon_scopes SET access_revision = 0 WHERE tenant_id = '@platform'`),
        { code: '42501' },
      );
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  await t.test('LIB-34: the tenant of one transaction does not stay on the connection', async () => {
    const storage = await withTwoTenants(rlsOwner, rls);
    await storage.loadDecisionSnapshot({ kind: 'tenant', tenantId: 'a' }, 'user-a');
    const { rows } = await rls.query(`SELECT current_setting('app.tenant_id', true) AS id`);
    assert.ok(rows[0].id === '' || rows[0].id === null);
  });

  await t.test('LOG-15: with the documented rights, the app cannot change or delete an audit entry', async () => {
    await assert.rejects(rls.query(`UPDATE propylon_audit_log SET actor_id = 'x'`), { code: '42501' });
    await assert.rejects(rls.query('DELETE FROM propylon_audit_log'), { code: '42501' });
  });

  await t.test('LIB-35: a statement that takes too long stops, and the connection can be used again', async () => {
    await emptySingle();
    const storage = createPostgresAdapter({ pool: single, statementTimeoutMs: 100 });
    await storage.seedScope(APP, (tx) => tx.insertUser(member('ann')));
    const blocker = await single.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('LOCK TABLE propylon_members IN ACCESS EXCLUSIVE MODE');
      await assert.rejects(storage.loadDecisionSnapshot(APP, 'ann'), { code: '57014' });
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
    }
    assert.equal((await storage.loadDecisionSnapshot(APP, 'ann')).user?.id, 'ann');
    assert.equal((await single.query('SHOW statement_timeout')).rows[0].statement_timeout, '0');
  });

  await t.test('LIB-35: hostile text stays data', async () => {
    const storage = await emptySingle();
    const id = `x'); DROP TABLE propylon_members; --`;
    await storage.seedScope(APP, (tx) => tx.insertUser(member(id)));
    assert.equal((await storage.loadDecisionSnapshot(APP, id)).user?.signInName, id);
    assert.equal((await storage.loadDecisionSnapshot(APP, `' OR 1=1 --`)).user, null);
  });

  await t.test(
    'a lost connection during a change fails the call and saves nothing, and the pool recovers',
    async () => {
      const storage = await emptySingle();
      await storage.seedScope(APP, (tx) => tx.insertUser(member('ann')));
      const change = storage.runAtomicScopeChange(APP, async (tx) => {
        await tx.setFeatureStatus('docs', 'on');
        await single.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE state = 'idle in transaction' AND pid <> pg_backend_pid()`,
        );
        await new Promise((resolve) => setTimeout(resolve, 100));
        await tx.setFeatureStatus('mail', 'on');
      });
      await assert.rejects(change);
      assert.deepEqual((await storage.loadDecisionSnapshot(APP, 'ann')).features, []);
      assert.equal(single.totalCount - single.idleCount, 0);
    },
  );

  await t.test('a refused write is a conflict also when the change hides the error', async () => {
    const storage = await emptySingle();
    await storage.seedScope(APP, (tx) => tx.insertUser(member('ann')));
    const result = await storage.runAtomicScopeChange(APP, async (tx) => {
      await tx.setFeatureStatus('docs', 'on');
      await tx.insertUser(member('ann')).catch(() => {});
    });
    assert.deepEqual(result, { ok: false, code: 'CONFLICT' });
  });

  await t.test('a failed read reaches the caller also when the change hides it', async () => {
    const storage = await emptySingle();
    await storage.seedScope(APP, (tx) => tx.insertUser(member('ann')));
    const change = storage.runAtomicScopeChange(APP, (tx) => tx.getUser('\0').catch(() => null));
    await assert.rejects(change, { code: '22021' });
  });

  await t.test('dates that only PostgreSQL understands are refused', async () => {
    const storage = await withTwoTenants(multi, multi);
    const base = { userId: 'user-a', roleId: 'role-a', startsAt: null, givenBy: 'x', revokedAt: null, revokedBy: null };
    for (const endsAt of ['tomorrow', 'infinity', '2030-01-01', '2030-01-01T00:00:00']) {
      const change = storage.runAtomicScopeChange({ kind: 'tenant', tenantId: 'a' }, (tx) =>
        tx.insertAssignment({ id: 'x', endsAt, ...base }),
      );
      await assert.rejects(change, TypeError, endsAt);
    }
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
    await assert.rejects(
      storage.runAtomicScopeChange(APP, (tx) => tx.setFeatureStatus('docs', 'on')),
      /Run the setup first/,
    );
  });

  await t.test('the adapter does not depend on how the pool reads dates and numbers', async () => {
    await withTwoTenants(multi, multi);
    const pool = server.createPool('multi');
    pool.on('connect', (client) => client.setTypeParser(114, (value) => `text ${value}`));
    const storage = createPostgresAdapter({ pool, tenancy: 'multi' });
    const snapshot = await storage.loadDecisionSnapshot({ kind: 'tenant', tenantId: 'a' }, 'user-a');
    assert.equal(snapshot.scopeRevision, 1);
  });

  await t.test('invalid options are refused', () => {
    assert.throws(() => createPostgresAdapter({ pool: {} as never }), TypeError);
    for (const statementTimeoutMs of [0, -1, 1.5, Number.NaN, Infinity]) {
      assert.throws(() => createPostgresAdapter({ pool: single, statementTimeoutMs }), TypeError);
    }
    assert.throws(() => createPostgresAdapter({ pool: single, tenancy: 'other' as never }), TypeError);
  });
}
