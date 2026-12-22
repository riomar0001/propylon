import { protect } from 'propylon/http';
import { rbac } from './access.js';

// Demo sign-in. Replace it with your own.
const sessions = new Map([
  ['ada-session', 'ada'],
  ['ben-session', 'ben'],
]);
const getUserId = (request) =>
  sessions.get(request.headers.get('session'));

// Takes a web `Request` and returns a web `Response`.
export const listInvoices = protect(
  rbac,
  'listInvoices',
  () => Response.json([{ id: '1', total: 120 }]),
  { getUserId },
);
