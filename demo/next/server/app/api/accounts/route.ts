import { route, store } from '../../../routes';

export const GET = route('sign-in', () => store.listAccounts());
