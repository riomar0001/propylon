import { app, guard, options, send } from '../../app';

export const GET = guard(
  app.rbac,
  'profile',
  async (_request, access) => send(await app.profile(access.userId!)),
  options,
);
