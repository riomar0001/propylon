import { LocalCache } from './cache.js';
import type { ErrorContext, Settings } from './config.js';
import {
  checkDecision,
  evaluateAccess,
  isActiveAt,
  type AccessState,
  type EffectiveAccess,
  type StoredPeriod,
} from '../core/index.js';
import { deny, fail, Rejection, succeed, type Decision, type MutationResult } from '../errors.js';
import { hasNotEnded, periodBounds } from '../core/instants.js';
import type { Operation } from '../core/operations.js';
import { retryConflicts } from './retry.js';
import {
  filterPermissions,
  hasPermission,
  isEmptySet,
  listPermissions,
  mergePermissions,
  type PermissionSet,
} from '../core/permissions.js';
import { isVisible, resolveState, unknownPermissions, type Registry } from './state.js';
import { scopeKey, type AtomicResult, type DecisionSnapshot, type Scope } from '../storage.js';

const MAX_REPORTED_PERMISSIONS = 1000;

export interface CheckOptions {
  /** Conditional permissions of the operation that this input needs (DEC-10). */
  readonly extra?: PermissionSet;
}

export type SourceState = 'active' | 'scheduled' | 'expired' | 'unreadable';

export interface ExplainedSource {
  readonly type: 'system-role' | 'role' | 'grant' | 'support-session';
  readonly id: string;
  readonly name: string;
  readonly startsAt: string | null;
  readonly endsAt: string | null;
  readonly state: SourceState;
}

export interface ExplainedPermission {
  readonly feature: string;
  readonly action: string;
  readonly granted: boolean;
  /** The final gate, after the platform, the entitlement and the tenant. */
  readonly gate: string;
  readonly supported: boolean;
  /** Tenant scope only. */
  readonly entitled?: boolean;
  readonly platformStatus?: string;
  readonly tenantStatus?: string | null;
  /** Required features that are not `on` now. Left out for a feature that requires none. */
  readonly blockedBy?: readonly string[];
  readonly sources: readonly ExplainedSource[];
}

export interface Explanation {
  readonly operation: string;
  readonly access: Operation['access'];
  readonly decision: Decision;
  readonly userStatus: string | null;
  readonly tenantStatus?: string | null;
  readonly permissions: readonly ExplainedPermission[];
}

function requirementOf(name: string, operation: Operation, extra: PermissionSet): PermissionSet {
  if (operation.access !== 'permission') {
    if (!isEmptySet(extra)) throw new TypeError(`propylon: operation "${name}" declares no conditional permissions`);
    return {};
  }
  if (isEmptySet(extra)) return operation.require;
  const undeclared = listPermissions(extra).find(
    ({ feature, action }) => !hasPermission(operation.conditionalRequire, feature, action),
  );
  if (undeclared !== undefined) {
    throw new TypeError(
      `propylon: operation "${name}" does not declare ${undeclared.feature}:${undeclared.action} in conditionalRequire`,
    );
  }
  return mergePermissions(operation.require, extra);
}

function sourceState(period: StoredPeriod, at: number): SourceState {
  if (periodBounds(period) === null) return 'unreadable';
  if (isActiveAt(period, at)) return 'active';
  return hasNotEnded(period, at) ? 'scheduled' : 'expired';
}

export class Engine {
  readonly settings: Settings;
  readonly #cache: LocalCache<Promise<DecisionSnapshot>>;
  readonly #reported = new Set<string>();

  constructor(settings: Settings) {
    this.settings = settings;
    this.#cache = new LocalCache(settings.cacheMaxEntries);
  }

  /** Read once per operation (DEC-3). */
  now(): Date {
    const now = this.settings.clock.now();
    if (!(now instanceof Date) || Number.isNaN(now.getTime()))
      throw new TypeError('propylon: the clock is not readable');
    return now;
  }

  report(error: unknown, context: ErrorContext): void {
    try {
      void Promise.resolve(this.settings.onError(error, context)).catch(() => {});
    } catch {
      // Logging failures must leave the decision intact.
    }
  }

