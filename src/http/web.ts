import {
  createAuthorizer,
  toResponse,
  type AnyRbac,
  type GuardOptionsFor,
  type OperationOf,
  type MaybePromise,
  type RequestAccess,
} from './shared.js';
import { markGuard } from './routes.js';
import { assertRequestTenant } from './body.js';
import { RbacDeniedError } from '../errors.js';

/** The second argument exists only for handlers that name its type. */
type RouteContext<C> = unknown extends C ? readonly [context?: unknown] : readonly [context: C];

/**
 * Guards a Web-standard handler: `Request` in, `Response` out. Works for every runtime that uses them, and for Next.js
 * route handlers: annotate the third parameter of the handler to receive the route context.
 *
 * A `RbacDeniedError` from the handler becomes a response too. Other errors pass through.
 */
export function guard<R extends AnyRbac, C = unknown>(
  rbac: R,
  operation: OperationOf<R>,
  handler: (request: Request, access: RequestAccess, context: C) => MaybePromise<Response>,
  options: GuardOptionsFor<R, readonly [request: Request, context: C]>,
): (request: Request, ...rest: RouteContext<C>) => Promise<Response> {
  const authorize = createAuthorizer<readonly [Request, C]>(rbac, operation, options);
  return markGuard(async (request: Request, ...rest: RouteContext<C>) => {
    const context = rest[0] as C;
    const verdict = await authorize([request, context], (tenantId, max) => assertRequestTenant(request, tenantId, max));
    if (!verdict.ok) return toResponse(verdict);
    try {
      return await handler(request, verdict.access, context);
    } catch (error) {
      if (error instanceof RbacDeniedError) return toResponse({ status: error.httpStatus, body: error.payload });
      throw error;
    }
  });
}
