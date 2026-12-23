import express from 'express';
import { guard } from 'propylon/http/express';
import { rbac } from './access.js';

// These sample sessions let you try both users without a login screen.
// In your app, get the user ID from a session your server has verified.
const sessions = new Map([
  ['admin-demo', 'admin-1'],
  ['view-demo', 'user-1'],
]);
const getUserId = (req) => sessions.get(req.headers.session);

const app = express();

app.get(
  '/invoices',
  guard(rbac, 'listInvoices', { getUserId }),
  (req, res) => {
    res.json([{ id: '1', total: 120 }]);
  },
);

app.delete(
  '/invoices/:id',
  guard(rbac, 'deleteInvoice', { getUserId }),
  (req, res) => {
    res.json({ deleted: req.params.id });
  },
);

export const server = app.listen(process.env.PORT ?? 3000);
