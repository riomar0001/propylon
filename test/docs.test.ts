import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const SNIPPETS = new URL('../docs/snippets/', import.meta.url);

// Each file throws when a step of the documentation fails. `http` and `postgres` need a server, so they are only compiled.
for (const name of ['start', 'admin', 'tenants', 'client', 'jobs', 'config', 'testing']) {
  test(`the documentation sample "${name}" runs`, async () => {
    await import(new URL(`${name}.ts`, SNIPPETS).href);
  });
}

test('the tutorial prints what its page shows', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [fileURLToPath(new URL('tutorial.ts', SNIPPETS))], {
    timeout: 30_000,
  });
  const shown = await Promise.all(
    ['tutorial-ask.txt', 'tutorial-switch-off.txt'].map((file) => readFile(new URL(file, SNIPPETS), 'utf8')),
  );
  assert.equal(stdout, shown.join('').replaceAll('\r\n', '\n'));
});
