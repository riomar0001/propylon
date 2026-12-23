import type { FeatureView, MyAccess, RoleView } from 'propylon/client';
// #region view
import { createAccessView } from 'propylon/client';

export function invoiceButtons(access: MyAccess) {
  const view = createAccessView(access);
  return {
    showEditButton: view.can('invoices', 'edit'),
    showDeleteButton: view.can('invoices', 'delete'),
  };
}
// #endregion view

// #region toggle
import { togglePermission } from 'propylon/client';

const before = { invoices: ['view'] };
export const after = togglePermission(before, 'invoices', 'edit');
// { invoices: ['view', 'edit'] }
// #endregion toggle

// #region editor
import { describeRole } from 'propylon/client';

export function checkboxes(
  role: RoleView,
  features: readonly FeatureView[],
  access: MyAccess,
) {
  return describeRole(role, features, access).features.flatMap(
    (feature) =>
      feature.options.map((option) => ({
        label: `${feature.name}: ${option.action}`,
        checked: option.isSelected,
        disabled: !option.canGive,
      })),
  );
}
// #endregion editor
