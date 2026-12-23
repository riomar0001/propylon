import type { ExternalCache } from './cache.js';
import type { Operations } from '../core/operations.js';
import type { Catalog } from '../core/catalog.js';
import type { MultiTenantStorageAdapter, Scope, StorageAdapter, Tenancy } from '../storage.js';

export interface Clock {
  now(): Date;
  /** Never moves back. Measures the age of cache entries (VAL-12). */
  monotonicMs(): number;
}

export type RemovalPolicy = 'strict' | 'open';
export type OwnerPolicy = 'none' | 'protected' | 'sole';
export type SupportAccess = 'consent' | 'notify';

/** For the operator's log only. It never reaches a caller. */
export interface ErrorContext {
  readonly operation: string;
  readonly scope: Scope;
  readonly userId?: string;
}

export interface CacheOptions {
  /**
   * `local` (default) keeps snapshots per process for up to `cacheTtlMs`, without a database call per check.
   * `shared` asks the store for the current revisions at each check, so a change in any process counts at once.
   */
  readonly mode?: 'local' | 'shared';
  /** Entries per process. Defaults to 10 000. */
  readonly maxEntries?: number;
  /** Shared mode only: keeps the snapshots in an external cache. */
  readonly store?: ExternalCache;
}

interface CommonConfig<N extends string, F extends string, A extends string> {
  readonly catalog: Catalog<F, A>;
  readonly operations: Operations<N, F, A>;
  /** `strict` (default): people remove only access that they hold. `open`: the operation's permission is enough. */
  readonly removalPolicy?: RemovalPolicy;
  /** Defaults to `protected` (ADM-12). */
  readonly ownerPolicy?: OwnerPolicy;
  /** How long removed access can keep working. Defaults to 30 000. `0` disables caching (STO-7). */
  readonly cacheTtlMs?: number;
  readonly cache?: CacheOptions;
  readonly clock?: Clock;
  /** Receives the cause of every internal failure. Defaults to `console.error`. */
  readonly onError?: (error: unknown, context: ErrorContext) => void;
}

export interface SingleTenantConfig<N extends string, F extends string, A extends string> extends CommonConfig<
  N,
  F,
  A
> {
  readonly tenancy: 'single';
  readonly storage: StorageAdapter;
}

export interface MultiTenantConfig<N extends string, F extends string, A extends string> extends CommonConfig<N, F, A> {
  readonly tenancy: 'multi';
  readonly storage: MultiTenantStorageAdapter;
  /** `consent` (default): a Tenant Admin approves each session. `notify`: the session starts at once (MT-20). */
  readonly supportAccess?: SupportAccess;
}

export interface Settings {
  readonly tenancy: Tenancy;
  readonly storage: StorageAdapter;
  readonly removalPolicy: RemovalPolicy;
  readonly ownerPolicy: OwnerPolicy;
  readonly supportAccess: SupportAccess;
  readonly cacheTtlMs: number;
  readonly cacheMode: 'local' | 'shared';
  readonly cacheMaxEntries: number;
  readonly cacheStore: ExternalCache | null;
  readonly clock: Clock;
  readonly onError: (error: unknown, context: ErrorContext) => void;
}

const DAY_MS = 86_400_000;
const CONFIG_FIELDS = [
  'tenancy',
  'catalog',
  'operations',
  'storage',
  'removalPolicy',
  'ownerPolicy',
  'cacheTtlMs',
  'cache',
  'supportAccess',
  'clock',
  'onError',
];

export const SYSTEM_CLOCK: Clock = Object.freeze({
  now: () => new Date(),
  monotonicMs: () => performance.now(),
});

function invalid(message: string): Error {
  return new TypeError(`propylon: ${message}`);
}

function choose<T extends string>(field: string, value: T | undefined, allowed: readonly [T, ...T[]]): T {
  if (value === undefined) return allowed[0];
  if (!allowed.includes(value)) throw invalid(`${field} must be one of: ${allowed.join(', ')}`);
  return value;
}

function integerBetween(field: string, value: number, min: number, max: number): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw invalid(`${field} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

/** Checks every setting before the first use (RES-11). */
export function parseConfig(
  config: SingleTenantConfig<string, string, string> | MultiTenantConfig<string, string, string>,
): Settings {
  const unknown = Object.keys(config).find((field) => !CONFIG_FIELDS.includes(field));
  if (unknown !== undefined) throw invalid(`unknown setting "${unknown}"`);
  if (config.tenancy !== 'single' && config.tenancy !== 'multi') throw invalid('tenancy must be "single" or "multi"');
  if (config.tenancy === 'single' && 'supportAccess' in config) {
    throw invalid('supportAccess applies to multi-tenant apps only');
  }
  if (config.storage?.tenancy !== config.tenancy) throw invalid(`storage must be made for tenancy "${config.tenancy}"`);
  if (config.operations?.catalog !== config.catalog) throw invalid('operations must belong to the given catalog');

  const { clock = SYSTEM_CLOCK, cache = {} } = config;
  if (typeof clock.now !== 'function' || typeof clock.monotonicMs !== 'function') {
    throw invalid('clock needs now() and monotonicMs()');
  }
  const cacheMode = choose('cache.mode', cache.mode, ['local', 'shared']);
  if (cacheMode === 'shared' && config.storage.getRevisions === undefined) {
    throw invalid('the shared cache mode needs a storage adapter with getRevisions');
  }
  if (cacheMode === 'local' && cache.store !== undefined) throw invalid('cache.store needs the shared cache mode');

  return {
    tenancy: config.tenancy,
    storage: config.storage,
    removalPolicy: choose('removalPolicy', config.removalPolicy, ['strict', 'open']),
    ownerPolicy: choose('ownerPolicy', config.ownerPolicy, ['protected', 'none', 'sole']),
    supportAccess: choose('supportAccess', config.tenancy === 'multi' ? config.supportAccess : undefined, [
      'consent',
      'notify',
    ]),
    cacheTtlMs: integerBetween('cacheTtlMs', config.cacheTtlMs ?? 30_000, 0, DAY_MS),
    cacheMode,
    cacheMaxEntries: integerBetween('cache.maxEntries', cache.maxEntries ?? 10_000, 1, 10_000_000),
    cacheStore: cache.store ?? null,
    clock,
    onError: config.onError ?? ((error, context) => console.error('propylon:', context.operation, error)),
  };
}
