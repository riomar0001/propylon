import type { GateState } from './core/index.js';
import type { Operations } from './operations.js';

const FEATURE_KEY = /^[a-z][a-z0-9-]*$/;
const ACTION_NAME = /^[a-z][a-z0-9-]*$/;
const MAX_KEY_LENGTH = 64;
export const GATE_STATES: readonly GateState[] = ['off', 'internal', 'on'];

const CORE_FEATURE_NAMES = {
  users: 'Users',
  roles: 'Roles',
  'user-roles': 'User roles',
  'user-grants': 'User grants',
  features: 'Features',
  'audit-log': 'Audit log',
} as const;

export type CoreFeatureKey = keyof typeof CORE_FEATURE_NAMES;
export type DefaultActions = readonly ['view', 'create', 'edit', 'delete'];

const DEFAULT_ACTIONS: DefaultActions = ['view', 'create', 'edit', 'delete'];
/** The administration operations check these, next to the base action. */
const ADMINISTRATION_ACTIONS = ['create', 'edit', 'delete'] as const;

export interface FeatureDefinition {
  readonly name: string;
  readonly description?: string;
  /** The status at first seeding. In a multi-tenant app this is the platform status. Defaults to `off`. */
  readonly defaultStatus?: GateState;
  /** Multi-tenant only: the status for a tenant that has not chosen one. Defaults to `off`. */
  readonly defaultTenantStatus?: GateState;
}

export interface CatalogFeature {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly isCore: boolean;
  readonly defaultStatus: GateState;
  readonly defaultTenantStatus: GateState;
}

export interface CatalogSnapshotEntry {
  readonly name: string;
  readonly isCore: boolean;
  readonly defaultStatus: GateState;
  readonly supportedActions: readonly string[];
}

export interface Catalog<F extends string = string, A extends string = string, B extends string = string> {
  readonly features: Readonly<Record<string, CatalogFeature>>;
  readonly featureKeys: readonly F[];
  /** All actions in canonical order, the base action first. */
  readonly actions: readonly A[];
  readonly baseAction: B;
  /** A deterministic structure to pin in one unit test (MOD-3). */
  snapshot(operations: Operations): Readonly<Record<string, CatalogSnapshotEntry>>;
}

type Letter =
  | ('a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i' | 'j' | 'k' | 'l' | 'm')
  | ('n' | 'o' | 'p' | 'q' | 'r' | 's' | 't' | 'u' | 'v' | 'w' | 'x' | 'y' | 'z');

type IsFeatureKey<K> = K extends `${Letter}${string}`
  ? K extends Lowercase<K>
    ? K extends `${string}${' ' | '_' | '.' | ':' | '/'}${string}`
      ? false
      : true
    : false
  : false;

type CheckedFeatures<T> = {
  readonly [K in keyof T]: IsFeatureKey<K> extends true
    ? { readonly [P in keyof T[K]]: P extends keyof FeatureDefinition ? FeatureDefinition[P] : never }
    : never;
};

function configError(message: string): Error {
  return new TypeError(`propylon: ${message}`);
}

function parseActions(actions: readonly string[], baseAction: string): readonly string[] {
  for (const action of actions) {
    if (!ACTION_NAME.test(action)) throw configError(`action "${action}" must match ${ACTION_NAME.source}`);
  }
  if (new Set(actions).size !== actions.length) throw configError('an action is listed twice');
  if (!actions.includes(baseAction)) throw configError(`baseAction "${baseAction}" is not in the list of actions`);
  for (const action of ADMINISTRATION_ACTIONS) {
    if (!actions.includes(action)) throw configError(`actions must include "${action}", which administration checks`);
  }
  return Object.freeze([baseAction, ...actions.filter((action) => action !== baseAction)]);
}

function parseFeature(key: string, definition: FeatureDefinition): CatalogFeature {
  if (!FEATURE_KEY.test(key) || key.length > MAX_KEY_LENGTH) {
    throw configError(
      `feature key "${key}" must match ${FEATURE_KEY.source}, with at most ${MAX_KEY_LENGTH} characters`,
    );
  }
  // Every plain object already has such a key, so a permission set could not tell whether it is there.
  if (key in {}) throw configError(`feature key "${key}" is reserved by JavaScript`);
  for (const field of Object.keys(definition)) {
    if (!['name', 'description', 'defaultStatus', 'defaultTenantStatus'].includes(field)) {
      throw configError(`feature "${key}" has an unknown field "${field}"`);
    }
  }
  if (typeof definition.name !== 'string' || definition.name.trim() === '') {
    throw configError(`feature "${key}" needs a name`);
  }
  const isCore = Object.hasOwn(CORE_FEATURE_NAMES, key);
  const fallback = isCore ? 'on' : 'off';
  const { defaultStatus = fallback, defaultTenantStatus = fallback } = definition;
  for (const [field, status] of Object.entries({ defaultStatus, defaultTenantStatus })) {
    if (!GATE_STATES.includes(status)) throw configError(`feature "${key}" has an unknown ${field} "${status}"`);
    if (isCore && status !== 'on') throw configError(`core feature "${key}" must stay on`);
  }
  return Object.freeze({
    key,
    name: definition.name,
    description: definition.description ?? '',
    isCore,
    defaultStatus,
    defaultTenantStatus,
  });
}

/**
 * Declares the product features. The six core access-control features are added automatically; declare one of their keys
 * to give it another name.
 */
export function defineCatalog<
  const T extends Readonly<Record<string, FeatureDefinition>>,
  const A extends readonly string[] = DefaultActions,
  const B extends A[number] = 'view' & A[number],
>(
  features: T & CheckedFeatures<T>,
  options: { readonly actions?: A; readonly baseAction?: B } = {},
): Catalog<(keyof T & string) | CoreFeatureKey, A[number], B> {
  const actions = parseActions(options.actions ?? DEFAULT_ACTIONS, options.baseAction ?? 'view');
  const definitions = new Map<string, FeatureDefinition>([
    ...Object.entries(CORE_FEATURE_NAMES).map(([key, name]) => [key, { name }] as const),
    ...Object.entries<FeatureDefinition>(features),
  ]);
  const parsed: Readonly<Record<string, CatalogFeature>> = Object.freeze(
    Object.fromEntries(
      [...definitions]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([key, definition]) => [key, parseFeature(key, definition)]),
    ),
  );

  const catalog: Catalog = Object.freeze({
    features: parsed,
    featureKeys: Object.freeze(Object.keys(parsed)),
    actions,
    baseAction: options.baseAction ?? 'view',
    snapshot(operations: Operations) {
      if (operations.catalog !== catalog) throw configError('the operations belong to another catalog');
      return Object.fromEntries(
        Object.values(parsed).map(({ key, name, isCore, defaultStatus }) => [
          key,
          { name, isCore, defaultStatus, supportedActions: operations.supportedActions[key] ?? [] },
        ]),
      );
    },
  });
  return catalog as Catalog<(keyof T & string) | CoreFeatureKey, A[number], B>;
}
