import { route, store } from '../../../routes';

export const GET = route('manage-access', ({ request, userId }) =>
  store.listAuditLogs(userId, new URL(request.url).searchParams.get('before')),
);
