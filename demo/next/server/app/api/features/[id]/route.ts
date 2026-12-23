import { bodyOf, route, store } from '../../../../routes';

export const PUT = route<{ id: string }>('manage-access', async ({ request, userId, params }) =>
  store.setFeatureStatus(userId, params.id, await bodyOf(request)),
);
