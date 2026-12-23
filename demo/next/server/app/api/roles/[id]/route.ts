import { bodyOf, route, store } from '../../../../routes';

export const PUT = route<{ id: string }>('manage-access', async ({ request, userId, params }) =>
  store.updateRole(userId, params.id, await bodyOf(request)),
);

export const DELETE = route<{ id: string }>('manage-access', ({ userId, params }) =>
  store.deleteRole(userId, params.id),
);
