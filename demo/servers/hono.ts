import { serve } from '@hono/node-server';
import { Hono, type Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { accessOf } from 'propylon/http';
import { guard } from 'propylon/http/hono';
import { userIdOf, type OperationName } from '../shared/access.ts';
import { createApp, type Reply } from '../shared/app.ts';
import { portOf } from '../shared/backends.ts';

const { rbac, ...app } = await createApp();
const server = new Hono();

const allow = (operation: OperationName) =>
  guard(rbac, operation, { getUserId: (c: Context) => userIdOf(c.req.header('session')) });
const send = (c: Context, { status, body }: Reply) => c.json(body, status as ContentfulStatusCode);

server.get('/me', allow('profile'), async (c) => send(c, await app.profile(accessOf(c).userId!)));
server.get('/feature', allow('manageFeature'), async (c) => send(c, await app.getFeature(accessOf(c).userId!)));
server.put('/feature', allow('manageFeature'), async (c) => {
  // A body that is not JSON becomes null, which setFeature answers with 400.
  const body: unknown = await c.req.json().catch(() => null);
  return send(c, await app.setFeature(accessOf(c).userId!, body));
});

server.get('/invoices', allow('listInvoices'), (c) => send(c, app.listInvoices()));
server.post('/invoices', allow('createInvoice'), (c) => send(c, app.createInvoice()));
server.patch('/invoices/:id', allow('payInvoice'), (c) => send(c, app.payInvoice(c.req.param('id')!)));
server.delete('/invoices/:id', allow('deleteInvoice'), (c) => send(c, app.deleteInvoice(c.req.param('id')!)));

serve({ fetch: server.fetch, port: portOf('hono'), hostname: '127.0.0.1' });
