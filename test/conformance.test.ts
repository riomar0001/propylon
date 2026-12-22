import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AtomicResult, MultiTenantStorageAdapter, Scope, ScopeTx, StorageAdapter } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { runConformanceSuite } from 'propylon/testing';

await runConformanceSuite({ tenancy: 'single', createAdapter: () => createMemoryAdapter(), test });
await runConformanceSuite({ tenancy: 'multi', createAdapter: () => createMemoryAdapter({ tenancy: 'multi' }), test });

async function failuresOf(tenancy: 'single' | 'multi', createAdapter: () => StorageAdapter): Promise<string[]> {
  const report = await runConformanceSuite({ tenancy, createAdapter });
  const failed = report.results.filter((result) => !result.ok).map((result) => result.name);
  assert.equal(report.ok, failed.length === 0);
  return failed;
}

function assertCaught(failures: readonly string[], ...rules: readonly RegExp[]): void {
  for (const rule of rules)
    assert.ok(
      failures.some((name) => rule.test(name)),
      `${rule} in ${failures.join(' | ')}`,
    );
}

test('the suite finds a store that mixes tenants', async () => {
  const failures = await failuresOf('multi', () => {
    const storage: MultiTenantStorageAdapter = createMemoryAdapter({ tenancy: 'multi' });
    const load = storage.loadDecisionSnapshot.bind(storage);
    storage.loadDecisionSnapshot = (scope, userId) =>
      load(
        scope.kind === 'tenant' && scope.tenantId !== 't1' ? { kind: 'tenant', tenantId: 'tenant-a' } : scope,
        userId,
      );
    return storage;
  });
  assertCaught(failures, /MT-4/, /MT-9/, /MT-28/);
});

/** Runs the guards on an old state and then repeats only the writes on the new one. */
function withoutRevisionCheck(storage: StorageAdapter): StorageAdapter {
  type Method = (...args: unknown[]) => Promise<unknown>;
  const run = storage.runAtomicScopeChange.bind(storage);
  storage.runAtomicScopeChange = async <T>(
    scope: Scope,
    work: (tx: ScopeTx) => Promise<T>,
  ): Promise<AtomicResult<T>> => {
    const writes: ((tx: ScopeTx) => Promise<unknown>)[] = [];
    const results: T[] = [];
    const first = await run(scope, async (tx) => {
      const recorded = new Proxy(tx, {
        get(target, key) {
          const value: unknown = Reflect.get(target, key, target);
          if (typeof value !== 'function') return value;
          return (...args: unknown[]) => {
            const call = (on: ScopeTx) => (Reflect.get(on, key, on) as Method).apply(on, args);
            if (/^(insert|update|revoke|set|append|delete|remove)/.test(String(key))) writes.push(call);
            return call(target);
          };
        },
      });
      const result = await work(recorded);
      results.push(result);
      return result;
    });
    const [data] = results;
    if (first.ok || data === undefined) return first;
    const second = await run(scope, async (tx) => {
      for (const write of writes) await write(tx);
    });
    return second.ok ? { ok: true, data } : second;
  };
  return storage;
}

test('the suite finds a store that does not check the revision', async () => {
  assertCaught(await failuresOf('single', () => withoutRevisionCheck(createMemoryAdapter())), /revoke each other/);
});

test('the suite finds a store that keeps half of a change', async () => {
  const failures = await failuresOf('single', () => {
    const storage = createMemoryAdapter();
    const run = storage.runAtomicScopeChange.bind(storage);
    storage.runAtomicScopeChange = async (scope, work) => {
      const errors: unknown[] = [];
      const result = await run(scope, (tx) => work(tx).catch((error: unknown) => void errors.push(error) as never));
      if (errors.length > 0) throw errors[0];
      return result;
    };
    return storage;
  });
  assertCaught(failures, /STO-4/);
});
