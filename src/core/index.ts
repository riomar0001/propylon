import { deny, type Decision } from '../errors.js';
import { isActiveAt, periodBounds, type StoredPeriod } from './instants.js';
import {
  actionsOf,
  filterPermissions,
  hasPermission,
  isEmptySet,
  listPermissions,
  subtractPermissions,
  type PermissionSet,
} from './permissions.js';

export { hasNotEnded, isActiveAt, parseInstant, type StoredPeriod } from './instants.js';
export type { PermissionSet } from './permissions.js';
export type { Decision, DenialCode } from '../errors.js';

export type GateState = 'off' | 'internal' | 'on';

export interface FeatureState {
  readonly key: string;
  /** Any value other than `on` and `internal` counts as `off` (MOD-8). */
  readonly gate: string;
  readonly supportedActions: readonly string[];
}

export interface RoleState {
  readonly id: string;
  readonly isSystem: boolean;
  readonly permissions: PermissionSet;
}

export interface AssignmentState extends StoredPeriod {
  readonly roleId: string;
  readonly revokedAt: string | null;
}

export interface GrantState extends StoredPeriod {
  readonly featureKey: string;
  readonly action: string;
  readonly revokedAt: string | null;
}

/** Everything a decision about one user in one scope reads. */
export interface AccessState {
  readonly userStatus: string | null;
  readonly features: readonly FeatureState[];
  readonly roles: readonly RoleState[];
  readonly assignments: readonly AssignmentState[];
  readonly grants: readonly GrantState[];
}

export interface EffectiveAccess {
  readonly isSystemAdmin: boolean;
  readonly permissions: PermissionSet;
}

export interface Permission {
  readonly feature: string;
  readonly action: string;
}

/** Epoch milliseconds of the exclusive end, or one of the two edges. */
export type HeldUntil = number | 'forever' | 'not-held';

export type DelegationResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: 'INVALID_PERMISSIONS' | 'MISSING_PERMISSIONS' | 'OUTLASTS_GIVER' | 'SYSTEM_ROLE_RESTRICTED';
      readonly permissions?: PermissionSet;
    };

function rolesOf(state: AccessState, assignment: AssignmentState): readonly RoleState[] {
  return state.roles.filter((role) => role.id === assignment.roleId);
}

export function evaluateAccess(state: AccessState, now: Date): EffectiveAccess {
  if (state.userStatus !== 'active') return { isSystemAdmin: false, permissions: {} };

  const at = now.getTime();
  const roles = state.assignments
    .filter((assignment) => assignment.revokedAt === null && isActiveAt(assignment, at))
    .flatMap((assignment) => rolesOf(state, assignment));
  const grants = state.grants.filter((grant) => grant.revokedAt === null && isActiveAt(grant, at));
  const isSystemAdmin = roles.some((role) => role.isSystem);

  const permissions: [string, readonly string[]][] = [];
  for (const { key, gate, supportedActions } of state.features) {
    if (gate !== 'on' && gate !== 'internal') continue;
    if (isSystemAdmin) {
      permissions.push([key, supportedActions]);
      continue;
    }
    if (gate !== 'on') continue;
    const held = supportedActions.filter(
      (action) =>
        roles.some((role) => hasPermission(role.permissions, key, action)) ||
        grants.some((grant) => grant.featureKey === key && grant.action === action),
    );
    permissions.push([key, held]);
  }
  return { isSystemAdmin, permissions: Object.fromEntries(permissions.filter(([, actions]) => actions.length > 0)) };
}

export function checkDecision(state: AccessState, required: PermissionSet, now: Date): Decision {
  if (state.userStatus === 'suspended') return deny('ACCOUNT_SUSPENDED');
  const missing = subtractPermissions(required, evaluateAccess(state, now).permissions);
  return isEmptySet(missing) ? { allowed: true } : deny('MISSING_PERMISSIONS', missing);
}

