import { guard } from 'propylon/http/web';
import { rbac } from './access.js';

// These sample sessions let you try both users without a login screen.
// In your app, get the user ID from a session your server has verified.
const sessions = new Map([
  ['admin-demo', 'admin-1'],
  ['view-demo', 'user-1'],
]);
const getUserId = (request) =>
  sessions.get(request.headers.get('session'));

// Takes a web `Request` and returns a web `Response`.
export const listInvoices = guard(
  rbac,
  'listInvoices',
  () => Response.json([{ id: '1', total: 120 }]),
  { getUserId },
);
