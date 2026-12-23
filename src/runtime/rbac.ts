import {
  bindFirstArgument,
  createAdministration,
  type AdminApi,
  type ScopedAdministration,
} from '../admin/administration.js';
import { parseActor, type ActorContext } from '../admin/change.js';
import { parseConfig, type MultiTenantConfig, type Settings, type SingleTenantConfig } from './config.js';
import { Engine, type Explanation } from './engine.js';
import { deny, RbacDeniedError, Rejection, type Decision, type MutationResult } from '../errors.js';
import type { Operations } from '../core/operations.js';
import type { TenantId } from '../core/parse.js';
import type { PermissionSet } from '../core/permissions.js';
import { createPlatform, type PlatformApi } from '../admin/platform.js';
import { PLATFORM_REGISTRY } from '../core/platform-catalog.js';
import type { Registry } from './state.js';
import { APP_SCOPE, type Scope } from '../storage.js';
import { createTenantMembership, type TenantMembershipApi } from '../admin/tenant.js';

const DEFAULT_RECHECK_MS = 30_000;

type UserId = string | null | undefined;
export type Denial<P extends PermissionSet = PermissionSet> = Extract<Decision<P>, { readonly allowed: false }>;

export interface OperationOptions<F extends string = string, A extends string = string> {
  /** The declared `conditionalRequire` permissions that this input needs (DEC-10). */
  readonly extra?: PermissionSet<F, A>;
}

export interface ExplainOptions<F extends string = string, A extends string = string> extends OperationOptions<F, A> {
  /** A System Admin of the same scope. Only with NODE_ENV `development` or `test` can it be left out. */
  readonly requestedBy?: string;
}

export interface JobInput {
  /** The worker or service that runs the job. */
  readonly actorId: string;
  /** The person who started the job. Their access is checked when the job runs, not when it was queued. */
  readonly onBehalfOf?: string;
}

export interface Job<N extends string = string, F extends string = string, A extends string = string> {
  /** Plain data. Pass it to `rbac.admin` methods, so that the audit log shows both identities (LOG-4). */
  readonly actor: ActorContext;
  checkOperation(operation: N, options?: OperationOptions<F, A>): Promise<Decision<PermissionSet<F, A>>>;
  assertAllowed(operation: N, options?: OperationOptions<F, A>): Promise<void>;
}

export interface ConnectionInput<N extends string = string, F extends string = string, A extends string = string> {
  readonly userId: string;
  readonly operation: N;
  readonly options?: OperationOptions<F, A>;
  /** Close the connection here. Called at most once. */
  readonly onDenied: (decision: Denial) => void;
}

export interface ConnectionGuard {
  /** Call when the connection closes. Safe to repeat. */
  stop(): void;
}

export interface SingleTenantRbac<N extends string = string, F extends string = string, A extends string = string> {
  readonly tenancy: 'single';
  readonly operations: Operations<N, F, A>;
  readonly admin: AdminApi<F, A>;
  /** Never throws. `userId` is the signed-in user, or `null`. */
  checkOperation(
    userId: UserId,
    operation: N,
    options?: OperationOptions<F, A>,
  ): Promise<Decision<PermissionSet<F, A>>>;
  /** As `checkOperation`, but throws `RbacDeniedError`. */
  assertAllowed(userId: UserId, operation: N, options?: OperationOptions<F, A>): Promise<void>;
  explain(userId: string, operation: N, options?: ExplainOptions<F, A>): Promise<MutationResult<Explanation>>;
  asJob(input: JobInput): Job<N, F, A>;
  /**
   * Checks a live connection again every `cacheTtlMs`, or every 30 seconds when caching is off (DEC-12). Check the
   * operation once yourself before you open the connection.
   */
  createConnectionGuard(input: ConnectionInput<N, F, A>): ConnectionGuard;
}

/** The administration methods, with the tenant as first argument. */
export type TenantAdminApi<F extends string = string, A extends string = string> = {
  readonly [K in keyof AdminApi<F, A>]: AdminApi<F, A>[K] extends (...args: infer P) => infer R
    ? (tenantId: TenantId, ...args: P) => R
    : never;
};

export interface MultiTenantRbac<
  N extends string = string,
  F extends string = string,
  A extends string = string,
> extends TenantMembershipApi {
  readonly tenancy: 'multi';
  readonly operations: Operations<N, F, A>;
  readonly admin: TenantAdminApi<F, A>;
  readonly platform: PlatformApi<F, A>;
  /** Never throws. Get the tenant ID once per request from the address, a header or the session (MT-2). */
  checkOperation(
    tenantId: TenantId,
    userId: UserId,
    operation: N,
    options?: OperationOptions<F, A>,
  ): Promise<Decision<PermissionSet<F, A>>>;
  assertAllowed(tenantId: TenantId, userId: UserId, operation: N, options?: OperationOptions<F, A>): Promise<void>;
  explain(
    tenantId: TenantId,
    userId: string,
    operation: N,
    options?: ExplainOptions<F, A>,
  ): Promise<MutationResult<Explanation>>;
  asJob(input: JobInput & { readonly tenantId: TenantId }): Job<N, F, A> & { readonly tenantId: TenantId };
  /** See the single-tenant method of the same name. */
  createConnectionGuard(input: ConnectionInput<N, F, A> & { readonly tenantId: TenantId }): ConnectionGuard;
}

function assertDecision(decision: Decision): void {
  if (!decision.allowed) throw new RbacDeniedError(decision);
}

function jobActor({ actorId, onBehalfOf }: JobInput): ActorContext {
  const actor: ActorContext =
    onBehalfOf === undefined ? { actorId, kind: 'job' } : { actorId, onBehalfOf, kind: 'job' };
  try {
    parseActor(actor);
  } catch (error) {
    if (error instanceof Rejection) throw new TypeError('propylon: a job needs a valid actorId and onBehalfOf');
    throw error;
  }
  return actor;
}

