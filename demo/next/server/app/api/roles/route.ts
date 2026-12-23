import { bodyOf, route, store } from '../../../routes';

export const GET = route('manage-access', ({ userId }) => store.listRoles(userId));

export const POST = route('manage-access', async ({ request, userId }) =>
  store.createRole(userId, await bodyOf(request)),
);
