import { userIdFromCookie } from './sign-in.ts';
import { rbac } from './start.ts';

// #region web
import { guard } from 'propylon/http/web';

export const GET = guard(
  rbac,
  'listInvoices',
  (_request, access) => Response.json({ requestedBy: access.userId }),
  {
    getUserId: (request) =>
      userIdFromCookie(request.headers.get('cookie')),
  },
);
// #endregion web

// #region conditional
export const exportInvoices = guard(
  rbac,
  'exportInvoices',
  async (request, access) => {
    if (new URL(request.url).searchParams.has('withReports')) {
      await rbac.assertAllowed(access.userId, 'exportInvoices', {
        extra: { reports: ['view'] },
      });
    }
    return new Response('id,total\n');
  },
  {
    getUserId: (request) =>
      userIdFromCookie(request.headers.get('cookie')),
  },
);
// #endregion conditional
