import { bodyOf, route, store } from '../../../routes';

export const GET = route('users.view', () => store.listUsers());

export const POST = route('manage-access', async ({ request, userId }) =>
  store.createUser(userId, await bodyOf(request)),
);
