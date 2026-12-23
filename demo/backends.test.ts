import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { BACKENDS } from './shared/backends.ts';

const bin = (path: string) => fileURLToPath(new URL(`node_modules/${path}`, import.meta.url));
const COMMANDS = {
  express: [bin('tsx/dist/cli.mjs'), 'servers/express.ts'],
  fastify: [bin('tsx/dist/cli.mjs'), 'servers/fastify.ts'],
  hono: [bin('tsx/dist/cli.mjs'), 'servers/hono.ts'],
  next: [bin('next/dist/bin/next'), 'dev', 'servers/next', '--hostname', '127.0.0.1', '--port', '4004'],
  nest: [bin('tsx/dist/cli.mjs'), 'servers/nest/main.ts'],
};

for (const { key, name, port } of BACKENDS) {
  test(name, async (t) => {
    const server = spawn(process.execPath, COMMANDS[key], {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    let output = '';
    server.stdout?.on('data', (chunk) => (output += chunk));
    server.stderr?.on('data', (chunk) => (output += chunk));

    async function call(who: string | null, method: string, path: string, body?: unknown) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        headers: {
          ...(who && { session: `${who}-session` }),
          ...(body !== undefined && { 'content-type': 'application/json' }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(30_000),
      });
      return { status: response.status, body: await response.json() };
    }
    const status = async (...args: Parameters<typeof call>) => (await call(...args)).status;

    t.after(() => server.kill());

    async function waitUntilReady() {
      const deadline = performance.now() + 60_000;
      while (performance.now() < deadline) {
        assert.equal(server.exitCode, null, output);
        try {
          await call(null, 'GET', '/invoices');
          return;
        } catch {
          // The server is not listening yet.
          await delay(200);
        }
      }
      throw new Error(`${name} did not start:
${output}`);
    }
    await waitUntilReady();

    await t.test('roles', async () => {
      assert.equal(await status(null, 'GET', '/invoices'), 401);
      assert.equal(await status('viewer', 'GET', '/invoices'), 200);
      assert.equal(await status('viewer', 'POST', '/invoices'), 403);
      assert.equal(await status('viewer', 'PATCH', '/invoices/2'), 403);
      assert.equal(await status('editor', 'POST', '/invoices'), 201);
      assert.equal(await status('editor', 'PATCH', '/invoices/2'), 200);
      const refused = await call('editor', 'DELETE', '/invoices/1');
      assert.equal(refused.status, 403);
      assert.equal(refused.body.code, 'MISSING_PERMISSIONS');
      assert.deepEqual(refused.body.missing, { invoices: ['delete'] });
      assert.equal(await status('admin', 'DELETE', '/invoices/1'), 200);
      assert.equal(await status('admin', 'DELETE', '/invoices/1'), 404);
      assert.equal((await call('editor', 'GET', '/me')).body.userId, 'editor-1');
    });

    await t.test('feature gate', async () => {
      let { version: expectedVersion } = (await call('admin', 'GET', '/feature')).body;
      const setGate = async (next: string) => {
        const changed = await call('admin', 'PUT', '/feature', { status: next, expectedVersion });
        assert.equal(changed.status, 200);
        expectedVersion = changed.body.version;
      };
      assert.equal(await status('editor', 'PUT', '/feature', { status: 'off', expectedVersion }), 403);
      assert.equal(await status('admin', 'PUT', '/feature', { status: 'open', expectedVersion }), 400);

      await setGate('internal');
      assert.equal(await status('editor', 'GET', '/invoices'), 403);
      assert.equal(await status('admin', 'GET', '/invoices'), 200);
      await setGate('off');
      assert.equal(await status('admin', 'GET', '/invoices'), 403);
      await setGate('on');
      assert.equal(await status('viewer', 'GET', '/invoices'), 200);
    });
  });
}
