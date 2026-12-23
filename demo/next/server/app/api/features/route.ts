import { route, store } from '../../../routes';

export const GET = route('manage-access', ({ userId }) => store.listFeatures(userId));
