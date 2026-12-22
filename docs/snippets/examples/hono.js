import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { honoGuard } from 'propylon/http';
import { rbac } from './access.js';

// Demo sign-in. Replace it with your own.
const sessions = new Map([
  ['ada-session', 'ada'],
  ['ben-session', 'ben'],
]);
const getUserId = (c) => sessions.get(c.req.header('session'));

const guard = (operation) =>
  honoGuard(rbac, operation, { getUserId });

const app = new Hono();

app.get('/invoices', guard('listInvoices'), (c) => {
  return c.json([{ id: '1', total: 120 }]);
});

app.delete('/invoices/:id', guard('deleteInvoice'), (c) => {
  return c.json({ deleted: c.req.param('id') });
});

serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 3000) });
