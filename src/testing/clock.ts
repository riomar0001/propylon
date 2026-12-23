import type { Clock } from '../runtime/config.js';
import { parseInstant } from '../core/instants.js';

export interface FakeClock extends Clock {
  /** Moves the wall time and the monotonic time forward. */
  advanceBy(ms: number): void;
  /** Moves the wall time only, in any direction, as a corrected system clock does. */
  set(iso: string): void;
}

function readInstant(iso: string): number {
  const instant = parseInstant(iso);
  if (instant === null) throw new TypeError(`propylon: "${iso}" is not an instant with an explicit offset`);
  return instant;
}

/** A clock that moves only when a test moves it (LIB-39). */
export function createFakeClock(initialIso: string): FakeClock {
  let wallMs = readInstant(initialIso);
  let steadyMs = 0;
  return {
    now: () => new Date(wallMs),
    monotonicMs: () => steadyMs,
    advanceBy(ms) {
      if (!Number.isFinite(ms) || ms < 0)
        throw new RangeError('propylon: a clock advances by zero or more milliseconds');
      wallMs += ms;
      steadyMs += ms;
    },
    set(iso) {
      wallMs = readInstant(iso);
    },
  };
}
