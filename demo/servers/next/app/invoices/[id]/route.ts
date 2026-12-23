import { app, guard, options, send } from '../../../app';

type Context = { params: Promise<{ id: string }> };

export const PATCH = guard(
  app.rbac,
  'payInvoice',
  async (_request, _access, { params }: Context) => send(app.payInvoice((await params).id)),
  options,
);

export const DELETE = guard(
  app.rbac,
  'deleteInvoice',
  async (_request, _access, { params }: Context) => send(app.deleteInvoice((await params).id)),
  options,
);
