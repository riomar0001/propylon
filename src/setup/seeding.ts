import { addUser, ensureIdentityIsFree } from '../admin/administration.js';
import type { Change } from '../admin/change.js';
import type { OwnerPolicy } from '../runtime/config.js';
import { Rejection } from '../errors.js';
import {
  parsePermissionSet,
  readBoolean,
  readFields,
  readName,
  readNote,
  readSignInName,
  unwrap,
} from '../core/parse.js';
import { hasPermission, type PermissionSet } from '../core/permissions.js';
import type { Registry } from '../runtime/state.js';
import type { RoleRecord } from '../storage.js';

export interface StarterRole<F extends string = string, A extends string = string> {
  readonly name: string;
  readonly description?: string;
  readonly permissions: PermissionSet<F, A>;
  /** New users without another role get it. At most one role. Leave out core features (ST-6). */
  readonly isDefault?: boolean;
}

const FOREVER = { startsAt: null, endsAt: null } as const;

export function parseStarterRoles(input: unknown, registry: Registry): readonly RoleRecord[] {
  if (!Array.isArray(input)) throw new Rejection('INVALID_INPUT', { field: 'starterRoles' });
  const roles = (input as readonly unknown[]).map((raw): RoleRecord => {
    const role = readFields(raw, ['name', 'description', 'permissions', 'isDefault']);
    const permissions = unwrap(parsePermissionSet(role.permissions, registry.catalog));
    for (const [feature, actions] of Object.entries(permissions)) {
      const supported = registry.operations.supportedActions[feature] ?? [];
      if (!actions?.every((action) => supported.includes(action))) {
        throw new Rejection('INVALID_PERMISSIONS', { feature, problem: 'no operation checks this action' });
      }
    }
    return {
      id: crypto.randomUUID(),
      name: readName(role.name, 'name'),
      description: role.description === undefined ? '' : readNote(role.description, 'description'),
      isSystem: false,
      isDefault: role.isDefault === undefined ? false : readBoolean(role.isDefault, 'isDefault'),
      permissions,
      version: 1,
    };
  });
  if (roles.filter((role) => role.isDefault).length > 1) {
    throw new Rejection('INVALID_INPUT', { field: 'starterRoles', problem: 'only one role can be the default' });
  }
  return roles;
}

/** Adds the system role and the starter roles that are missing. Never touches a role that exists (ST-1). */
export async function seedRoles(
  change: Change,
  systemRoleName: string,
  starterRoles: readonly RoleRecord[],
): Promise<{ readonly systemRole: RoleRecord; readonly created: readonly RoleRecord[] }> {
  const existing = await change.tx.listRoles();
  const names = new Set(existing.map((role) => role.name.toLowerCase()));
  const hasDefault = existing.some((role) => role.isDefault);
  const oldSystemRole = existing.find((role) => role.isSystem);
  const systemRole: RoleRecord = oldSystemRole ?? {
    id: crypto.randomUUID(),
    name: systemRoleName,
    description: '',
    isSystem: true,
    isDefault: false,
    permissions: {},
    version: 1,
  };
  const missing = starterRoles
    .filter((role) => !names.has(role.name.toLowerCase()))
    .map((role) => ({ ...role, isDefault: role.isDefault && !hasDefault }));
  const created = oldSystemRole === undefined ? [systemRole, ...missing] : missing;
  for (const role of created) {
    await change.tx.insertRole(role);
    await change.audit({
      operation: 'create_role',
      target: { type: 'role', id: role.id },
      after: { name: role.name, permissions: role.permissions, isSystem: role.isSystem, isDefault: role.isDefault },
    });
  }
  return { systemRole, created };
}

/**
 * Makes sure that a named person is an active, permanent System Admin and the owner. Skips the guards, so only setup,
 * recovery and tenant creation may call it (ST-3, MT-15).
 */
export async function installAdmin(
  change: Change,
  input: { readonly userId: string; readonly signInName?: unknown; readonly takeOwnership: boolean },
  ownerPolicy: OwnerPolicy,
): Promise<{ readonly otherManagers: readonly string[] }> {
  const { tx, actor } = change;
  const { userId } = input;
  const roles = await tx.listRoles();
  const systemRole = roles.find((role) => role.isSystem);
  if (systemRole === undefined) throw new Error('propylon: the scope has no system role. Run the setup first');
  const given = { role: systemRole, period: FOREVER, givenBy: actor.actorId };

  const user = await tx.getUser(userId);
  if (user === null) {
    const signInName = readSignInName(input.signInName);
    await ensureIdentityIsFree(change, userId, signInName);
    await addUser(change, { userId, signInName }, given, { operation: 'create_user', reason: null });
  } else {
    if (user.status !== 'active') {
      await tx.updateUser(userId, { status: 'active' });
      await change.audit({
        operation: 'reactivate_user',
        target: { type: 'user', id: userId },
        before: { status: user.status },
        after: { status: 'active' },
      });
    }
    if (!(await change.permanentAdmins()).includes(userId)) {
      await change.giveRole(userId, systemRole, FOREVER, { givenBy: actor.actorId, operation: 'assign_role' });
    }
  }

  const scope = await tx.getScope();
  if (input.takeOwnership && scope.ownerId !== userId) {
    await tx.setOwner({ ownerId: userId, pendingOwnerId: null });
    await change.audit({
      operation: 'set_owner',
      target: { type: 'user', id: userId },
      before: { ownerId: scope.ownerId },
      after: { ownerId: userId },
    });
  }

  const managing = roles.filter((role) => role.isSystem || hasPermission(role.permissions, 'user-roles', 'create'));
  const holders = new Set<string>();
  for (const role of managing) {
    for (const assignment of await tx.listAssignments({ roleId: role.id })) {
      if (assignment.userId === userId || !change.isLive(assignment)) continue;
      holders.add(assignment.userId);
      if (role.isSystem && ownerPolicy === 'sole') await change.revokeRoleOf(assignment.userId, role.id);
    }
  }
  return { otherManagers: [...holders] };
}
