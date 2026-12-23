import {
  createAuthorizer,
  checkedRequests,
  assertParsedTenant,
  JSON_HEADERS,
  type ParsedRequest,
  type AnyRbac,
  type GuardOptionsFor,
  type OperationOf,
} from './shared.js';
import { markGuard } from './routes.js';

interface ExpressResponseLike {
  status(code: number): unknown;
  set(headers: Record<string, string>): unknown;
  send(body: string): unknown;
}

/** Express middleware. In a multi-tenant app, mount it after the body parser. */
export function guard<R extends AnyRbac, Req extends ParsedRequest>(
  rbac: R,
  operation: OperationOf<R>,
  options: GuardOptionsFor<R, readonly [Req]>,
): (request: Req, response: ExpressResponseLike, next: (error?: unknown) => void) => void {
  const authorize = createAuthorizer<readonly [Req]>(rbac, operation, options);
  return markGuard((request: Req, response: ExpressResponseLike, next: (error?: unknown) => void): void => {
    authorize([request], (tenantId) => assertParsedTenant(request, tenantId))
      .then((verdict) => {
        if (verdict.ok) {
          checkedRequests.set(request, verdict.access);
          next();
          return;
        }
        response.status(verdict.status);
        response.set(JSON_HEADERS);
        response.send(JSON.stringify(verdict.body));
      })
      .catch(next);
  });
}
