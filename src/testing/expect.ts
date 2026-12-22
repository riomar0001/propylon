import type { MutationResult } from '../errors.js';

export class ConformanceError extends Error {
  override readonly name = 'ConformanceError';
}

function canonical(value: unknown): string {
  return (
    JSON.stringify(value, (_key, nested: unknown) =>
      typeof nested === 'object' && nested !== null && !Array.isArray(nested)
        ? Object.fromEntries(Object.entries(nested).sort(([a], [b]) => (a < b ? -1 : 1)))
        : nested,
    ) ?? 'undefined'
  );
}

export function expectEqual(actual: unknown, expected: unknown, what: string): void {
  const [found, wanted] = [canonical(actual), canonical(expected)];
  if (found !== wanted) throw new ConformanceError(`${what}: expected ${wanted}, found ${found}`);
}

export async function expectRejected(work: () => Promise<unknown>, what: string): Promise<void> {
  try {
    await work();
  } catch {
    // Any error is right here: the store refused the call.
    return;
  }
  throw new ConformanceError(`${what}: expected the call to be refused`);
}

export function codeOf(result: MutationResult<unknown>): string {
  return result.ok ? 'OK' : result.code;
}

export function dataOf<T>(result: MutationResult<T>): T {
  if (result.ok) return result.data;
  throw new ConformanceError(`expected success, found ${result.code} ${canonical(result.details ?? {})}`);
}
