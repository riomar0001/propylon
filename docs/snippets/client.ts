import type { FeatureView, MyAccess, RoleView } from 'propylon/client';
// #region view
import { createAccessView } from 'propylon/client';

export function invoiceActions(access: MyAccess) {
  const view = createAccessView(access);
  return { canEdit: view.can('invoices', 'edit') };
}
// #endregion view

// #region editor
import { describeRole, togglePermission } from 'propylon/client';

export function roleForm(role: RoleView, features: readonly FeatureView[], access: MyAccess) {
  const { features: groups, unused, selectedCount } = describeRole(role, features, access);
  return { groups, unused, selectedCount };
}

export const next = togglePermission({ invoices: ['view'] }, 'invoices', 'edit');
// { invoices: ['view', 'edit'] }
// #endregion editor
