import express from 'express';
import { expressGuard } from 'propylon/http';
import { rbac } from './access.js';

// Demo sign-in. Replace it with your own.
const sessions = new Map([
  ['ada-session', 'ada'],
  ['ben-session', 'ben'],
]);
const getUserId = (req) => sessions.get(req.headers.session);

const guard = (operation) =>
  expressGuard(rbac, operation, { getUserId });

const app = express();

app.get('/invoices', guard('listInvoices'), (req, res) => {
  res.json([{ id: '1', total: 120 }]);
});

app.delete('/invoices/:id', guard('deleteInvoice'), (req, res) => {
  res.json({ deleted: req.params.id });
});

app.listen(process.env.PORT ?? 3000);
