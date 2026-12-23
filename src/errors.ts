import type { PermissionSet } from './core/permissions.js';

const ERRORS = {
  UNAUTHENTICATED: [401, 'Sign in to continue.'],
  ACCOUNT_SUSPENDED: [403, 'This account is suspended.'],
  MISSING_PERMISSIONS: [403, 'You do not have the required permission.'],
  OUTLASTS_GIVER: [403, 'You cannot give access that lasts longer than your own.'],
  SYSTEM_ROLE_RESTRICTED: [403, 'Only a System Admin can do this.'],
  SELF_MODIFICATION: [403, 'You cannot change your own access.'],
  OWN_ROLE: [403, 'You cannot edit a role that you hold.'],
  NOT_FOUND: [404, 'Not found.'],
  LAST_ADMIN: [409, 'At least one permanent System Admin must remain.'],
  OWNER_PROTECTED: [409, 'The owner policy does not allow this.'],
  CORE_FEATURE_LOCKED: [409, 'A core feature must stay on.'],
  PREREQUISITE_REQUIRED: [409, 'Another feature must be open first.'],
  SYSTEM_ROLE_READ_ONLY: [409, 'The system role cannot be changed.'],
  ROLE_IN_USE: [409, 'People still hold this role.'],
  DEFAULT_ROLE: [409, 'The default role cannot be deleted.'],
  VERSION_CONFLICT: [409, 'Someone changed this first. Load it again.'],
  CONFLICT: [409, 'Too many changes at once. Try again.'],
  ALREADY_EXISTS: [409, 'This already exists.'],
  INVALID_PERMISSIONS: [422, 'The permission set is not valid.'],
  INVALID_PERIOD: [422, 'The period is not valid.'],
  INVALID_INPUT: [422, 'The input is not valid.'],
  INTERNAL_ERROR: [500, 'Something went wrong.'],
} as const satisfies Record<string, readonly [status: number, message: string]>;

/**
 * The codes of 05-interfaces.md, plus four that the library needs: `ALREADY_EXISTS`, `INVALID_INPUT`,
 * `INTERNAL_ERROR` and `PREREQUISITE_REQUIRED`.
 */
export type RbacErrorCode = keyof typeof ERRORS;

export type DenialCode = 'UNAUTHENTICATED' | 'ACCOUNT_SUSPENDED' | 'MISSING_PERMISSIONS' | 'INTERNAL_ERROR';

export type Decision<P extends PermissionSet = PermissionSet> =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly code: DenialCode;
      readonly missing?: P;
      readonly httpStatus: 401 | 403 | 500;
    };

export type MutationResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly code: RbacErrorCode;
      readonly httpStatus: number;
      readonly details?: Readonly<Record<string, unknown>>;
    };

export type Failure = Extract<MutationResult<never>, { ok: false }>;

export function httpStatusOf(code: RbacErrorCode): number {
  return ERRORS[code][0];
}

export function publicMessageOf(code: RbacErrorCode): string {
  return ERRORS[code][1];
}

export function deny(code: DenialCode, missing?: PermissionSet): Decision {
  const httpStatus = ERRORS[code][0];
  return missing === undefined ? { allowed: false, code, httpStatus } : { allowed: false, code, missing, httpStatus };
}

export function fail(code: RbacErrorCode, details?: Readonly<Record<string, unknown>>): Failure {
  const httpStatus = httpStatusOf(code);
  return details === undefined ? { ok: false, code, httpStatus } : { ok: false, code, httpStatus, details };
}

export function succeed<T>(data: T): MutationResult<T> {
  return { ok: true, data };
}

/** What a caller outside the server may see (API-7, API-8). */
export interface PublicError {
  readonly code: RbacErrorCode;
  readonly message: string;
  readonly missing?: PermissionSet;
}

export function toPublicError(code: RbacErrorCode, missing?: PermissionSet): PublicError {
  const message = publicMessageOf(code);
  return missing === undefined ? { code, message } : { code, message, missing };
}

/** Thrown by `assertAllowed`. Serializes to its public payload only. */
export class RbacDeniedError extends Error {
  override readonly name = 'RbacDeniedError';
  readonly code: DenialCode;
  readonly httpStatus: 401 | 403 | 500;
  readonly payload: PublicError;

  constructor(decision: Extract<Decision, { allowed: false }>) {
    super(publicMessageOf(decision.code));
    this.code = decision.code;
    this.httpStatus = decision.httpStatus;
    this.payload = toPublicError(decision.code, decision.missing);
  }

  toJSON(): PublicError {
    return this.payload;
  }
}

/** Rejects a change from inside a storage transaction, so that the adapter rolls it back. */
export class Rejection extends Error {
  override readonly name = 'Rejection';
  readonly failure: Failure;

  constructor(code: RbacErrorCode, details?: Readonly<Record<string, unknown>>) {
    super(code);
    this.failure = fail(code, details);
  }
}
