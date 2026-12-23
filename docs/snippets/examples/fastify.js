import fastify from 'fastify';
import { guard } from 'propylon/http/fastify';
import { rbac } from './access.js';

// These sample sessions let you try both users without a login screen.
// In your app, get the user ID from a session your server has verified.
const sessions = new Map([
  ['admin-demo', 'admin-1'],
  ['view-demo', 'user-1'],
]);
const getUserId = (request) => sessions.get(request.headers.session);

const app = fastify();

app.get(
  '/invoices',
  { preHandler: guard(rbac, 'listInvoices', { getUserId }) },
  async () => {
    return [{ id: '1', total: 120 }];
  },
);

app.delete(
  '/invoices/:id',
  { preHandler: guard(rbac, 'deleteInvoice', { getUserId }) },
  async (request) => {
    return { deleted: request.params.id };
  },
);

await app.listen({ port: Number(process.env.PORT ?? 3000) });
export const server = app.server;
