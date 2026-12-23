import { bodyOf, route, store } from '../../../routes';

export const POST = route('sign-in', async ({ request }) => store.signIn(await bodyOf(request)));
