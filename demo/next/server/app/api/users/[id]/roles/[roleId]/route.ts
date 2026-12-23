import { route, store } from '../../../../../../routes';

export const DELETE = route<{ id: string; roleId: string }>('manage-access', ({ userId, params }) =>
  store.revokeRole(userId, params.id, params.roleId),
);
