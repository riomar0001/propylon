import express from 'express';
import fastify, { type FastifyRequest } from 'fastify';
import { Hono } from 'hono';
import { accessOf, assertAllRoutesDeclared, expressGuard, expressRoutes } from 'propylon/http';
import { fastifyGuard, honoGuard, protectAction, toErrorBody } from 'propylon/http';
import { userIdFromCookie } from './sign-in.ts';
import { rbac } from './start.ts';

// #region web
import { protect } from 'propylon/http';

export const GET = protect(
  rbac,
  'listInvoices',
  (_request, access) => Response.json({ requestedBy: access.userId }),
  { getUserId: (request) => userIdFromCookie(request.headers.get('cookie')) },
);
// #endregion web

// #region express
const app = express();

app.get(
  '/invoices',
  expressGuard(rbac, 'listInvoices', {
    getUserId: (req: express.Request) => userIdFromCookie(req.headers.cookie),
  }),
  (req, res) => {
    res.json({ requestedBy: accessOf(req).userId });
  },
);
// #endregion express

// #region fastify
const server = fastify();

server.get(
  '/invoices',
  {
    preHandler: fastifyGuard(rbac, 'listInvoices', {
      getUserId: (request: FastifyRequest) => userIdFromCookie(request.headers.cookie),
    }),
  },
  async (request) => ({ requestedBy: accessOf(request).userId }),
);
// #endregion fastify

// #region hono
const hono = new Hono();

hono.get(
  '/invoices',
  honoGuard(rbac, 'listInvoices', {
    getUserId: (c) => userIdFromCookie(c.req.raw.headers.get('cookie')),
  }),
  (c) => c.json({ requestedBy: accessOf(c).userId }),
);
// #endregion hono

// #region action
export const renameInvoice = protectAction(
  rbac,
  'editInvoice',
  async (access, id: string, name: string) => ({ id, name, editedBy: access.userId }),
  { getUserId: () => userIdFromCookie('session=demo') },
);
// #endregion action

// #region conditional
export const exportInvoices = protect(
  rbac,
  'exportInvoices',
  async (request, access) => {
    if (new URL(request.url).searchParams.has('withReports')) {
      await rbac.assertAllowed(access.userId, 'exportInvoices', { extra: { reports: ['view'] } });
    }
    return new Response('id,total\n');
  },
  { getUserId: (request) => userIdFromCookie(request.headers.get('cookie')) },
);
// #endregion conditional

// #region admin-errors
const isSignedIn = expressGuard(rbac, 'createRole', {
  getUserId: (req: express.Request) => userIdFromCookie(req.headers.cookie),
});

app.post('/roles', isSignedIn, express.json(), async (req, res) => {
  const { userId } = accessOf(req);
  const result = await rbac.admin.createRole(userId, req.body);
  if (result.ok) {
    res.status(201).json(result.data);
    return;
  }
  const { status, body } = toErrorBody(result) ?? { status: 500, body: {} };
  res.status(status).json(body);
});
// #endregion admin-errors

// #region routes
assertAllRoutesDeclared(expressRoutes(app));
// #endregion routes