  async check(
    scope: Scope,
    registry: Registry,
    name: string,
    userId: string | null | undefined,
    options: CheckOptions = {},
    cached = true,
  ): Promise<Decision> {
    try {
      const operation = this.#operation(registry, name);
      const required = requirementOf(name, operation, options.extra ?? {});
      if (operation.access === 'public') return { allowed: true };
      if (userId === null || userId === undefined || userId === '') return deny('UNAUTHENTICATED');
      if (typeof userId !== 'string') throw new TypeError('propylon: a user ID must be text');

      const snapshot = await this.#load(scope, registry, userId, cached && this.settings.cacheTtlMs > 0);
      const now = this.now();
      const state = this.resolve(scope, registry, snapshot, now);
      return this.#hideUnknown(scope, registry, snapshot, state, this.#decide(operation, required, state, now));
    } catch (error) {
      this.report(error, typeof userId === 'string' ? { operation: name, scope, userId } : { operation: name, scope });
      return deny('INTERNAL_ERROR');
    }
  }

  resolve(scope: Scope, registry: Registry, snapshot: DecisionSnapshot, now: Date, withSupport = true): AccessState {
    return resolveState(snapshot, registry, now, { isTenant: scope.kind === 'tenant', withSupport });
  }

  #operation(registry: Registry, name: string): Operation {
    const { definitions } = registry.operations;
    const operation = Object.hasOwn(definitions, name) ? definitions[name] : undefined;
    if (operation === undefined) throw new TypeError(`propylon: unknown operation "${name}"`);
    return operation;
  }

  #decide(operation: Operation, required: PermissionSet, state: AccessState, now: Date): Decision {
    switch (operation.access) {
      case 'public':
        return { allowed: true };
      case 'permission':
        return checkDecision(state, required, now);
      case 'signed-in':
      case 'system-admin': {
        if (state.userStatus === 'suspended') return deny('ACCOUNT_SUSPENDED');
        const isAllowed =
          operation.access === 'signed-in' ? state.userStatus === 'active' : evaluateAccess(state, now).isSystemAdmin;
        return isAllowed ? { allowed: true } : deny('MISSING_PERMISSIONS');
      }
      default:
        throw new TypeError('propylon: unknown access class');
    }
  }

  /** A denial names no feature that the scope does not have, and nothing to a person outside it (API-8, MT-6). */
  #hideUnknown(
    scope: Scope,
    registry: Registry,
    snapshot: DecisionSnapshot,
    state: AccessState,
    decision: Decision,
  ): Decision {
    if (decision.allowed || decision.missing === undefined || scope.kind !== 'tenant') return decision;
    if (state.userStatus === null) return deny(decision.code);
    const visible = filterPermissions(decision.missing, (key) => isVisible(snapshot, registry, true, key));
    return isEmptySet(visible) ? deny(decision.code) : deny(decision.code, visible);
  }

  async #load(scope: Scope, registry: Registry, userId: string, cached: boolean): Promise<DecisionSnapshot> {
    const { storage, cacheMode } = this.settings;
    if (!cached) return this.#reportUnknown(scope, registry, await storage.loadDecisionSnapshot(scope, userId));
    return cacheMode === 'shared'
      ? this.#loadShared(scope, registry, userId)
      : this.#loadLocal(scope, registry, userId, [scopeKey(scope), userId]);
  }

  async #loadLocal(
    scope: Scope,
    registry: Registry,
    userId: string,
    keyParts: readonly unknown[],
  ): Promise<DecisionSnapshot> {
    const { storage, clock, cacheTtlMs } = this.settings;
    const key = JSON.stringify(keyParts);
    const startedAt = clock.monotonicMs();
    const hit = this.#cache.get(key, startedAt);
    if (hit !== undefined) return hit;
    const pending = storage
      .loadDecisionSnapshot(scope, userId)
      .then((snapshot) => this.#reportUnknown(scope, registry, snapshot));
    this.#cache.set(key, scopeKey(scope), pending, startedAt + cacheTtlMs);
    try {
      return await pending;
    } catch (error) {
      this.#cache.deleteIfSame(key, pending);
      throw error;
    }
  }

  async #loadShared(scope: Scope, registry: Registry, userId: string): Promise<DecisionSnapshot> {
    const { storage, cacheStore, cacheTtlMs } = this.settings;
    if (storage.getRevisions === undefined) throw new TypeError('propylon: the adapter has no getRevisions');
    const { scopeRevision, platformRevision } = await storage.getRevisions(scope);
    const keyParts = [scopeKey(scope), userId, scopeRevision, platformRevision];
    if (cacheStore === null) return this.#loadLocal(scope, registry, userId, keyParts);

    const context = { operation: 'cache', scope, userId };
    const key = `propylon:v2:${JSON.stringify(keyParts)}`;
    try {
      const text = await cacheStore.get(key);
      if (text !== null && text !== undefined) {
        const snapshot = parseCachedSnapshot(text, key, scopeRevision, platformRevision);
        if (snapshot !== null) return snapshot;
        this.report(new Error('propylon: a cache entry was damaged and is loaded again'), context);
        await cacheStore.delete(key);
      }
    } catch (error) {
      this.report(error, context);
    }
    const snapshot = this.#reportUnknown(scope, registry, await storage.loadDecisionSnapshot(scope, userId));
    if (snapshot.scopeRevision === scopeRevision && snapshot.platformRevision === platformRevision) {
      try {
        await cacheStore.set(key, JSON.stringify({ key, snapshot }), cacheTtlMs);
      } catch (error) {
        this.report(error, context);
      }
    }
    return snapshot;
  }

  #reportUnknown(scope: Scope, registry: Registry, snapshot: DecisionSnapshot): DecisionSnapshot {
    for (const permission of unknownPermissions(snapshot, registry)) {
      const key = `${scopeKey(scope)} ${permission}`;
      if (this.#reported.has(key) || this.#reported.size >= MAX_REPORTED_PERMISSIONS) continue;
      this.#reported.add(key);
      this.report(new Error(`propylon: saved permission ${permission} is not in the catalog and is ignored`), {
        operation: 'load',
        scope,
      });
    }
    return snapshot;
  }

  async access(
    scope: Scope,
    registry: Registry,
    userId: string,
  ): Promise<{ snapshot: DecisionSnapshot; state: AccessState; access: EffectiveAccess; now: Date }> {
    const snapshot = await this.#load(scope, registry, userId, this.settings.cacheTtlMs > 0);
    const now = this.now();
    const state = this.resolve(scope, registry, snapshot, now);
    return { snapshot, state, access: evaluateAccess(state, now), now };
  }

  async attempt<T>(context: ErrorContext, work: () => Promise<MutationResult<T>>): Promise<MutationResult<T>> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof Rejection) return error.failure;
      this.report(error, context);
      return fail('INTERNAL_ERROR');
    }
  }

  /** Runs one guarded change, again after a conflict (STO-3). All attempts use the same `now`. */
  async change<T>(context: ErrorContext, run: (now: Date) => Promise<AtomicResult<T>>): Promise<MutationResult<T>> {
    return this.attempt(context, async () => {
      const now = this.now();
      try {
        const result = await retryConflicts(() => run(now));
        return result.ok ? succeed(result.data) : fail('CONFLICT');
      } finally {
        // Also after an error: a commit whose answer was lost may have been saved.
        this.evict(context.scope);
      }
    });
  }

  evict(scope: Scope): void {
    if (scope.kind === 'platform') this.#cache.clear();
    else this.#cache.evictScope(scopeKey(scope));
  }

  /** For System Admins, or anybody when NODE_ENV says `development` or `test`. Never show it to end users (LIB-22). */
  async explain(
    scope: Scope,
    registry: Registry,
    userId: string,
    name: string,
    options: CheckOptions & { readonly requestedBy?: string } = {},
  ): Promise<MutationResult<Explanation>> {
    return this.attempt({ operation: 'explain', scope, userId }, async () => {
      if (!(await this.#mayExplain(scope, registry, options.requestedBy))) return fail('SYSTEM_ROLE_RESTRICTED');
      const operation = this.#operation(registry, name);
      const required = requirementOf(name, operation, options.extra ?? {});
      const snapshot = await this.settings.storage.loadDecisionSnapshot(scope, userId);
      const now = this.now();
      const state = this.resolve(scope, registry, snapshot, now);
      const { permissions } = evaluateAccess(state, now);
      return succeed({
        operation: name,
        access: operation.access,
        decision: this.#decide(operation, required, state, now),
        userStatus: state.userStatus,
        ...(scope.kind === 'tenant' ? { tenantStatus: snapshot.tenant?.status ?? null } : {}),
        permissions: listPermissions(required).map(({ feature, action }) => ({
          feature,
          action,
          granted: hasPermission(permissions, feature, action),
          ...explainFeature(scope, registry, snapshot, state, feature, action, now),
          sources: explainSources(snapshot, feature, action, now),
        })),
      });
    });
  }

  async #mayExplain(scope: Scope, registry: Registry, requestedBy: string | undefined): Promise<boolean> {
    if (requestedBy === undefined) {
      const { process } = globalThis as { process?: { env?: Record<string, string | undefined> } };
      return ['development', 'test'].includes(process?.env?.['NODE_ENV'] ?? '');
    }
    const snapshot = await this.settings.storage.loadDecisionSnapshot(scope, requestedBy);
    const now = this.now();
    return evaluateAccess(this.resolve(scope, registry, snapshot, now), now).isSystemAdmin;
  }
}

