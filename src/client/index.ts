import type { FeatureView, MyAccess, RoleView } from '../administration.js';
import { actionsOf, hasPermission, listPermissions, sortPermissions, type PermissionSet } from '../permissions.js';

export type { FeatureView, MyAccess, RoleView } from '../administration.js';
export type { PermissionSet } from '../permissions.js';

export interface AccessView<F extends string = string, A extends string = string> {
  /** For showing or hiding controls only. The server checks every operation again. */
  can(feature: F, action: A): boolean;
}

/**
 * Wraps the answer of `rbac.admin.myAccess` for the user interface.
 *
 * This never protects anything (DEC-6): a user can change every value in the browser. Every operation must be checked on
 * the server. Load `myAccess` again after a denied request, and drop this view when the user switches tenants (UI-3,
 * MT-28).
 */
export function createAccessView<F extends string, A extends string>(access: MyAccess<F, A>): AccessView<F, A> {
  return Object.freeze({ can: (feature: F, action: A) => hasPermission(access.permissions, feature, action) });
}

export interface ActionOrder {
  /** The actions of the catalog in order. Defaults to `view`, `create`, `edit`, `delete`. */
  readonly actions?: readonly string[];
  readonly baseAction?: string;
}

/**
 * Switches one option of a role form and returns a new set. Choosing an action also chooses the base action, and clearing
 * the base action clears the feature (UI-5).
 */
export function togglePermission(
  permissions: PermissionSet,
  feature: string,
  action: string,
  { actions = ['view', 'create', 'edit', 'delete'], baseAction = 'view' }: ActionOrder = {},
): PermissionSet {
  if (!actions.includes(action)) throw new TypeError(`propylon: unknown action "${action}"`);
  const current = actionsOf(permissions, feature);
  const { [feature]: _replaced, ...others } = permissions;
  if (!current.includes(action)) {
    return sortPermissions({ ...others, [feature]: [...new Set([...current, baseAction, action])] }, actions);
  }
  const rest = action === baseAction ? [] : current.filter((held) => held !== action);
  return sortPermissions(rest.length === 0 ? others : { ...others, [feature]: rest }, actions);
}

export interface RoleOption {
  readonly action: string;
  readonly isSelected: boolean;
  /** A hint for disabling the option (UI-7). The server also looks at end dates. */
  readonly canGive: boolean;
}

export interface RoleDescription {
  readonly features: readonly {
    readonly key: string;
    readonly name: string;
    readonly options: readonly RoleOption[];
  }[];
  /** Saved permissions that the app does not check. Show them apart from the options (UI-6). */
  readonly unused: readonly { readonly feature: string; readonly action: string }[];
  /** Does not count `unused`. */
  readonly selectedCount: number;
}

/** The content of a role form: only supported actions, with the saved choices (UI-4). */
export function describeRole(
  role: Pick<RoleView, 'permissions' | 'unusedPermissions'>,
  features: readonly Pick<FeatureView, 'key' | 'name' | 'supportedActions'>[],
  access: Pick<MyAccess, 'isSystemAdmin' | 'permissions'>,
): RoleDescription {
  return {
    features: features
      .filter((feature) => feature.supportedActions.length > 0)
      .map(({ key, name, supportedActions }) => ({
        key,
        name,
        options: supportedActions.map((action) => ({
          action,
          isSelected: hasPermission(role.permissions, key, action),
          canGive: access.isSystemAdmin || hasPermission(access.permissions, key, action),
        })),
      })),
    unused: listPermissions(role.unusedPermissions),
    selectedCount: listPermissions(role.permissions).length,
  };
}
