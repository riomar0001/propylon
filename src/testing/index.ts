import type { Tenancy } from '../storage.js';
import { storeCases } from './store-cases.js';
import { tenantCases } from './tenant-cases.js';
import { vectorCases } from './vector-cases.js';
import type { CreateAdapter } from './world.js';

export * from './vectors.js';
export { createFakeClock, type FakeClock } from './clock.js';
export type { CreateAdapter } from './world.js';

export interface CaseResult {
  readonly name: string;
  readonly ok: boolean;
  /** What went wrong, for a failed case. */
  readonly error?: unknown;
}

export interface ConformanceReport {
  readonly ok: boolean;
  readonly results: readonly CaseResult[];
}

/**
 * Runs the vectors of the specification and the storage, concurrency and isolation checks against your adapter (LIB-37,
 * LIB-38).
 *
 * `createAdapter` must return an empty store each time. The cases run one after another.
 *
 * Without `test` it returns a report, and a failed case does not throw. With `test`, such as the one of `node:test`,
 * Vitest or Jest, it registers one test for each case. The runner decides when they run, so read its output then and not
 * the report.
 */
export async function runConformanceSuite(options: {
  readonly createAdapter: CreateAdapter;
  readonly tenancy: Tenancy;
  readonly test?: (name: string, run: () => Promise<void>) => unknown;
}): Promise<ConformanceReport> {
  const { createAdapter, tenancy, test } = options;
  const cases = [
    ...vectorCases(createAdapter, tenancy),
    ...storeCases(createAdapter, tenancy),
    ...(tenancy === 'multi' ? tenantCases(createAdapter) : []),
  ];
  const results: CaseResult[] = [];
  for (const { name, run } of cases) {
    const record = async (): Promise<void> => {
      try {
        await run();
        results.push({ name, ok: true });
      } catch (error) {
        results.push({ name, ok: false, error });
        if (test !== undefined) throw error;
      }
    };
    await (test === undefined ? record() : test(`${tenancy}: ${name}`, record));
  }
  return { ok: results.length === cases.length && results.every((result) => result.ok), results };
}