function explainFeature(
  scope: Scope,
  registry: Registry,
  snapshot: DecisionSnapshot,
  state: AccessState,
  key: string,
  action: string,
  now: Date,
): Pick<ExplainedPermission, 'gate' | 'supported' | 'entitled' | 'platformStatus' | 'tenantStatus' | 'blockedBy'> {
  const feature = state.features.find((candidate) => candidate.key === key);
  const requires = registry.catalog.features[key]?.requires ?? [];
  const blockedBy = requires.filter(
    (other) =>
      isVisible(snapshot, registry, scope.kind === 'tenant', other) &&
      state.features.some((candidate) => candidate.key === other && candidate.gate !== 'on'),
  );
  const common = {
    gate: feature?.gate ?? 'off',
    supported: feature?.supportedActions.includes(action) === true,
    ...(requires.length > 0 && { blockedBy }),
  };
  if (scope.kind !== 'tenant') return common;
  return {
    ...common,
    entitled: snapshot.entitlements.some((e) => e.featureKey === key && isActiveAt(e, now.getTime())),
    platformStatus: snapshot.platformFeatures.find((candidate) => candidate.key === key)?.status ?? 'off',
    tenantStatus: snapshot.features.find((candidate) => candidate.key === key)?.status ?? null,
  };
}

