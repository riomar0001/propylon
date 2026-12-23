import type { Catalog } from './catalog.js';
import { fail, Rejection, succeed, type MutationResult } from '../errors.js';
import { parseInstant, periodBounds } from './instants.js';
import { freezePermissions, sortPermissions, type PermissionSet } from './permissions.js';

declare const brand: unique symbol;
type Branded<T, Name extends string> = T & { readonly [brand]: Name };

export type TenantId = Branded<string, 'TenantId'>;
export type ParsedPermissionSet<F extends string = string, A extends string = string> = Branded<
  PermissionSet<F, A>,
  'PermissionSet'
>;
export type Period = Branded<{ readonly startsAt: string | null; readonly endsAt: string | null }, 'Period'>;

/** Instants with an explicit offset. A missing or `null` side means "from creation" or "no end". */
export interface PeriodInput {
  readonly startsAt?: string | null;
  readonly endsAt?: string | null;
}

const MAX_PERMISSION_JSON_LENGTH = 65_536;
const TENANT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
// A lone surrogate (Cs) is not a character. JSONB refuses it.
const CONTROL_CHARACTER = /[\p{Cc}\p{Cs}]/u;
const CONTROL_EXCEPT_LINES = /[^\P{Cc}\n\r\t]|\p{Cs}/u;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** `JSON.parse` keeps the last of two equal keys, so the keys are counted in the text (BND-9). */
function parseObjectOfLists(text: string): unknown {
  const value: unknown = JSON.parse(text);
  if (!isPlainObject(value)) return value;
  const keys = [...text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)].filter((match) => match[1] !== undefined);
  if (keys.length !== Object.keys(value).length) throw new SyntaxError('a key is repeated');
  return value;
}

function readPermissionInput(input: unknown): unknown {
  if (typeof input !== 'string') return input;
  if (input.length > MAX_PERMISSION_JSON_LENGTH) return null;
  try {
    return parseObjectOfLists(input);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

/** Parses an object, or JSON text, in the shape `{ "invoices": ["view", "edit"] }` (API-4). */
export function parsePermissionSet<F extends string, A extends string>(
  input: unknown,
  catalog: Catalog<F, A>,
): MutationResult<ParsedPermissionSet<F, A>> {
  const invalid = (problem: string, feature?: string) =>
    fail('INVALID_PERMISSIONS', feature === undefined ? { problem } : { problem, feature });

  const value = readPermissionInput(input);
  if (!isPlainObject(value)) return invalid('not an object of action lists');

  const parsed = new Map<string, readonly string[]>();
  for (const [feature, actions] of Object.entries(value)) {
    if (!Object.hasOwn(catalog.features, feature)) return invalid('unknown feature', feature);
    if (!Array.isArray(actions) || actions.length === 0) return invalid('needs a list of actions', feature);
    const list: readonly unknown[] = [...(actions as readonly unknown[])];
    if (!list.every((action) => (catalog.actions as readonly unknown[]).includes(action))) {
      return invalid('unknown action', feature);
    }
    if (new Set(list).size !== list.length) return invalid('repeated action', feature);
    if (!list.includes(catalog.baseAction)) return invalid(`needs "${catalog.baseAction}"`, feature);
    parsed.set(feature, list as readonly string[]);
  }
  const sorted = freezePermissions(sortPermissions(Object.fromEntries(parsed), catalog.actions));
  return succeed(sorted as ParsedPermissionSet<F, A>);
}

/** Pass `now` when creating or extending a period, so that an end in the past is rejected (MOD-17). */
export function parsePeriod(input: unknown, options: { readonly now?: Date } = {}): MutationResult<Period> {
  const invalid = (problem: string) => fail('INVALID_PERIOD', { problem });
  if (!isPlainObject(input)) return invalid('not an object');
  if (Object.keys(input).some((key) => key !== 'startsAt' && key !== 'endsAt')) return invalid('unknown field');

  const read = (value: unknown): string | null | undefined => {
    if (value === undefined || value === null) return null;
    const instant = parseInstant(value);
    return instant === null ? undefined : new Date(instant).toISOString();
  };
  const startsAt = read(input['startsAt']);
  const endsAt = read(input['endsAt']);
  if (startsAt === undefined || endsAt === undefined) return invalid('needs an instant with an explicit offset');

  const period = { startsAt, endsAt };
  const bounds = periodBounds(period);
  if (bounds === null) return invalid('out of range');
  if (bounds.end <= bounds.start) return invalid('the end is not after the start');
  if (options.now !== undefined && bounds.end <= options.now.getTime()) return invalid('the end is in the past');
  return succeed(Object.freeze(period) as Period);
}

export function parseTenantId(input: unknown): MutationResult<TenantId> {
  if (typeof input !== 'string' || !TENANT_ID.test(input)) return fail('INVALID_INPUT', { field: 'tenantId' });
  return succeed(input as TenantId);
}

export function unwrap<T>(result: MutationResult<T>): T {
  if (result.ok) return result.data;
  throw new Rejection(result.code, result.details);
}

export function invalidField(field: string): Rejection {
  return new Rejection('INVALID_INPUT', { field });
}

/** Reads an input object and refuses fields that the operation does not name (INP-3). */
export function readFields<K extends string>(input: unknown, allowed: readonly K[]): { readonly [P in K]?: unknown } {
  if (!isPlainObject(input)) throw invalidField('input');
  const unknown = Object.keys(input).find((key) => !(allowed as readonly string[]).includes(key));
  if (unknown !== undefined) throw invalidField(unknown);
  return input as { readonly [P in K]?: unknown };
}

export function readText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string') throw invalidField(field);
  const text = value.normalize('NFC');
  if (text.length === 0 || text.length > maxLength || text !== text.trim() || CONTROL_CHARACTER.test(text)) {
    throw invalidField(field);
  }
  return text;
}

/** Free text such as a reason or description. Line breaks are allowed. */
export function readNote(value: unknown, field: string): string {
  if (typeof value !== 'string') throw invalidField(field);
  const text = value.normalize('NFC');
  if (text.length > 1000 || CONTROL_EXCEPT_LINES.test(text)) throw invalidField(field);
  return text;
}

export const readId = (value: unknown, field: string): string => readText(value, field, 255);
export const readName = (value: unknown, field: string): string => readText(value, field, 100);
export const readSignInName = (value: unknown): string => readText(value, 'signInName', 320);

export function readReason(value: unknown): string {
  const reason = readNote(value, 'reason');
  if (reason.trim() === '') throw invalidField('reason');
  return reason;
}

export function readOptionalReason(value: unknown): string | null {
  return value === undefined || value === null ? null : readReason(value);
}

export function readBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw invalidField(field);
  return value;
}

export function readVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw invalidField('expectedVersion');
  return value;
}

export function readOneOf<T extends string>(value: unknown, field: string, allowed: readonly T[]): T {
  const match = allowed.find((candidate) => candidate === value);
  if (match === undefined) throw invalidField(field);
  return match;
}

export function readPeriod(value: unknown, now: Date): Period {
  return unwrap(parsePeriod(value === undefined ? {} : value, { now }));
}
