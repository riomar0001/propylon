import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { glob, readdir, readFile } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const SNIPPETS = new URL('../docs/snippets/', import.meta.url);
const EXAMPLES = new URL('examples/', SNIPPETS);

// Each file throws when a step of the documentation fails. `http`, `postgres` and `mongodb` need a server, so they are only compiled.
for (const name of ['start', 'admin', 'migration', 'tenants', 'client', 'jobs', 'config', 'testing']) {
  test(`the documentation sample "${name}" runs`, async () => {
    await import(new URL(`${name}.ts`, SNIPPETS).href);
  });
}

test('the quick start prints what its page and the README show', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [fileURLToPath(new URL('check.js', EXAMPLES))], {
    timeout: 30_000,
  });
  const read = async (url: URL): Promise<string> => (await readFile(url, 'utf8')).replaceAll('\r\n', '\n');
  assert.equal(stdout, await read(new URL('check.txt', EXAMPLES)));
  const readme = await read(new URL('../README.md', import.meta.url));
  for (const file of ['access.js', 'check.js', 'check.txt']) {
    assert.ok(readme.includes(await read(new URL(file, EXAMPLES))), `the README shows another ${file}`);
  }
});

test('llms.txt shows the quick start and lists every page', async () => {
  const read = async (url: URL): Promise<string> => (await readFile(url, 'utf8')).replaceAll('\r\n', '\n');
  const text = await read(new URL('../docs/public/llms.txt', import.meta.url));
  for (const file of ['access.js', 'check.js']) {
    assert.ok(text.includes(await read(new URL(file, EXAMPLES))), `llms.txt shows another ${file}`);
  }
  const listed = [...text.matchAll(/\/main\/docs\/([\w/-]+\.md)\)/g)].map(([, page]) => page);
  const pages: string[] = [];
  for (const folder of ['guide', 'frameworks', 'orms', 'reference']) {
    const names = await readdir(new URL(`../docs/${folder}/`, import.meta.url));
    pages.push(...names.map((name) => `${folder}/${name}`));
  }
  assert.deepEqual(listed.toSorted(), pages.toSorted());
});

test('every documentation page has its own search title and description', async () => {
  const seen = new Set<string>();
  for await (const page of glob('{index,guide/*,frameworks/*,orms/*,reference/*}.md', { cwd: 'docs' })) {
    const text = await readFile(`docs/${page}`, 'utf8');
    for (const [field, longest] of [
      ['title', 60],
      ['description', 160],
    ] as const) {
      const value = new RegExp(`^${field}: (.+)$`, 'm').exec(text)?.[1]?.trim().replace(/^'|'$/g, '') ?? '';
      assert.ok(value.length > 0 && value.length <= longest, `${page}: ${field} needs 1 to ${longest} characters`);
      assert.ok(!seen.has(value), `${page}: another page has the same ${field}`);
      seen.add(value);
    }
  }
  assert.ok(seen.size > 60);
});

async function freePort(): Promise<number> {
  const server = createServer().listen(0);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

async function fetchWhenReady(url: string): Promise<Response> {
  const end = performance.now() + 20_000;
  for (;;) {
    try {
      return await fetch(url);
    } catch (error) {
      if (performance.now() > end) throw error;
      await wait(100);
    }
  }
}

// The examples for Next.js and NestJS need their own projects, so they are not part of this test.
for (const name of ['express', 'hono', 'fastify', 'node']) {
  test(`the example for ${name} answers as its page says`, async () => {
    const port = await freePort();
    const server = spawn(process.execPath, [fileURLToPath(new URL(`${name}.js`, EXAMPLES))], {
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    const url = `http://localhost:${port}/invoices`;
    const as = (session: string, method = 'GET') => ({ method, headers: { session } });
    try {
      assert.equal((await fetchWhenReady(url)).status, 401);

      const list = await fetch(url, as('view-demo'));
      assert.deepEqual([list.status, await list.json()], [200, [{ id: '1', total: 120 }]]);

      const refused = await fetch(`${url}/1`, as('view-demo', 'DELETE'));
      assert.deepEqual(
        [refused.status, await refused.json()],
        [
          403,
          {
            code: 'MISSING_PERMISSIONS',
            message: 'You do not have the required permission.',
            missing: { invoices: ['delete'] },
          },
        ],
      );

      const deleted = await fetch(`${url}/1`, as('admin-demo', 'DELETE'));
      assert.deepEqual([deleted.status, await deleted.json()], [200, { deleted: '1' }]);
    } finally {
      const exit = once(server, 'exit');
      if (server.kill()) await exit;
    }
  });
}

test('the example with a web Request answers as its page says', async () => {
  const { listInvoices } = await import(new URL('web.js', EXAMPLES).href);
  const request = (headers: Record<string, string>) => new Request('http://localhost/invoices', { headers });
  assert.equal((await listInvoices(request({}))).status, 401);
  assert.equal((await listInvoices(request({ session: 'view-demo' }))).status, 200);
});
