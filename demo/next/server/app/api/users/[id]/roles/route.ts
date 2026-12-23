import { bodyOf, route, store } from '../../../../../routes';

export const POST = route<{ id: string }>('manage-access', async ({ request, userId, params }) =>
  store.assignRole(userId, params.id, await bodyOf(request)),
);
