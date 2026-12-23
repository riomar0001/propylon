import {
  createAuthorizer,
  checkedRequests,
  toResponse,
  type AnyRbac,
  type GuardOptionsFor,
  type OperationOf,
} from './shared.js';
import { markGuard } from './routes.js';
import { assertRequestTenant } from './body.js';

interface HonoContextLike {
  readonly req: { readonly raw: Request };
}

/** Hono middleware. */
export function guard<R extends AnyRbac, C extends HonoContextLike>(
  rbac: R,
  operation: OperationOf<R>,
  options: GuardOptionsFor<R, readonly [C]>,
): (context: C, next: () => Promise<void>) => Promise<Response | void> {
  const authorize = createAuthorizer<readonly [C]>(rbac, operation, options);
  return markGuard(async (context: C, next: () => Promise<void>) => {
    const verdict = await authorize([context], (tenantId, max) => assertRequestTenant(context.req.raw, tenantId, max));
    if (!verdict.ok) return toResponse(verdict);
    checkedRequests.set(context, verdict.access);
    return next();
  });
}
