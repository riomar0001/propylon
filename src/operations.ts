import type { Catalog, CoreFeatureKey } from './catalog.js';
import {
  freezePermissions,
  hasPermission,
  mergePermissions,
  sortPermissions,
  type PermissionSet,
} from './permissions.js';

/** The base action comes first, which pairs every other action with it at compile time (MOD-5). */
export type RequireInput<F extends string, A extends string, B extends string> = {
  readonly [K in F]?: readonly [B, ...A[]];
};

export type OperationDefinition<F extends string = string, A extends string = string, B extends string = string> =
  | {
      readonly access: 'public' | 'signed-in' | 'system-admin';
      readonly require?: never;
      readonly conditionalRequire?: never;
    }
  | {
      readonly access: 'permission';
      readonly require: RequireInput<F, A, B>;
      /** Permissions that depend on the input. Pass the ones that apply as `extra` (DEC-10). */
      readonly conditionalRequire?: RequireInput<F, A, B>;
    };

export type Operation =
  | { readonly access: 'public' | 'signed-in' | 'system-admin' }
  | { readonly access: 'permission'; readonly require: PermissionSet; readonly conditionalRequire: PermissionSet };

export interface Operations<N extends string = string, F extends string = string, A extends string = string> {
  readonly catalog: Catalog<F, A>;
  readonly definitions: Readonly<Record<N, Operation>>;
  /** Derived from every requirement in the registry and in the administration operations (MOD-3). */
  readonly supportedActions: Readonly<Record<string, readonly A[]>>;
}

interface AdministrationRequirement {
  readonly feature: CoreFeatureKey;
  /** Checked together with the base action. */
  readonly action?: 'create' | 'edit' | 'delete';
}

/** The operation table of 05-interfaces.md. */
export const ADMINISTRATION = {
  listFeatures: { feature: 'features' },
  setFeatureStatus: { feature: 'features', action: 'edit' },
  listRoles: { feature: 'roles' },
  getRole: { feature: 'roles' },
  createRole: { feature: 'roles', action: 'create' },
  updateRole: { feature: 'roles', action: 'edit' },
  deleteRole: { feature: 'roles', action: 'delete' },
  assignRole: { feature: 'user-roles', action: 'create' },
  changeAssignmentPeriod: { feature: 'user-roles', action: 'edit' },
  revokeRole: { feature: 'user-roles', action: 'delete' },
  grantPermission: { feature: 'user-grants', action: 'create' },
  revokeGrant: { feature: 'user-grants', action: 'delete' },
  createUser: { feature: 'users', action: 'create' },
  suspendUser: { feature: 'users', action: 'edit' },
  reactivateUser: { feature: 'users', action: 'edit' },
  readAuditLog: { feature: 'audit-log' },
} as const satisfies Record<string, AdministrationRequirement>;

export type AdministrationOperation = keyof typeof ADMINISTRATION;

export function administrationRequirement(operation: AdministrationOperation, baseAction: string): PermissionSet {
  const { feature, action }: AdministrationRequirement = ADMINISTRATION[operation];
  return { [feature]: action === undefined ? [baseAction] : [baseAction, action] };
}

function definitionError(name: string, message: string): Error {
  return new TypeError(`propylon: operation "${name}" ${message}`);
}

function parseRequirement(catalog: Catalog, name: string, requirement: PermissionSet): PermissionSet {
  for (const [feature, actions] of Object.entries(requirement)) {
    if (!Object.hasOwn(catalog.features, feature))
      throw definitionError(name, `names the unknown feature "${feature}"`);
    if (!Array.isArray(actions)) throw definitionError(name, `needs a list of actions for "${feature}"`);
    for (const action of actions as readonly string[]) {
      if (!catalog.actions.includes(action)) throw definitionError(name, `names the unknown action "${action}"`);
    }
    if (new Set(actions).size !== actions.length) throw definitionError(name, `repeats an action of "${feature}"`);
    if (!actions.includes(catalog.baseAction)) {
      throw definitionError(name, `must require "${catalog.baseAction}" of "${feature}" with any other action`);
    }
  }
  return freezePermissions(sortPermissions(requirement, catalog.actions));
}

function parseOperation(catalog: Catalog, name: string, definition: OperationDefinition): Operation {
  if (name.trim() === '') throw new TypeError('propylon: an operation needs a name');
  switch (definition.access) {
    case 'public':
    case 'signed-in':
    case 'system-admin':
      if (definition.require !== undefined || definition.conditionalRequire !== undefined) {
        throw definitionError(name, 'can require permissions only with access "permission"');
      }
      return Object.freeze({ access: definition.access });
    case 'permission': {
      const require = parseRequirement(catalog, name, definition.require ?? {});
      if (Object.keys(require).length === 0) throw definitionError(name, 'has an empty permission set');
      const conditionalRequire = parseRequirement(catalog, name, definition.conditionalRequire ?? {});
      return Object.freeze({ access: 'permission', require, conditionalRequire });
    }
    default:
      throw definitionError(name, 'needs an access class: public, signed-in, permission or system-admin');
  }
}

function deriveSupportedActions(catalog: Catalog, operations: readonly Operation[]): Record<string, readonly string[]> {
  const required = operations.flatMap((operation) =>
    operation.access === 'permission' ? [operation.require, operation.conditionalRequire] : [],
  );
  const administration = Object.keys(ADMINISTRATION).map((name) =>
    administrationRequirement(name as AdministrationOperation, catalog.baseAction),
  );
  const used = mergePermissions(...required, ...administration);
  return Object.fromEntries(
    catalog.featureKeys.map((key) => [
      key,
      Object.freeze(catalog.actions.filter((action) => hasPermission(used, key, action))),
    ]),
  );
}

/** Declares the access class of every operation. This is the only place that names a requirement. */
export function defineOperations<F extends string, A extends string, B extends string, const N extends string>(
  catalog: Catalog<F, A, B>,
  definitions: Readonly<Record<N, OperationDefinition<NoInfer<F>, NoInfer<A>, NoInfer<B>>>>,
): Operations<N, F, A> {
  const parsed = Object.fromEntries(
    Object.entries<OperationDefinition>(definitions).map(([name, definition]) => [
      name,
      parseOperation(catalog, name, definition),
    ]),
  );
  return Object.freeze({
    catalog,
    definitions: Object.freeze(parsed) as Readonly<Record<N, Operation>>,
    supportedActions: Object.freeze(deriveSupportedActions(catalog, Object.values(parsed))) as Readonly<
      Record<string, readonly A[]>
    >,
  });
}
