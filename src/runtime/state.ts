import { isNarrower, type Catalog } from '../core/catalog.js';
import {
  evaluateTenantGate,
  isActiveAt,
  isReleasedTo,
  unsupportedPermissions,
  type AccessState,
  type TenantFeatureInput,
} from '../core/index.js';
import type { Operations } from '../core/operations.js';
import { filterPermissions, listPermissions, type PermissionSet } from '../core/permissions.js';
import type { DecisionSnapshot, SupportSessionRecord } from '../storage.js';

/** The code-side half of a decision: the catalog and the actions that the app checks. */
export interface Registry {
  readonly catalog: Catalog;
  readonly operations: Operations;
}

function supportedOf(registry: Registry, key: string): readonly string[] {
  return registry.operations.supportedActions[key] ?? [];
}

export function tenantFeature(snapshot: DecisionSnapshot, registry: Registry, key: string): TenantFeatureInput {
  const platform = snapshot.platformFeatures.find((feature) => feature.key === key);
  return {
    isCore: registry.catalog.features[key]?.isCore === true,
    platformStatus: platform?.status ?? 'off',
    previewTenants: platform?.previewTenants ?? [],
    defaultTenantStatus: platform?.defaultTenantStatus ?? 'off',
    tenantStatus: snapshot.features.find((feature) => feature.key === key)?.status ?? null,
    entitlements: snapshot.entitlements.filter((entitlement) => entitlement.featureKey === key),
  };
}

function gateOf(snapshot: DecisionSnapshot, registry: Registry, isTenant: boolean, key: string, now: Date): string {
  if (!isTenant) return snapshot.features.find((feature) => feature.key === key)?.status ?? 'off';
  if (snapshot.tenant === null) return 'off';
  return evaluateTenantGate(tenantFeature(snapshot, registry, key), snapshot.tenant, now);
}

/** The final gate of every feature: its own, or a narrower one of a feature that it requires. */
function gatesOf(
  snapshot: DecisionSnapshot,
  registry: Registry,
  isTenant: boolean,
  now: Date,
): ReadonlyMap<string, string> {
  const gates = new Map<string, string>();
  // This ends, because defineCatalog refuses features that require each other.
  const resolve = (key: string): string => {
    const known = gates.get(key);
    if (known !== undefined) return known;
    let gate = gateOf(snapshot, registry, isTenant, key, now);
    for (const required of registry.catalog.features[key]?.requires ?? []) {
      const limit = resolve(required);
      if (isNarrower(limit, gate)) gate = limit;
    }
    gates.set(key, gate);
    return gate;
  };
  for (const key of registry.catalog.featureKeys) resolve(key);
  return gates;
}

/** Whether the scope may know that the feature exists (API-8, MT-8). */
export function isVisible(snapshot: DecisionSnapshot, registry: Registry, isTenant: boolean, key: string): boolean {
  if (!Object.hasOwn(registry.catalog.features, key)) return false;
  if (!isTenant) return true;
  return snapshot.tenant !== null && isReleasedTo(tenantFeature(snapshot, registry, key), snapshot.tenant);
}

function supportRoleId(session: SupportSessionRecord): string {
  return `support:${session.id}`;
}

/** Support staff may look at access control but never change it (MT-21). */
function supportPermissions(registry: Registry, permissions: PermissionSet): PermissionSet {
  const { features, baseAction } = registry.catalog;
  return filterPermissions(permissions, (key, action) => features[key]?.isCore !== true || action === baseAction);
}

export interface ResolveOptions {
  readonly isTenant: boolean;
  /** Administration guards leave support sessions out, so that a session can never change access (MT-21). */
  readonly withSupport: boolean;
}

/** Joins the stored records with the catalog in code, at one moment. */
export function resolveState(
  snapshot: DecisionSnapshot,
  registry: Registry,
  now: Date,
  { isTenant, withSupport }: ResolveOptions,
): AccessState {
  const sessions = withSupport ? snapshot.supportSessions.filter((session) => isActiveAt(session, now.getTime())) : [];
  const sessionRoles = sessions.flatMap((session) =>
    snapshot.roles
      .filter((role) => role.id === session.roleId && !role.isSystem)
      .map((role) => ({
        id: supportRoleId(session),
        isSystem: false,
        permissions: supportPermissions(registry, role.permissions),
      })),
  );
  const gates = gatesOf(snapshot, registry, isTenant, now);
  const status = snapshot.user?.status ?? (sessionRoles.length > 0 ? 'active' : null);
  return {
    userStatus: snapshot.accountStatus === 'suspended' ? 'suspended' : status,
    features: registry.catalog.featureKeys.map((key) => ({
      key,
      gate: gates.get(key) ?? 'off',
      supportedActions: supportedOf(registry, key),
    })),
    roles: [...snapshot.roles, ...sessionRoles],
    assignments: [
      ...snapshot.assignments,
      ...sessions.map((session) => ({
        roleId: supportRoleId(session),
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        revokedAt: null,
      })),
    ],
    grants: snapshot.grants,
  };
}

/** Splits a saved set into what the app checks and what it does not (API-2). */
export function splitPermissions(
  registry: Registry,
  permissions: PermissionSet,
): { readonly used: PermissionSet; readonly unused: PermissionSet } {
  const features = registry.catalog.featureKeys.map((key) => ({ key, supportedActions: supportedOf(registry, key) }));
  const unused = unsupportedPermissions(features, permissions);
  return { used: filterPermissions(permissions, (key, action) => !unused[key]?.includes(action)), unused };
}

/** Saved permissions whose feature or action the catalog does not know (STO-15). */
export function unknownPermissions(snapshot: DecisionSnapshot, registry: Registry): readonly string[] {
  const { features, actions } = registry.catalog;
  const saved = [
    ...snapshot.roles.flatMap((role) => listPermissions(role.permissions)),
    ...snapshot.grants.map((grant) => ({ feature: grant.featureKey, action: grant.action })),
  ];
  return saved
    .filter(({ feature, action }) => !Object.hasOwn(features, feature) || !actions.includes(action))
    .map(({ feature, action }) => `${feature}:${action}`);
}
