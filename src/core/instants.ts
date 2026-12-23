const INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(?:Z|([+-])(\d{2}):(\d{2}))$/;

/** Reads an RFC 3339 instant into epoch milliseconds. Returns `null` for anything without an explicit offset. */
export function parseInstant(value: unknown): number | null {
  if (typeof value !== 'string' || value.length > 32) return null;
  const match = INSTANT.exec(value);
  if (match === null) return null;

  const part = (index: number): number => Number(match[index] ?? 0);
  const [year, month, day, hour, minute, second] = [part(1), part(2), part(3), part(4), part(5), part(6)];
  const milliseconds = Number((match[7] ?? '').padEnd(3, '0'));
  if (hour > 23 || minute > 59 || second > 59) return null;

  const local = new Date(0);
  local.setUTCFullYear(year, month - 1, day);
  // Date rolls 30 February over to March, so a changed field means that the day does not exist.
  if (local.getUTCFullYear() !== year || local.getUTCMonth() !== month - 1 || local.getUTCDate() !== day) return null;
  local.setUTCHours(hour, minute, second, milliseconds);

  const offsetHours = part(9);
  const offsetMinutes = part(10);
  if (offsetHours > 23 || offsetMinutes > 59) return null;
  const offset = (offsetHours * 60 + offsetMinutes) * 60_000;
  return local.getTime() - (match[8] === '-' ? -offset : offset);
}

export interface Bounds {
  readonly start: number;
  readonly end: number;
}

export interface StoredPeriod {
  readonly startsAt: string | null;
  readonly endsAt: string | null;
}

/** `null` when a stored date cannot be read, which makes the source inactive (MOD-18). */
export function periodBounds(period: StoredPeriod): Bounds | null {
  const start = period.startsAt === null ? -Infinity : parseInstant(period.startsAt);
  const end = period.endsAt === null ? Infinity : parseInstant(period.endsAt);
  return start === null || end === null ? null : { start, end };
}

export function isActiveAt(period: StoredPeriod, at: number): boolean {
  const bounds = periodBounds(period);
  return bounds !== null && bounds.start <= at && at < bounds.end;
}

/** Active now or later. */
export function hasNotEnded(period: StoredPeriod, at: number): boolean {
  const bounds = periodBounds(period);
  return bounds !== null && at < bounds.end;
}
