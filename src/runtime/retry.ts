import type { AtomicResult } from '../storage.js';

const MAX_ATTEMPTS = 3;
const FIRST_WAIT_MS = 20;

/** Repeats a change that lost against another one. Such a change saved nothing, so repeating it is safe (NET-5). */
export async function retryConflicts<T>(run: () => Promise<AtomicResult<T>>): Promise<AtomicResult<T>> {
  for (let attempt = 1; ; attempt += 1) {
    const result = await run();
    if (result.ok || attempt === MAX_ATTEMPTS) return result;
    const waitMs = Math.random() * FIRST_WAIT_MS * 2 ** (attempt - 1);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}
