import { test } from 'node:test';

// Each file throws when a step of the documentation fails. `http` and `postgres` need a server, so they are only compiled.
for (const name of ['start', 'admin', 'tenants', 'client', 'jobs', 'config', 'testing']) {
  test(`the documentation sample "${name}" runs`, async () => {
    await import(`../docs/snippets/${name}.ts`);
  });
}
