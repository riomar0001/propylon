import { createServer } from 'node:http';
import { toErrorBody } from 'propylon/http';
import { rbac } from './access.js';

// These sample sessions let you try both users without a login screen.
// In your app, get the user ID from a session your server has verified.
const sessions = new Map([
  ['admin-demo', 'admin-1'],
  ['view-demo', 'user-1'],
]);

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function handle(req, res) {
  const userId = sessions.get(req.headers.session);

  if (req.method === 'GET' && req.url === '/invoices') {
    await rbac.assertAllowed(userId, 'listInvoices');
    return send(res, 200, [{ id: '1', total: 120 }]);
  }
  if (req.method === 'DELETE' && req.url.startsWith('/invoices/')) {
    await rbac.assertAllowed(userId, 'deleteInvoice');
    return send(res, 200, {
      deleted: req.url.slice('/invoices/'.length),
    });
  }
  return send(res, 404, { code: 'NOT_FOUND' });
}

export const server = createServer((req, res) => {
  handle(req, res).catch((error) => {
    const known = toErrorBody(error);
    if (known) return send(res, known.status, known.body);
    console.error(error);
    return send(res, 500, { code: 'INTERNAL_ERROR' });
  });
}).listen(process.env.PORT ?? 3000);