/** How long the user keeps a permission, or the system role, counting periods that follow each other without a gap. */
export function heldUntil(state: AccessState, permission: Permission | 'system-role', now: Date): HeldUntil {
  if (state.userStatus !== 'active') return 'not-held';

  const isOpen =
    permission !== 'system-role' &&
    state.features.some((feature) => feature.key === permission.feature && feature.gate === 'on');
  const givesPermission = (role: RoleState): boolean =>
    role.isSystem || (isOpen && hasPermission(role.permissions, permission.feature, permission.action));

  const sources = [
    ...state.assignments.filter((assignment) => rolesOf(state, assignment).some(givesPermission)),
    ...state.grants.filter(
      (grant) => isOpen && grant.featureKey === permission.feature && grant.action === permission.action,
    ),
  ]
    .filter((source) => source.revokedAt === null)
    .map(periodBounds)
    .filter((bounds) => bounds !== null);

  const at = now.getTime();
  if (!Number.isFinite(at)) return 'not-held';
  let until = at;
  // Once a gap appears, no later period can bridge it.
  sources.sort((a, b) => (a.start === b.start ? 0 : a.start - b.start));
  for (const { start, end } of sources) {
    if (start > until) break;
    if (end === Infinity) return 'forever';
    if (end > until) until = end;
  }
  return until > at ? until : 'not-held';
}

export interface DelegationRequest {
  readonly actor: AccessState;
  readonly permissions: PermissionSet;
  /** The part of `permissions` that a role or grant does not hold yet. Defaults to all of it (ADM-5). */
  readonly newlyAdded?: PermissionSet;
  readonly systemRole: boolean;
  readonly endsAt: string | null;
  readonly now: Date;
}

/** The guard for giving access (ADM-1 to ADM-5). */
export function checkDelegation(request: DelegationRequest): DelegationResult {
  const { actor, permissions, now } = request;
  // An unreadable end counts as "no end", the strictest reading.
  const givenEnd = periodBounds({ startsAt: null, endsAt: request.endsAt })?.end ?? Infinity;
  const outlasts = (until: HeldUntil): boolean => typeof until === 'number' && givenEnd > until;

  if (request.systemRole) {
    const until = heldUntil(actor, 'system-role', now);
    if (until === 'not-held') return { ok: false, code: 'SYSTEM_ROLE_RESTRICTED' };
    return outlasts(until) ? { ok: false, code: 'OUTLASTS_GIVER' } : { ok: true };
  }

  const unsupported = unsupportedPermissions(actor.features, request.newlyAdded ?? permissions);
  if (!isEmptySet(unsupported)) return { ok: false, code: 'INVALID_PERMISSIONS', permissions: unsupported };

  const holds = listPermissions(permissions).map((permission) => ({
    permission,
    until: heldUntil(actor, permission, now),
  }));
  const pick = (test: (until: HeldUntil) => boolean): PermissionSet =>
    filterPermissions(permissions, (feature, action) =>
      holds.some((h) => h.permission.feature === feature && h.permission.action === action && test(h.until)),
    );
  const missing = pick((until) => until === 'not-held');
  if (!isEmptySet(missing)) return { ok: false, code: 'MISSING_PERMISSIONS', permissions: missing };
  const tooLong = pick(outlasts);
  return isEmptySet(tooLong) ? { ok: true } : { ok: false, code: 'OUTLASTS_GIVER', permissions: tooLong };
}

export function unsupportedPermissions(
  features: readonly Pick<FeatureState, 'key' | 'supportedActions'>[],
  permissions: PermissionSet,
): PermissionSet {
  const supported = Object.fromEntries(features.map((feature) => [feature.key, feature.supportedActions]));
  return filterPermissions(permissions, (feature, action) => !actionsOf(supported, feature).includes(action));
}

export interface TenantFeatureInput {
  readonly isCore: boolean;
  readonly platformStatus: string;
  readonly previewTenants: readonly string[];
  readonly defaultTenantStatus: string;
  /** `null` when the tenant has not chosen a status. */
  readonly tenantStatus: string | null;
  readonly entitlements: readonly StoredPeriod[];
}

export interface TenantState {
  readonly id: string;
  readonly status: string;
}

/** Whether the platform released the feature to this tenant, before entitlements and the tenant's own choice. */
export function isReleasedTo(feature: TenantFeatureInput, tenant: TenantState): boolean {
  if (tenant.status !== 'active') return false;
  if (feature.isCore || feature.platformStatus === 'on') return true;
  return feature.platformStatus === 'internal' && feature.previewTenants.includes(tenant.id);
}

export function evaluateTenantGate(feature: TenantFeatureInput, tenant: TenantState, now: Date): GateState {
  if (!isReleasedTo(feature, tenant)) return 'off';
  if (feature.isCore) return 'on';
  if (!feature.entitlements.some((entitlement) => isActiveAt(entitlement, now.getTime()))) return 'off';
  const status = feature.tenantStatus ?? feature.defaultTenantStatus;
  return status === 'on' || status === 'internal' ? status : 'off';
}
