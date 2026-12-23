export { assertBodyTenant } from './body.js';
export { assertAllRoutesDeclared, expressRoutes, fastifyRoutes, honoRoutes, type RouteInfo } from './routes.js';

export {
  accessOf,
  toErrorBody,
  type GuardOptions,
  type TenantGuardOptions,
  type GuardOptionsFor,
  type ErrorBody,
  type RequestAccess,
} from './shared.js';
export type { ActionResult } from './next/action.js';
export { guard as expressGuard } from './express.js';
export { guard as fastifyGuard } from './fastify.js';
export { guard as honoGuard } from './hono.js';
export { guard as protect } from './web.js';
export { guard as protectAction } from './next/action.js';
