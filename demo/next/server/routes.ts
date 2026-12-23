import { guard } from 'propylon/http/next';
import type { FeatureKey, OperationName } from './access.ts';
import { createStore, type Reply, type Store } from './store.ts';

// Next.js can load this module once per route. The global keeps one store for all of them.
const shared = globalThis as typeof globalThis & { demoStore?: Promise<Store> };
shared.demoStore ??= createStore();
export const store = await shared.demoStore;

const send = ({ status, body }: Reply) => Response.json(body, { status });
// A body that is not JSON becomes null, and the store refuses it as invalid input.
export const bodyOf = (request: Request): Promise<unknown> => request.json().catch(() => null);

type Params = Record<string, string>;
type Handler<P extends Params> = (input: {
  readonly request: Request;
  /** Empty only for the public sign-in routes. */
  readonly userId: string;
  readonly params: P;
}) => Reply | Promise<Reply>;

/** A Route Handler that runs only after the operation is allowed. */
export function route<P extends Params = Params>(operation: OperationName, handler: Handler<P>) {
  return guard(
    store.rbac,
    operation,
    async (request: Request, access, context: { params: Promise<P> }) =>
      send(await handler({ request, userId: access.userId ?? '', params: await context.params })),
    { getUserId: (request: Request) => store.getUserId(request.headers.get('authorization')) },
  );
}

/** `GET` and `POST` for the list of one feature. */
export const listRoutes = (feature: FeatureKey) => ({
  GET: route(`${feature}.view`, () => store.listItems(feature)),
  POST: route(`${feature}.create`, async ({ request }) => store.createItem(feature, await bodyOf(request))),
});

/** `PUT` and `DELETE` for one record of a feature. */
export const itemRoutes = (feature: FeatureKey) => ({
  PUT: route<{ id: string }>(`${feature}.edit`, async ({ request, params }) =>
    store.updateItem(feature, params.id, await bodyOf(request)),
  ),
  DELETE: route<{ id: string }>(`${feature}.delete`, ({ params }) => store.deleteItem(feature, params.id)),
});