function explainSources(
  snapshot: DecisionSnapshot,
  feature: string,
  action: string,
  now: Date,
): readonly ExplainedSource[] {
  const describe = (
    type: ExplainedSource['type'],
    id: string,
    name: string,
    period: StoredPeriod,
  ): ExplainedSource => ({
    type,
    id,
    name,
    startsAt: period.startsAt,
    endsAt: period.endsAt,
    state: sourceState(period, now.getTime()),
  });
  const fromRole = (roleId: string, build: (name: string, isSystem: boolean) => ExplainedSource): ExplainedSource[] =>
    snapshot.roles
      .filter((role) => role.id === roleId && (role.isSystem || hasPermission(role.permissions, feature, action)))
      .map((role) => build(role.name, role.isSystem));
  return [
    ...snapshot.assignments.flatMap((a) =>
      fromRole(a.roleId, (name, isSystem) => describe(isSystem ? 'system-role' : 'role', a.id, name, a)),
    ),
    ...snapshot.grants
      .filter((grant) => grant.featureKey === feature && grant.action === action)
      .map((grant) => describe('grant', grant.id, `${feature}:${action}`, grant)),
    ...snapshot.supportSessions.flatMap((s) =>
      fromRole(s.roleId, (name) => describe('support-session', s.id, name, s)),
    ),
  ];
}

/** A cache entry is input too: it must be JSON, whole, and of the expected revisions (BND-10). */
function parseCachedSnapshot(
  text: string,
  key: string,
  scopeRevision: number,
  platformRevision: number | null,
): DecisionSnapshot | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  if (typeof value !== 'object' || value === null) return null;
  if (!('key' in value) || value.key !== key || !('snapshot' in value)) return null;
  value = value.snapshot;
  if (typeof value !== 'object' || value === null) return null;
  const snapshot = value as Partial<Record<keyof DecisionSnapshot, unknown>>;
  const lists = [
    snapshot.features,
    snapshot.platformFeatures,
    snapshot.entitlements,
    snapshot.assignments,
    snapshot.grants,
    snapshot.supportSessions,
    snapshot.roles,
  ];
  const isWhole =
    snapshot.scopeRevision === scopeRevision &&
    snapshot.platformRevision === platformRevision &&
    lists.every(Array.isArray) &&
    [snapshot.user, snapshot.tenant, snapshot.accountStatus].every((field) => field !== undefined);
  return isWhole ? (value as DecisionSnapshot) : null;
}
