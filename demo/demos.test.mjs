import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { findDifferences } from './sync.mjs';

const TSX = ['node_modules/tsx/dist/cli.mjs', 'server/main.ts'];
const DEMOS = {
  express: { port: 4001, command: TSX },
  fastify: { port: 4002, command: TSX },
  hono: { port: 4003, command: TSX },
  next: {
    port: 4004,
    command: ['node_modules/next/dist/bin/next', 'dev', 'server', '--hostname', '127.0.0.1', '--port', '4004'],
  },
  nest: { port: 4005, command: TSX },
};
const FEATURES = ['invoices', 'customers', 'products', 'orders', 'reports'];

test('the shared files are the same in every demo', async () => {
  assert.deepEqual(await findDifferences(), [], 'Run "node demo/sync.mjs"');
});

/** Starts one server and returns the helpers that talk to it. */
async function start(t, name, { port, command }) {
  const cwd = fileURLToPath(new URL(name, import.meta.url));
  const server = spawn(process.execPath, command, { cwd, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  t.after(() => server.kill());
  let output = '';
  server.stdout.on('data', (chunk) => (output += chunk));
  server.stderr.on('data', (chunk) => (output += chunk));

  async function call(token, method, path, body) {
    const response = await fetch(`http://127.0.0.1:${port}/api/${path}`, {
      method,
      headers: {
        ...(token && { authorization: `Bearer ${token}` }),
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(30_000),
    });
    return { status: response.status, body: await response.json() };
  }
  const status = async (...request) => (await call(...request)).status;
  const read = async (token, path) => {
    const reply = await call(token, 'GET', path);
    assert.equal(reply.status, 200, path);
    return reply.body;
  };

  const deadline = performance.now() + 60_000;
  for (;;) {
    assert.equal(server.exitCode, null, output);
    assert.ok(performance.now() < deadline, `${name} did not start:\n${output}`);
    try {
      await call(null, 'GET', 'accounts');
      break;
    } catch {
      // The server is not listening yet.
      await delay(200);
    }
  }

  const signIn = async (userId) => (await call(null, 'POST', 'sign-in', { userId })).body.token;
  return { call, status, read, signIn };
}

for (const [name, demo] of Object.entries(DEMOS)) {
  test(name, async (t) => {
    const { call, status, read, signIn } = await start(t, name, demo);
    const [admin, editor, viewer, auditor] = await Promise.all(['user-1', 'user-2', 'user-3', 'user-4'].map(signIn));

    await t.test('sign-in', async () => {
      assert.equal(await status(null, 'GET', 'me'), 401);
      assert.equal(await status('user-1', 'GET', 'me'), 401);
      assert.equal(await status(null, 'POST', 'sign-in', { userId: 'nobody' }), 404);
      assert.equal((await read(editor, 'me')).person.name, 'Editor');
    });

    await t.test('the five features', async () => {
      const item = { name: 'New row', detail: 'Test' };
      for (const feature of FEATURES) {
        assert.equal(await status(null, 'GET', feature), 401);
        assert.equal(await status(auditor, 'GET', feature), 403);
        assert.equal(await status(admin, 'POST', feature, { name: ' ', detail: 'x' }), 422);
        const created = await call(admin, 'POST', feature, item);
        assert.equal(created.status, 201);
        const path = `${feature}/${created.body.id}`;
        const isOpen = feature !== 'reports';
        assert.equal(await status(viewer, 'GET', feature), isOpen ? 200 : 403);
        assert.equal(await status(viewer, 'PUT', path, item), 403);
        assert.equal(await status(editor, 'PUT', path, item), isOpen ? 200 : 403);
        assert.equal(await status(editor, 'DELETE', path), 403);
        assert.equal(await status(admin, 'DELETE', path), 200);
        assert.equal(await status(admin, 'DELETE', path), 404);
      }
    });

    await t.test('feature states', async () => {
      const setReports = async (token, next) => {
        const { version } = (await read(admin, 'features')).find(({ key }) => key === 'reports');
        return status(token, 'PUT', 'features/reports', { status: next, expectedVersion: version });
      };
      assert.equal(await setReports(auditor, 'on'), 403);
      assert.equal(await setReports(admin, 'open'), 422);
      assert.equal(await setReports(admin, 'on'), 200);
      assert.equal(await status(editor, 'GET', 'reports'), 200);
      assert.equal(await setReports(admin, 'off'), 200);
      assert.equal(await status(admin, 'GET', 'reports'), 403);
      const stale = { status: 'on', expectedVersion: 1 };
      assert.equal(await status(admin, 'PUT', 'features/reports', stale), 409);
    });

    await t.test('roles and accounts', async () => {
      assert.equal(await status(editor, 'GET', 'users'), 403);
      assert.equal(await status(auditor, 'GET', 'users'), 200);
      assert.equal(await status(auditor, 'POST', 'roles', { name: 'Own role' }), 403);

      const role = await call(admin, 'POST', 'roles', {
        name: 'Billing',
        permissions: { invoices: ['view', 'delete'] },
      });
      assert.equal(role.status, 201);
      const person = { name: 'Billing clerk', email: 'billing@example.com', roleId: role.body.id };
      const user = await call(admin, 'POST', 'users', person);
      assert.equal(user.status, 201);
      assert.equal(await status(admin, 'POST', 'users', person), 409);
      const clerk = await signIn(user.body.id);
      assert.equal(await status(clerk, 'DELETE', `invoices/${(await read(admin, 'invoices'))[0].id}`), 200);

      const edit = { name: 'Billing', permissions: { orders: ['view'] }, expectedVersion: role.body.version };
      assert.equal(await status(admin, 'PUT', `roles/${role.body.id}`, edit), 200);
      assert.equal(await status(clerk, 'GET', 'invoices'), 403);
      assert.equal(await status(clerk, 'GET', 'orders'), 200);
      assert.equal(await status(admin, 'DELETE', `roles/${role.body.id}`), 409);

      const viewerRole = (await read(admin, 'roles')).find(({ name: roleName }) => roleName === 'Viewer');
      const endsAt = new Date(Date.now() + 60_000).toISOString();
      const roles = `users/${user.body.id}/roles`;
      assert.equal(await status(admin, 'POST', roles, { roleId: viewerRole.id, endsAt }), 201);
      assert.equal(await status(clerk, 'GET', 'invoices'), 200);
      assert.equal(await status(admin, 'DELETE', `${roles}/${viewerRole.id}`), 200);
      assert.equal(await status(clerk, 'GET', 'invoices'), 403);

      const account = `users/${user.body.id}/status`;
      assert.equal(await status(admin, 'PUT', account, { status: 'suspended' }), 200);
      assert.equal(await status(clerk, 'GET', 'orders'), 401);
      assert.equal(await status(null, 'POST', 'sign-in', { userId: user.body.id }), 403);
      assert.equal(await status(admin, 'PUT', account, { status: 'active' }), 200);
      assert.equal(await status(admin, 'PUT', 'users/user-1/status', { status: 'suspended' }), 403);
    });

    await t.test('audit logs', async () => {
      assert.equal(await status(viewer, 'GET', 'audit-logs'), 403);
      const newest = await read(auditor, 'audit-logs');
      assert.equal(newest.entries[0].operation, 'reactivate_user');
      assert.equal(newest.entries[0].actorId, 'user-1');
      const older = await read(auditor, `audit-logs?before=${newest.nextBeforeSequence}`);
      assert.ok(older.entries.length > 0);
      assert.ok(!newest.entries.some(({ id }) => id === older.entries[0].id));
      assert.equal(await status(auditor, 'GET', 'audit-logs?before=x'), 422);
    });
  });
}

test('multi-tenant', async (t) => {
  const { call, status, read, signIn } = await start(t, 'multi-tenant', { port: 4006, command: TSX });
  const [acme, globex, consultant, platform, support] = await Promise.all(
    ['acme-admin', 'globex-admin', 'consultant', 'platform-admin', 'support-agent'].map(signIn),
  );
  const workspacesOf = async (token) => (await read(token, 'workspaces')).workspaces.map(({ name }) => name);

  await t.test('each person opens only their own organizations', async () => {
    assert.equal(await status(null, 'GET', 'workspaces'), 401);
    assert.equal(await status(null, 'GET', 'platform/organizations'), 401);
    assert.equal(await status(null, 'GET', 't/acme/me'), 401);
    assert.deepEqual(await workspacesOf(acme), ['Acme']);
    assert.deepEqual(await workspacesOf(consultant), ['Acme', 'Globex']);
    assert.deepEqual(await workspacesOf(platform), ['Platform']);
    assert.deepEqual(await workspacesOf(support), ['Platform']);

    for (const path of ['me', 'invoices', 'users', 'roles', 'features', 'audit-logs', 'support-sessions']) {
      assert.equal(await status(globex, 'GET', `t/acme/${path}`), 403, path);
      assert.equal(await status(platform, 'GET', `t/acme/${path}`), 403, path);
      assert.equal(await status(acme, 'GET', `t/acme/${path}`), 200, path);
    }
    assert.equal(await status(acme, 'GET', 't/unknown/invoices'), 403);
    assert.equal(await status(acme, 'GET', 'platform/me'), 403);
    assert.equal(await status(acme, 'GET', 'platform/organizations'), 403);
  });

  await t.test('IDs of another organization do not work', async () => {
    const [invoice] = await read(acme, 't/acme/invoices');
    assert.equal(await status(globex, 'DELETE', `t/globex/invoices/${invoice.id}`), 404);
    const role = (await read(acme, 't/acme/roles')).find(({ name }) => name === 'Editor');
    assert.notEqual(await status(globex, 'POST', 't/globex/users/consultant/roles', { roleId: role.id }), 201);
    assert.equal(await status(globex, 'PUT', 't/globex/users/acme-admin/status', { status: 'suspended' }), 404);
    assert.equal((await read(acme, 't/acme/invoices')).length, 3);
  });

  await t.test('one person has a different role in each organization', async () => {
    const item = { name: 'New row', detail: 'Test' };
    assert.equal(await status(consultant, 'POST', 't/acme/invoices', item), 201);
    assert.equal(await status(consultant, 'POST', 't/globex/invoices', item), 403);
    assert.equal(await status(acme, 'PUT', 't/acme/users/consultant/status', { status: 'suspended' }), 200);
    assert.equal(await status(consultant, 'GET', 't/acme/invoices'), 403);
    assert.equal(await status(consultant, 'GET', 't/globex/invoices'), 200);
    assert.equal(await status(acme, 'PUT', 't/acme/users/consultant/status', { status: 'active' }), 200);
  });

  await t.test('plans, releases and organization settings', async () => {
    assert.equal(await status(globex, 'GET', 't/globex/orders'), 403);
    const plan = 'platform/organizations/globex/entitlements';
    assert.equal(await status(globex, 'POST', plan, { feature: 'orders', origin: 'Test' }), 403);
    const entitlement = await call(platform, 'POST', plan, { feature: 'orders', origin: 'Test' });
    assert.equal(entitlement.status, 201);
    assert.equal(await status(globex, 'GET', 't/globex/orders'), 200);

    const { version } = (await read(globex, 't/globex/features')).find(({ key }) => key === 'orders');
    const off = { status: 'off', expectedVersion: version };
    assert.equal(await status(globex, 'PUT', 't/globex/features/orders', off), 200);
    assert.equal(await status(globex, 'GET', 't/globex/orders'), 403);
    assert.equal(await status(acme, 'GET', 't/acme/orders'), 200);
    assert.equal(await status(platform, 'DELETE', `${plan}/${entitlement.body.id}`), 200);

    assert.equal(await status(platform, 'POST', plan, { feature: 'reports', origin: 'Test' }), 201);
    assert.equal(await status(globex, 'GET', 't/globex/reports'), 403);
    const reports = (await read(platform, 'platform/releases')).find(({ key }) => key === 'reports');
    const release = { previewTenants: ['acme', 'globex'], expectedVersion: reports.version };
    assert.equal(await status(platform, 'PUT', 'platform/releases/reports', release), 200);
    assert.equal(await status(globex, 'GET', 't/globex/reports'), 200);
  });

  await t.test('support needs an approval', async () => {
    const request = { roleName: 'Viewer', reason: 'Ticket 7', endsAt: new Date(Date.now() + 3_600_000).toISOString() };
    const session = await call(support, 'POST', 'platform/organizations/acme/support-sessions', request);
    assert.equal(session.status, 201);
    const path = `t/acme/support-sessions/${session.body.id}`;
    assert.equal(await status(support, 'GET', 't/acme/invoices'), 403);
    assert.equal(await status(support, 'POST', `${path}/approve`), 403);
    assert.equal(await status(globex, 'POST', `t/globex/support-sessions/${session.body.id}/approve`), 404);
    assert.equal(await status(acme, 'POST', `${path}/approve`), 200);
    assert.deepEqual(await workspacesOf(support), ['Acme', 'Platform']);
    assert.equal(await status(support, 'GET', 't/acme/invoices'), 200);
    assert.equal(await status(support, 'POST', 't/acme/invoices', { name: 'a', detail: 'b' }), 403);
    assert.equal(await status(support, 'GET', 't/globex/invoices'), 403);
    assert.equal(await status(acme, 'POST', `${path}/end`), 200);
    assert.equal(await status(support, 'GET', 't/acme/invoices'), 403);
  });

  await t.test('new and suspended organizations', async () => {
    const organization = { name: 'Initech', adminName: 'Initech administrator', email: 'admin@initech.example' };
    assert.equal(await status(support, 'POST', 'platform/organizations', organization), 403);
    assert.equal(await status(platform, 'POST', 'platform/organizations', organization), 201);
    assert.equal(await status(platform, 'POST', 'platform/organizations', organization), 409);
    const person = (await read(null, 'accounts')).find(({ email }) => email === organization.email);
    assert.deepEqual(await workspacesOf(await signIn(person.id)), ['Initech']);

    const suspend = { status: 'suspended' };
    assert.equal(await status(platform, 'PUT', 'platform/organizations/acme/status', suspend), 200);
    assert.equal(await status(acme, 'GET', 't/acme/invoices'), 403);
    assert.equal(await status(globex, 'GET', 't/globex/invoices'), 200);
    assert.equal(await status(platform, 'PUT', 'platform/organizations/acme/status', { status: 'active' }), 200);
    assert.equal(await status(acme, 'GET', 't/acme/invoices'), 200);
    const log = await read(acme, 't/acme/audit-logs');
    assert.equal(log.entries[0].operation, 'set_tenant_status');
    assert.ok(log.entries.every(({ tenantId }) => tenantId === 'acme'));
  });
});
