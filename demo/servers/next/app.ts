import { guard } from 'propylon/http/next';
import { userIdOf } from '../../shared/access.ts';
import { createApp, type App, type Reply } from '../../shared/app.ts';

// Next.js can load this module once per route. The global keeps one store for all of them.
const shared = globalThis as typeof globalThis & { demoApp?: Promise<App> };
shared.demoApp ??= createApp();

export const app = await shared.demoApp;
export const options = { getUserId: (request: Request) => userIdOf(request.headers.get('session')) };
export const send = ({ status, body }: Reply) => Response.json(body, { status });
export { guard };
