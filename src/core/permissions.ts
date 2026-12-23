export type PermissionSet<F extends string = string, A extends string = string> = {
  readonly [K in F]?: readonly A[];
};

type AnyPermissions = Readonly<Record<string, readonly string[] | undefined>>;

export function actionsOf(permissions: AnyPermissions, feature: string): readonly string[] {
  return Object.hasOwn(permissions, feature) ? (permissions[feature] ?? []) : [];
}

export function hasPermission(permissions: AnyPermissions, feature: string, action: string): boolean {
  return actionsOf(permissions, feature).includes(action);
}

export function isEmptySet(permissions: AnyPermissions): boolean {
  return Object.values(permissions).every((actions) => actions === undefined || actions.length === 0);
}

export function listPermissions(permissions: AnyPermissions): { feature: string; action: string }[] {
  return Object.entries(permissions).flatMap(([feature, actions]) =>
    (actions ?? []).map((action) => ({ feature, action })),
  );
}

export function filterPermissions(
  permissions: AnyPermissions,
  keep: (feature: string, action: string) => boolean,
): PermissionSet {
  const entries = Object.entries(permissions)
    .map(([feature, actions]) => [feature, (actions ?? []).filter((action) => keep(feature, action))] as const)
    .filter(([, actions]) => actions.length > 0);
  return Object.fromEntries(entries);
}

export function subtractPermissions(from: AnyPermissions, remove: AnyPermissions): PermissionSet {
  return filterPermissions(from, (feature, action) => !hasPermission(remove, feature, action));
}

export function mergePermissions(...sets: readonly AnyPermissions[]): PermissionSet {
  const merged = new Map<string, Set<string>>();
  for (const { feature, action } of sets.flatMap(listPermissions)) {
    const actions = merged.get(feature) ?? new Set<string>();
    merged.set(feature, actions.add(action));
  }
  return Object.fromEntries([...merged].map(([feature, actions]) => [feature, [...actions]]));
}

/** Features by name and actions in `order`, so that two equal sets look equal. Unlisted actions go last. */
export function sortPermissions(permissions: AnyPermissions, order: readonly string[]): PermissionSet {
  const rank = (action: string): number => {
    const index = order.indexOf(action);
    return index === -1 ? order.length : index;
  };
  const entries = Object.entries(permissions)
    .map(([feature, actions]) => {
      const sorted = [...(actions ?? [])].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
      return [feature, sorted] as const;
    })
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return Object.fromEntries(entries);
}

export function freezePermissions<P extends PermissionSet>(permissions: P): P {
  for (const actions of Object.values(permissions)) Object.freeze(actions);
  return Object.freeze(permissions);
}
