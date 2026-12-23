import { app, guard, options, send } from '../../app';

export const GET = guard(app.rbac, 'listInvoices', () => send(app.listInvoices()), options);

export const POST = guard(app.rbac, 'createInvoice', () => send(app.createInvoice()), options);
