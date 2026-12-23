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

interface FastifyReplyLike {
  code(status: number): unknown;
  headers(values: Record<string, string>): unknown;
  send(body: string): unknown;
}

/** Fastify `preHandler` hook, which runs after the body is parsed. */
export function guard<R extends AnyRbac, Req extends ParsedRequest>(
  rbac: R,
  operation: OperationOf<R>,
  options: GuardOptionsFor<R, readonly [Req]>,
): (request: Req, reply: FastifyReplyLike) => Promise<unknown> {
  const authorize = createAuthorizer<readonly [Req]>(rbac, operation, options);
  return markGuard(async (request: Req, reply: FastifyReplyLike) => {
    const verdict = await authorize([request], (tenantId) => assertParsedTenant(request, tenantId));
    if (verdict.ok) {
      checkedRequests.set(request, verdict.access);
      return undefined;
    }
    reply.code(verdict.status);
    reply.headers(JSON_HEADERS);
    reply.send(JSON.stringify(verdict.body));
    return reply;
  });
}