/** The parts that work the same way in one scope of either tenancy. */
class ScopeFacade {
  readonly #engine: Engine;
  readonly #registry: Registry;

  constructor(engine: Engine, registry: Registry) {
    this.#engine = engine;
    this.#registry = registry;
  }

  check(scope: Scope, userId: UserId, operation: string, options?: OperationOptions): Promise<Decision> {
    return this.#engine.check(scope, this.#registry, operation, userId, options);
  }

  explain(scope: Scope, userId: string, operation: string, options?: ExplainOptions) {
    return this.#engine.explain(scope, this.#registry, userId, operation, options);
  }

  job(scope: Scope, input: JobInput): Job {
    const actor = jobActor(input);
    const userId = input.onBehalfOf ?? input.actorId;
    const check = (operation: string, options?: OperationOptions): Promise<Decision> =>
      this.#engine.check(scope, this.#registry, operation, userId, options, false);
    return {
      actor,
      checkOperation: check,
      assertAllowed: async (operation, options) => assertDecision(await check(operation, options)),
    };
  }

  guard(scope: Scope, { userId, operation, options, onDenied }: ConnectionInput): ConnectionGuard {
    const { cacheTtlMs } = this.#engine.settings;
    let isPending = false;
    let isStopped = false;
    const stop = (): void => {
      isStopped = true;
      clearInterval(timer);
    };
    const end = (decision: Denial): void => {
      if (isStopped) return;
      stop();
      try {
        onDenied(decision);
      } catch (error) {
        this.#engine.report(error, { operation, scope, userId });
      }
    };
    const recheck = async (): Promise<void> => {
      isPending = true;
      const decision = await this.#engine.check(scope, this.#registry, operation, userId, options, false);
      isPending = false;
      if (!decision.allowed) end(decision);
    };
    const timer = setInterval(
      () => {
        if (isPending) end(deny('INTERNAL_ERROR') as Denial);
        else void recheck();
      },
      cacheTtlMs === 0 ? DEFAULT_RECHECK_MS : cacheTtlMs,
    );
    // The connection keeps the process alive, not its guard.
    (timer as { unref?: () => void }).unref?.();
    return { stop };
  }
}

function bindTenants(administration: ScopedAdministration): TenantAdminApi {
  return Object.fromEntries(
    Object.entries(administration).map(([name, method]) => [
      name,
      (tenantId: TenantId, ...args: unknown[]) =>
        (method as (...all: unknown[]) => unknown)({ kind: 'tenant', tenantId }, ...args),
    ]),
  ) as unknown as TenantAdminApi;
}

function createSingle(settings: Settings, registry: Registry): SingleTenantRbac {
  const engine = new Engine(settings);
  const facade = new ScopeFacade(engine, registry);
  return Object.freeze({
    tenancy: 'single',
    operations: registry.operations,
    admin: bindFirstArgument(
      createAdministration(engine, () => registry),
      APP_SCOPE,
    ),
    checkOperation: (userId, operation, options) => facade.check(APP_SCOPE, userId, operation, options),
    assertAllowed: async (userId, operation, options) =>
      assertDecision(await facade.check(APP_SCOPE, userId, operation, options)),
    explain: (userId, operation, options) => facade.explain(APP_SCOPE, userId, operation, options),
    asJob: (input) => facade.job(APP_SCOPE, input),
    createConnectionGuard: (input) => facade.guard(APP_SCOPE, input),
  } satisfies SingleTenantRbac);
}

function createMulti(
  settings: Settings,
  storage: MultiTenantConfig<string, string, string>['storage'],
  registry: Registry,
): MultiTenantRbac {
  const engine = new Engine(settings);
  const facade = new ScopeFacade(engine, registry);
  const administration = createAdministration(engine, (scope) =>
    scope.kind === 'platform' ? PLATFORM_REGISTRY : registry,
  );
  const scopeOf = (tenantId: TenantId): Scope => ({ kind: 'tenant', tenantId });
  return Object.freeze({
    tenancy: 'multi',
    operations: registry.operations,
    admin: bindTenants(administration),
    platform: createPlatform(engine, storage, registry, administration),
    ...createTenantMembership(engine, storage, registry),
    checkOperation: (tenantId, userId, operation, options) =>
      facade.check(scopeOf(tenantId), userId, operation, options),
    assertAllowed: async (tenantId, userId, operation, options) =>
      assertDecision(await facade.check(scopeOf(tenantId), userId, operation, options)),
    explain: (tenantId, userId, operation, options) => facade.explain(scopeOf(tenantId), userId, operation, options),
    asJob: (input) => ({ ...facade.job(scopeOf(input.tenantId), input), tenantId: input.tenantId }),
    createConnectionGuard: (input) => facade.guard(scopeOf(input.tenantId), input),
  } satisfies MultiTenantRbac);
}

/** Creates the access-control service of the app. Throws at once when a setting is not valid. */
export function createRbac<N extends string, F extends string, A extends string>(
  config: SingleTenantConfig<N, F, A>,
): SingleTenantRbac<N, F, A>;
export function createRbac<N extends string, F extends string, A extends string>(
  config: MultiTenantConfig<N, F, A>,
): MultiTenantRbac<N, F, A>;
export function createRbac(
  config: SingleTenantConfig<string, string, string> | MultiTenantConfig<string, string, string>,
): SingleTenantRbac | MultiTenantRbac {
  const settings = parseConfig(config);
  const registry: Registry = { catalog: config.catalog, operations: config.operations };
  return config.tenancy === 'single'
    ? createSingle(settings, registry)
    : createMulti(settings, config.storage, registry);
}
