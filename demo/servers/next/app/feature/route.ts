import { app, guard, options, send } from '../../app';

export const GET = guard(
  app.rbac,
  'manageFeature',
  async (_request, access) => send(await app.getFeature(access.userId!)),
  options,
);

export const PUT = guard(
  app.rbac,
  'manageFeature',
  async (request, access) => {
    // A body that is not JSON becomes null, which setFeature answers with 400.
    const body: unknown = await request.json().catch(() => null);
    return send(await app.setFeature(access.userId!, body));
  },
  options,
);
