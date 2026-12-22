/** One route of the app and everything that runs for it. */
export interface RouteInfo {
  readonly method: string;
  readonly path: string;
  readonly handlers: readonly unknown[];
}

const guards = new WeakSet<object>();

/** Marks a function that checks a declared operation. */
export function markGuard<T extends object>(guard: T): T {
  guards.add(guard);
  return guard;
}

function isGuard(handler: unknown): boolean {
  return typeof handler === 'function' && guards.has(handler);
}

/**
 * Fails when a route has no guard of its own, so that a forgotten declaration stops the start of the app or a test
 * (DEC-8). Declare open routes too, with an operation of the access class `public`.
 */
export function assertAllRoutesDeclared(routes: readonly RouteInfo[]): void {
  if (routes.length === 0)
    throw new Error('propylon: no routes were found. Collect them after the app has registered them');
  const undeclared = routes.filter((route) => !route.handlers.some(isGuard));
  if (undeclared.length === 0) return;
  const list = undeclared.map(({ method, path }) => `${method.toUpperCase()} ${path}`).join(', ');
  throw new Error(`propylon: these routes have no access class: ${list}`);
}

interface ExpressLayer {
  readonly rawPath?: unknown;
  readonly handle?: unknown;
  readonly route?: {
    readonly path: unknown;
    readonly stack: readonly { readonly method?: string | undefined; readonly handle: unknown }[];
  };
}

function expressStack(router: unknown): readonly ExpressLayer[] {
  const { stack } = (router ?? {}) as { stack?: unknown };
  return Array.isArray(stack) ? (stack as ExpressLayer[]) : [];
}

function collectExpress(router: unknown, prefix: string): readonly RouteInfo[] {
  return expressStack(router).flatMap(({ route, handle, rawPath }): readonly RouteInfo[] => {
    if (route === undefined) {
      // Express 4 keeps only a regular expression for the mount path.
      return collectExpress(handle, `${prefix}${typeof rawPath === 'string' ? rawPath.replace(/\/$/, '') : '…'}`);
    }
    return [...new Set(route.stack.map(({ method }) => method))].map((method) => ({
      method: method ?? 'ALL',
      path: `${prefix}${String(route.path)}`,
      handlers: route.stack.filter((l) => l.method === undefined || l.method === method).map((l) => l.handle),
    }));
  });
}

/** Lists the routes of an Express 4 or 5 app, or of a router. */
export function expressRoutes(app: object): readonly RouteInfo[] {
  // Express 4 throws when `app.router` is read, so its own field comes first.
  const { _router } = app as { _router?: unknown };
  if (_router !== undefined) return collectExpress(_router, '');
  const { router } = app as { router?: unknown };
  return collectExpress(router ?? app, '');
}

interface HonoLike {
  readonly routes: readonly { readonly method: string; readonly path: string; readonly handler: unknown }[];
}

/** A sub-app with its own error handler wraps each of its handlers. */
function unwrapHono(handler: unknown): unknown {
  const { __COMPOSED_HANDLER: inner } = handler as { __COMPOSED_HANDLER?: unknown };
  return inner === undefined ? handler : unwrapHono(inner);
}

/** Lists the routes of a Hono app. Middleware from `app.use` is left out. */
export function honoRoutes(app: HonoLike): readonly RouteInfo[] {
  const routes = new Map<string, { method: string; path: string; handlers: unknown[] }>();
  for (const { method, path, handler } of app.routes) {
    const key = `${method} ${path}`;
    const route = routes.get(key) ?? { method, path, handlers: [] };
    route.handlers.push(unwrapHono(handler));
    routes.set(key, route);
  }
  // `use` and `all` look the same in the list. As in Hono itself, a function that takes `next` is middleware.
  const isMiddleware = (handler: unknown): boolean => typeof handler === 'function' && handler.length > 1;
  return [...routes.values()].filter((route) => route.method !== 'ALL' || !route.handlers.every(isMiddleware));
}

interface FastifyLike {
  // Fastify overloads `addHook` per hook name, which only `any` accepts.
  addHook(name: 'onRoute', hook: (route: any) => void): unknown;
}

/** Call it before the app registers its routes, and check the returned list after `fastify.ready()`. */
export function fastifyRoutes(app: FastifyLike): readonly RouteInfo[] {
  const routes: RouteInfo[] = [];
  app.addHook('onRoute', (route: Record<string, unknown>) => {
    const { method, url, onRequest, preParsing, preValidation, preHandler } = route;
    routes.push({
      method: Array.isArray(method) ? method.join('|') : String(method),
      path: String(url),
      handlers: [onRequest, preParsing, preValidation, preHandler].flat(),
    });
  });
  return routes;
}
