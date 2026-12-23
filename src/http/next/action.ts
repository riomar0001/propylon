import {
  createAuthorizer,
  type AnyRbac,
  type GuardOptionsFor,
  type OperationOf,
  type MaybePromise,
  type RequestAccess,
} from '../shared.js';
import { markGuard } from '../routes.js';
import { assertBodyTenant } from '../body.js';
import { RbacDeniedError, type PublicError } from '../../errors.js';

export type ActionResult<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: PublicError };

/**
 * Guards a Next.js server action, or any other remote function without a `Request`. An action is a public endpoint, so
 * each one needs its own guard. Arguments that name another tenant are refused (MT-3).
 */
export function guard<R extends AnyRbac, Args extends readonly unknown[], T>(
  rbac: R,
  operation: OperationOf<R>,
  action: (access: RequestAccess, ...args: Args) => MaybePromise<T>,
  options: GuardOptionsFor<R, readonly []>,
): (...args: Args) => Promise<ActionResult<T>> {
  const authorize = createAuthorizer<readonly []>(rbac, operation, options);
  return markGuard(async (...args: Args): Promise<ActionResult<T>> => {
    const verdict = await authorize([], (tenantId) => {
      for (const arg of args) assertBodyTenant(arg, tenantId);
    });
    if (!verdict.ok) return { ok: false, error: verdict.body };
    try {
      return { ok: true, data: await action(verdict.access, ...args) };
    } catch (error) {
      if (error instanceof RbacDeniedError) return { ok: false, error: error.payload };
      throw error;
    }
  });
}
