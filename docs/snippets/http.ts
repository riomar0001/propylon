import express from 'express';
import fastify, { type FastifyRequest } from 'fastify';
import { Hono } from 'hono';
import {
  accessOf,
  assertAllRoutesDeclared,
  expressRoutes,
  toErrorBody,
} from 'propylon/http';
import { guard as fastifyGuard } from 'propylon/http/fastify';
import { guard as honoGuard } from 'propylon/http/hono';
import { guard as actionGuard } from 'propylon/http/next/action';
import { userIdFromCookie } from './sign-in.ts';
import { rbac } from './start.ts';

import { guard } from 'propylon/http/express';
// #region express

const app = express();

app.get(
  '/invoices',
  guard(rbac, 'listInvoices', {
    getUserId: (req: express.Request) =>
      userIdFromCookie(req.headers.cookie),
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
      getUserId: (request: FastifyRequest) =>
        userIdFromCookie(request.headers.cookie),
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
export const renameInvoice = actionGuard(
  rbac,
  'editInvoice',
  async (access, id: string, name: string) => ({
    id,
    name,
    editedBy: access.userId,
  }),
  { getUserId: () => userIdFromCookie('session=demo') },
);
// #endregion action

// #region admin-errors
const isSignedIn = guard(rbac, 'createRole', {
  getUserId: (req: express.Request) =>
    userIdFromCookie(req.headers.cookie),
});

app.post('/roles', isSignedIn, express.json(), async (req, res) => {
  const { userId } = accessOf(req);
  const result = await rbac.admin.createRole(userId, req.body);
  if (result.ok) {
    res.status(201).json(result.data);
    return;
  }
  const { status, body } = toErrorBody(result) ?? {
    status: 500,
    body: {},
  };
  res.status(status).json(body);
});
// #endregion admin-errors

// #region routes
assertAllRoutesDeclared(expressRoutes(app));
// #endregion routes
