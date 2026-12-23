import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { guard } from 'propylon/http/hono';
import { rbac } from './access.js';

// These sample sessions let you try both users without a login screen.
// In your app, get the user ID from a session your server has verified.
const sessions = new Map([
  ['admin-demo', 'admin-1'],
  ['view-demo', 'user-1'],
]);
const getUserId = (c) => sessions.get(c.req.header('session'));

const app = new Hono();

app.get(
  '/invoices',
  guard(rbac, 'listInvoices', { getUserId }),
  (c) => {
    return c.json([{ id: '1', total: 120 }]);
  },
);

app.delete(
  '/invoices/:id',
  guard(rbac, 'deleteInvoice', { getUserId }),
  (c) => {
    return c.json({ deleted: c.req.param('id') });
  },
);

export const server = serve({
  fetch: app.fetch,
  port: Number(process.env.PORT ?? 3000),
});
