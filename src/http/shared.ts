import { httpStatusOf, RbacDeniedError, Rejection, toPublicError, type Failure, type PublicError } from '../errors.js';
import type { Operations } from '../core/operations.js';
import { parseTenantId, type TenantId } from '../core/parse.js';
import type { PermissionSet } from '../core/permissions.js';
import type { MultiTenantRbac, SingleTenantRbac } from '../runtime/rbac.js';
import { assertBodyTenant, BodyTooLarge } from './body.js';

const DEFAULT_MAX_BODY_BYTES = 1_048_576;
export const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

// `any` in these places lets every catalog and operation registry pass. The names are inferred below.
export type AnyRbac = SingleTenantRbac<any, any, any> | MultiTenantRbac<any, any, any>;
export type OperationOf<R> = R extends { readonly operations: Operations<infer N, any, any> } ? N : never;

export type MaybePromise<T> = T | Promise<T>;

/** Who and where, as the guard established it. */
export interface RequestAccess {
  /** `null` only for operations of the class `public`. */
  readonly userId: string | null;
  /** `null` for `public` operations and in single-tenant apps. */
  readonly tenantId: TenantId | null;
}

export interface GuardOptions<Args extends readonly unknown[]> {
  /** Returns the user that your sign-in established, or nothing. Never read it from a value that the client can set. */
  readonly getUserId: (...args: Args) => MaybePromise<string | null | undefined>;
  /** Receives the cause of a 500 from the guard itself. Defaults to `console.error`. */
  readonly onError?: (error: unknown) => void;
}

export interface TenantGuardOptions<Args extends readonly unknown[]> extends GuardOptions<Args> {
  /** Returns the tenant of the address, a header or the session. The guard checks the membership (MT-2). */
  readonly getTenantId: (...args: Args) => unknown;
  /**
   * `auto` (default) refuses a body that names another tenant (MT-3). With `manual` the guard does not read the body, for
   * example for uploads: call `assertBodyTenant` yourself.
   */
  readonly bodyCheck?: 'auto' | 'manual';
  /** Largest body that the check reads. A larger one gets status 413. Defaults to 1 MiB. */
  readonly maxBodyBytes?: number;
}

export type GuardOptionsFor<R, Args extends readonly unknown[]> = R extends { readonly tenancy: 'multi' }
  ? TenantGuardOptions<Args>
  : GuardOptions<Args>;

export interface ErrorBody {
  readonly status: number;
  readonly body: PublicError;
}

type Verdict = { readonly ok: true; readonly access: RequestAccess } | ({ readonly ok: false } & ErrorBody);

function refuse(code: PublicError['code'], missing?: PermissionSet, status = httpStatusOf(code)): Verdict {
  return { ok: false, status, body: toPublicError(code, missing) };
}

function isFailure(value: unknown): value is Failure {
  return typeof value === 'object' && value !== null && 'ok' in value && value.ok === false && 'code' in value;
}

/**
 * Turns a `RbacDeniedError` or a failed result of `rbac.admin` into a status and a body for the client. Returns `null` for
 * every other error, so that your own error handler can deal with it.
 */
export function toErrorBody(error: unknown): ErrorBody | null {
  if (error instanceof RbacDeniedError) return { status: error.httpStatus, body: error.payload };
  const failure = error instanceof Rejection ? error.failure : error;
  if (!isFailure(failure)) return null;
  const missing = failure.code === 'MISSING_PERMISSIONS' ? (failure.details?.['missing'] as PermissionSet) : undefined;
  return { status: httpStatusOf(failure.code), body: toPublicError(failure.code, missing) };
}

export function toResponse({ status, body }: ErrorBody): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

type BodyCheck = (tenantId: TenantId, maxBytes: number) => MaybePromise<void>;
type Authorize<Args extends readonly unknown[]> = (args: Args, checkBody: BodyCheck) => Promise<Verdict>;

/** Everything that the wrappers share. Throws at once for an operation that is not declared (DEC-8). */
export function createAuthorizer<Args extends readonly unknown[]>(
  rbac: AnyRbac,
  operation: string,
  options: GuardOptions<Args> & Partial<TenantGuardOptions<Args>>,
): Authorize<Args> {
  const { definitions } = rbac.operations as Operations;
  const definition = Object.hasOwn(definitions, operation) ? definitions[operation] : undefined;
  if (definition === undefined) throw new TypeError(`propylon: unknown operation "${operation}"`);
  const { getUserId, getTenantId, bodyCheck = 'auto', maxBodyBytes = DEFAULT_MAX_BODY_BYTES } = options;
  if (typeof getUserId !== 'function') throw new TypeError('propylon: a guard needs getUserId');
  if (rbac.tenancy === 'multi' && typeof getTenantId !== 'function') {
    throw new TypeError('propylon: a multi-tenant guard needs getTenantId');
  }
  if (bodyCheck !== 'auto' && bodyCheck !== 'manual') throw new TypeError('propylon: unknown bodyCheck');
  if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes < 1) throw new TypeError('propylon: invalid maxBodyBytes');

  async function decide(args: Args, checkBody: BodyCheck): Promise<Verdict> {
    if (definition?.access === 'public') return { ok: true, access: { userId: null, tenantId: null } };
    const userId = (await getUserId(...args)) ?? null;
    if (userId === null || userId === '') return refuse('UNAUTHENTICATED');

    if (rbac.tenancy === 'single') {
      const decision = await rbac.checkOperation(userId, operation);
      return decision.allowed
        ? { ok: true, access: { userId, tenantId: null } }
        : refuse(decision.code, decision.missing);
    }
    const tenant = parseTenantId(await getTenantId?.(...args));
    // The same answer as for a tenant that does not exist, or where the person is not a member (MT-6).
    if (!tenant.ok) return refuse('MISSING_PERMISSIONS');
    const tenantId = tenant.data;
    const decision = await rbac.checkOperation(tenantId, userId, operation);
    if (!decision.allowed) return refuse(decision.code, decision.missing);
    if (bodyCheck === 'auto') await checkBody(tenantId, maxBodyBytes);
    return { ok: true, access: { userId, tenantId } };
  }

  return async (args, checkBody) => {
    try {
      return await decide(args, checkBody);
    } catch (error) {
      if (error instanceof BodyTooLarge) return refuse('INVALID_INPUT', undefined, 413);
      const known = toErrorBody(error);
      if (known !== null) return { ok: false, ...known };
      (options.onError ?? ((cause) => console.error('propylon: a guard failed', cause)))(error);
      return refuse('INTERNAL_ERROR');
    }
  };
}

export const checkedRequests = new WeakMap<object, RequestAccess>();

/** What the guard established for this Express or Fastify request, or Hono context. */
export function accessOf(request: object): RequestAccess {
  const access = checkedRequests.get(request);
  if (access === undefined) throw new Error('propylon: no guard has checked this request');
  return access;
}

export interface ParsedRequest {
  readonly headers: Readonly<Record<string, unknown>>;
  readonly body?: unknown;
}

/** Fails closed when the framework has not parsed the body yet, because the tenant in it cannot be checked. */
export function assertParsedTenant({ headers, body }: ParsedRequest, tenantId: TenantId): void {
  const hasBody = headers['transfer-encoding'] !== undefined || Number(headers['content-length'] ?? 0) > 0;
  if (body === undefined && hasBody) {
    throw new Error("propylon: mount the guard after the body parser, or use bodyCheck: 'manual'");
  }
  assertBodyTenant(body, tenantId);
}
