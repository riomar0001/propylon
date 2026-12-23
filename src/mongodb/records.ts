import { parseInstant } from '../core/instants.js';

export type Row = Record<string, unknown>;

const INSTANTS: ReadonlySet<string> = new Set(['at', 'startsAt', 'endsAt', 'revokedAt', 'expiresAt']);
// Their keys are input, and MongoDB gives a meaning to keys with `$` or a dot. So they are stored as JSON text.
const JSON_TEXTS: ReadonlySet<string> = new Set(['permissions', 'before', 'after']);
/** Only for the store itself, and never part of a record. */
const HIDDEN: ReadonlySet<string> = new Set(['_id', 'scopeId', 'nameKey']);

export function toDate(value: unknown): Date {
  const instant = parseInstant(value);
  if (instant === null) throw new TypeError('propylon: a stored instant must be ISO 8601 text with an offset');
  return new Date(instant);
}

function encodeField(name: string, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (INSTANTS.has(name)) return toDate(value);
  return JSON_TEXTS.has(name) ? JSON.stringify(value) : value;
}

function decodeField(name: string, value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  return JSON_TEXTS.has(name) && typeof value === 'string' ? JSON.parse(value) : value;
}

/** Turns a record, or the given fields of one, into what the database keeps. */
export function encode(record: object): Row {
  const fields = Object.entries(record).filter(([, value]) => value !== undefined);
  return Object.fromEntries(fields.map(([name, value]) => [name, encodeField(name, value)]));
}

export function decode<T>(row: Row): T {
  const fields = Object.entries(row).filter(([name]) => !HIDDEN.has(name));
  return Object.fromEntries(fields.map(([name, value]) => [name, decodeField(name, value)])) as T;
}

/** Names are unique ignoring case, by the same rule as in the library. */
export function nameKey(name: string): string {
  return name.toLowerCase();
}

/** A filter for the given fields. `$eq` keeps a value data, also when a caller without types passes an object. */
export function where(fields: Row): Row {
  const given = Object.entries(fields).filter(([, value]) => value !== undefined);
  return Object.fromEntries(given.map(([name, value]) => [name, { $eq: value }]));
}
