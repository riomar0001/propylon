import { rbac } from './access.js';

// The Viewer role grants view. That covers everything listInvoices
// requires, so this first check should return allowed: true.
const view = await rbac.checkOperation('user-1', 'listInvoices');
console.log('Viewer lists invoices:', view);

// The System Admin role allows invoice deletion.
// This call only checks access. Your server would perform the deletion.
const adminDelete = await rbac.checkOperation(
  'admin-1',
  'deleteInvoice',
);
console.log('Administrator requests deletion:', adminDelete);

// The viewer already has view, so the denial lists only the missing
// permission, delete.
const viewerDelete = await rbac.checkOperation(
  'user-1',
  'deleteInvoice',
);
console.log('Viewer requests deletion:', viewerDelete);
