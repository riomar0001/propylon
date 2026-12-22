import { rbac } from './access.js';

const view = await rbac.checkOperation('ben', 'listInvoices');
console.log('Ben views invoices:', view);

const adaDelete = await rbac.checkOperation('ada', 'deleteInvoice');
console.log('Ada deletes an invoice:', adaDelete);

const benDelete = await rbac.checkOperation('ben', 'deleteInvoice');
console.log('Ben deletes an invoice:', benDelete);
