import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import express from 'express';
import Fastify from 'fastify';
import { Hono } from 'hono';
import { createRbac, parseTenantId, RbacDeniedError, type TenantId } from 'propylon';
import {
  accessOf,
  assertAllRoutesDeclared,
  assertBodyTenant,
  expressGuard,
  expressRoutes,
  fastifyGuard,
  fastifyRoutes,
  honoGuard,
  honoRoutes,
  protect,
  protectAction,
  toErrorBody,
} from 'propylon/http';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';
import { catalog, createWorld, data, operations, STARTER_ROLES } from './helpers.ts';
import { guard as expressHandler } from 'propylon/http/express';
import { guard as fastifyHandler } from 'propylon/http/fastify';
import { guard as honoHandler } from 'propylon/http/hono';
import { guard as webHandler } from 'propylon/http/web';
import { guard as nextactionHandler } from 'propylon/http/next/action';
import { guard as nextHandler } from 'propylon/http/next';

test('framework guard imports preserve the original HTTP API', () => {
  assert.equal(expressHandler, expressGuard);
  assert.equal(fastifyHandler, fastifyGuard);
  assert.equal(honoHandler, honoGuard);
  assert.equal(webHandler, protect);
  assert.equal(nextactionHandler, protectAction);
  assert.equal(nextHandler, protect);
});

const BASE = 'http://app.test';

/** Test identity only: a real app reads its session here. */
const userOf = (request: Request) => request.headers.get('x-user');

async function createMulti() {
  const storage = createMemoryAdapter({ tenancy: 'multi' });
  await seed({ storage, catalog, operations });
  await bootstrapAdmin({ storage, userId: 'staff', signInName: 'staff' });
  const rbac = createRbac({ tenancy: 'multi', catalog, operations, storage, onError: () => {} });
  const tenantId = data(parseTenantId('acme'));
  const admin = { userId: 'ann', signInName: 'ann' };
  data(await rbac.platform.createTenant('staff', { tenantId, name: 'Acme', admin, starterRoles: STARTER_ROLES }));
  data(await rbac.platform.grantEntitlement('staff', { tenantId, feature: 'docs', origin: 'plan' }));
  return { rbac, tenantId };
}

const tenantOf = (request: Request) => request.headers.get('x-tenant');

function post(body: string | FormData | Uint8Array<ArrayBuffer>, type?: string, tenant = 'acme'): Request {
  const headers = { 'x-user': 'ann', 'x-tenant': tenant, ...(type === undefined ? {} : { 'content-type': type }) };
  return new Request(BASE, { method: 'POST', headers, body });
}

test('protect lets the right people in and answers the rest with the public error only (API-7)', async () => {
  const { rbac, addUser, storage } = await createWorld({ cacheTtlMs: 0 });
  await addUser('reader', 'Reader');
  const handler = protect(rbac, 'editDoc', (_request, access) => Response.json(access), { getUserId: userOf });
  const call = async (user?: string) => {
    const response = await handler(new Request(BASE, user === undefined ? {} : { headers: { 'x-user': user } }));
    return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
  };
  assert.deepEqual(await call('manager'), { status: 200, cache: null, body: { userId: 'manager', tenantId: null } });
  assert.deepEqual(await call(), {
    status: 401,
    cache: 'no-store',
    body: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' },
  });
  assert.deepEqual(await call('reader'), {
    status: 403,
    cache: 'no-store',
    body: {
      code: 'MISSING_PERMISSIONS',
      message: 'You do not have the required permission.',
      missing: { docs: ['edit'] },
    },
  });
  storage.faults.failNextRead(new Error('db at 10.0.0.1'));
  assert.deepEqual(await call('manager'), {
    status: 500,
    cache: 'no-store',
    body: { code: 'INTERNAL_ERROR', message: 'Something went wrong.' },
  });
});

test('protect fails closed when the identity cannot be read, and maps a denial from inside the handler', async () => {
  const { rbac } = await createWorld();
  const errors: unknown[] = [];
  const broken = protect(rbac, 'readDoc', () => new Response('secret'), {
    getUserId: () => {
      throw new Error('session store down');
    },
    onError: (error) => errors.push(error),
  });
  const response = await broken(new Request(BASE));
  assert.equal(response.status, 500);
  assert.ok(!(await response.text()).includes('session'));
  assert.equal(errors.length, 1);

  const inner = protect(
    rbac,
    'exportDocs',
    async (_request, { userId }) => {
      await rbac.assertAllowed(userId, 'exportDocs', { extra: { mail: ['view'] } });
      return new Response('data');
    },
    { getUserId: userOf },
  );
  assert.equal((await inner(new Request(BASE, { headers: { 'x-user': 'manager' } }))).status, 403);
  const failing = protect(rbac, 'readDoc', () => Promise.reject(new Error('bug')), { getUserId: userOf });
  await assert.rejects(failing(new Request(BASE, { headers: { 'x-user': 'manager' } })), /bug/);
});

test('a public operation runs without an identity', async () => {
  const { rbac } = await createMulti();
  const handler = protect(rbac, 'health', (_request, access) => Response.json(access), {
    getUserId: () => assert.fail('not needed'),
    getTenantId: () => assert.fail('not needed'),
  });
  assert.deepEqual(await (await handler(new Request(BASE))).json(), { userId: null, tenantId: null });
});

test('an unknown operation fails when the guard is created', async () => {
  const { rbac } = await createWorld();
  // @ts-expect-error unknown operation
  assert.throws(() => protect(rbac, 'nope', () => new Response(), { getUserId: userOf }), /nope/);
  const multi = (await createMulti()).rbac;
  // @ts-expect-error a multi-tenant guard needs getTenantId
  assert.throws(() => protect(multi, 'readDoc', () => new Response(), { getUserId: userOf }), /getTenantId/);
});

test('protect passes the route context on, as Next.js route handlers need', async () => {
  const { rbac, tenantId } = await createMulti();
  type Context = { params: Promise<{ tenant: string }> };
  const GET = protect(
    rbac,
    'readDoc',
    async (_request, access, context: Context) => Response.json({ ...access, ...(await context.params) }),
    { getUserId: userOf, getTenantId: async (_request, context: Context) => (await context.params).tenant },
  );
  const request = new Request(BASE, { headers: { 'x-user': 'ann' } });
  const response = await GET(request, { params: Promise.resolve({ tenant: 'acme' }) });
  assert.deepEqual(await response.json(), { userId: 'ann', tenantId, tenant: 'acme' });
});

test('a tenant that is malformed, unknown or foreign gives the same answer (MT-6)', async () => {
  const { rbac } = await createMulti();
  const handler = protect(rbac, 'readDoc', () => new Response('x'), { getUserId: userOf, getTenantId: tenantOf });
  const answers = await Promise.all(
    ['../x', 'ghost'].map(async (tenant) => {
      const response = await handler(new Request(BASE, { headers: { 'x-user': 'ann', 'x-tenant': tenant } }));
      return [response.status, await response.json()];
    }),
  );
  assert.deepEqual(answers[0], answers[1]);
  assert.equal(answers[0]?.[0], 403);
  assert.equal((await handler(new Request(BASE))).status, 401);
});

test('a tenant ID in the body must be the active tenant (MT-3)', async () => {
  const { rbac } = await createMulti();
  const handler = protect(rbac, 'readDoc', async (request) => new Response(await request.text()), {
    getUserId: userOf,
    getTenantId: tenantOf,
  });
  const form = (tenant: string) => {
    const body = new FormData();
    body.set('tenant_id', tenant);
    return body;
  };
  const status = async (request: Request) => (await handler(request)).status;
  const json = 'application/json';
  const urlencoded = 'application/x-www-form-urlencoded';

  const same = await handler(post('{"tenantId":"acme","a":1}', json));
  assert.deepEqual(
    [same.status, await same.text()],
    [200, '{"tenantId":"acme","a":1}'],
    'the handler can still read it',
  );
  assert.equal(await status(post('{"tenantId":"other"}', json)), 422);
  assert.equal(await status(post('{"tenant_id":7}', json)), 422);
  assert.equal(await status(post('[{"a":1},{"tenantId":"other"}]', json)), 422);
  assert.equal(await status(post('{"tenantId":"other"}', 'text/plain')), 422, 'a wrong type does not hide it');
  assert.equal(await status(post('{"tenantId":"other"}', urlencoded)), 422);
  assert.equal(await status(post('a=1&tenantId=acme&tenantId=other', urlencoded)), 422);
  assert.equal(await status(post('a=1&tenantId=acme', urlencoded)), 200);
  assert.equal(await status(post(form('other'))), 422);
  assert.equal(await status(post(form('acme'))), 200);
  assert.equal(await status(post('plain text', 'text/plain')), 200);
  assert.equal(await status(post(new Uint8Array(1024 * 1024 + 1), 'application/octet-stream')), 413);
});

test('assertBodyTenant is available for bodies that the app parses itself', async () => {
  const { tenantId } = await createMulti();
  assertBodyTenant({ tenantId: 'acme' }, tenantId);
  assertBodyTenant(null, tenantId);
  assert.throws(() => assertBodyTenant({ tenant_id: 'x' }, tenantId));
});

test('protectAction returns a result instead of throwing', async () => {
  const { rbac, tenantId } = await createMulti();
  let userId: string | null = 'ann';
  const rename = protectAction(
    rbac,
    'readDoc',
    async (access, form: { name: string; tenantId?: string }) => `${access.userId}:${form.name}`,
    {
      getUserId: () => userId,
      getTenantId: () => tenantId,
    },
  );
  assert.deepEqual(await rename({ name: 'x' }), { ok: true, data: 'ann:x' });
  assert.deepEqual(await rename({ name: 'x', tenantId: 'other' }), {
    ok: false,
    error: { code: 'INVALID_INPUT', message: 'The input is not valid.' },
  });
  userId = null;
  assert.deepEqual(await rename({ name: 'x' }), {
    ok: false,
    error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' },
  });
});

test('toErrorBody maps denials and failed results to a public payload', async () => {
  const { rbac, admin } = await createWorld();
  const denied = await rbac.assertAllowed(null, 'readDoc').catch((error: unknown) => error);
  assert.ok(denied instanceof RbacDeniedError);
  assert.deepEqual(toErrorBody(denied), {
    status: 401,
    body: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' },
  });
  const conflict = await admin.setFeatureStatus('root', { key: 'docs', status: 'off', expectedVersion: 9 });
  assert.ok(!conflict.ok);
  assert.deepEqual(toErrorBody(conflict), {
    status: 409,
    body: { code: 'VERSION_CONFLICT', message: 'Someone changed this first. Load it again.' },
  });
  assert.equal(toErrorBody(new Error('other')), null);
});

async function listen(t: TestContext, app: express.Express): Promise<string> {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test('the Express guard protects a real server', async (t) => {
  const { rbac } = await createMulti();
  const app = express();
  const options = {
    getUserId: (request: express.Request) => request.get('x-user'),
    getTenantId: (request: express.Request) => request.get('x-tenant'),
    onError: () => {},
  };
  app.post('/unparsed', expressGuard(rbac, 'readDoc', options), (_request, response) => void response.send('no'));
  app.use(express.json());
  app.post(
    '/docs',
    expressGuard(rbac, 'readDoc', options),
    (request, response) => void response.json(accessOf(request)),
  );
  const base = await listen(t, app);
  const send = async (
    path: string,
    body: object,
    headers: Record<string, string> = { 'x-user': 'ann', 'x-tenant': 'acme' },
  ) => {
    const init = {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    };
    const response = await fetch(base + path, init);
    return [response.status, await response.json()];
  };
  assert.deepEqual(await send('/docs', { tenantId: 'acme' }), [200, { userId: 'ann', tenantId: 'acme' }]);
  assert.equal((await send('/docs', { tenantId: 'other' }))[0], 422);
  assert.equal((await send('/docs', {}, {}))[0], 401);
  assert.equal((await send('/docs', {}, { 'x-user': 'staff', 'x-tenant': 'acme' }))[0], 403);
  assert.equal((await send('/unparsed', { tenantId: 'other' }))[0], 500, 'a body that nobody parsed cannot be checked');
});

test('the Fastify guard protects a real server', async (t) => {
  const { rbac } = await createMulti();
  const app = Fastify();
  t.after(() => app.close());
  const guard = fastifyGuard(rbac, 'readDoc', {
    getUserId: (request: { headers: Record<string, unknown> }) => request.headers['x-user'] as string | undefined,
    getTenantId: (request: { headers: Record<string, unknown> }) => request.headers['x-tenant'],
  });
  app.post('/docs', { preHandler: guard }, async (request) => accessOf(request));
  const send = async (payload: object, user = 'ann') => {
    const headers = { 'x-user': user, 'x-tenant': 'acme' };
    const response = await app.inject({ method: 'POST', url: '/docs', headers, payload });
    return [response.statusCode, response.json()];
  };
  assert.deepEqual(await send({ tenantId: 'acme' }), [200, { userId: 'ann', tenantId: 'acme' }]);
  assert.equal((await send({ tenantId: 'other' }))[0], 422);
  assert.equal((await send({}, 'staff'))[0], 403);
});

test('the Hono guard protects a real app', async () => {
  const { rbac } = await createMulti();
  const app = new Hono();
  const guard = honoGuard(rbac, 'readDoc', {
    getUserId: (c: { req: { raw: Request } }) => userOf(c.req.raw),
    getTenantId: (c: { req: { raw: Request } }) => tenantOf(c.req.raw),
  });
  app.post('/docs', guard, async (c) => c.json({ access: accessOf(c), body: await c.req.json() }));
  const send = (body: string, user = 'ann') =>
    app.request('/docs', {
      method: 'POST',
      headers: { 'x-user': user, 'x-tenant': 'acme', 'content-type': 'application/json' },
      body,
    });
  const ok = await send('{"a":1}');
  assert.deepEqual(
    [ok.status, await ok.json()],
    [200, { access: { userId: 'ann', tenantId: 'acme' }, body: { a: 1 } }],
  );
  assert.equal((await send('{"tenantId":"other"}')).status, 422);
  assert.equal((await send('{}', 'staff')).status, 403);
});

test('accessOf throws for a request that no guard has checked', () => {
  assert.throws(() => accessOf({}), /no guard/);
});

test('every route needs a declared access class (DEC-8, LIB-15)', async () => {
  const { rbac } = await createWorld();
  const guard = expressGuard(rbac, 'readDoc', { getUserId: () => null });
  const app = express();
  const nested = express.Router();
  app.use(express.json());
  app.get('/ok', guard, (_request, response) => void response.end());
  nested.get('/inner', guard, (_request, response) => void response.end());
  app.use('/nested', nested);
  assertAllRoutesDeclared(expressRoutes(app));
  nested.delete('/forgotten', (_request, response) => void response.end());
  assert.throws(() => assertAllRoutesDeclared(expressRoutes(app)), /DELETE .*\/forgotten/);

  const hono = new Hono();
  const honoCheck = honoGuard(rbac, 'readDoc', { getUserId: () => null });
  hono.use('*', async (_c, next) => next());
  hono.get('/ok', honoCheck, (c) => c.text('ok'));
  assertAllRoutesDeclared(honoRoutes(hono));
  const sub = new Hono().onError((_error, c) => c.text('error'));
  sub.get('/ok', honoCheck, (c) => c.text('ok'));
  hono.route('/sub', sub);
  assertAllRoutesDeclared(honoRoutes(hono));
  sub.post('/forgotten', (c) => c.text('ok'));
  hono.route('/again', sub);
  assert.throws(() => assertAllRoutesDeclared(honoRoutes(hono)), /POST \/again\/forgotten/);

  const fastify = Fastify();
  const routes = fastifyRoutes(fastify);
  const preHandler = fastifyGuard(rbac, 'readDoc', { getUserId: () => null });
  fastify.get('/ok', { preHandler }, async () => 'ok');
  fastify.get('/list', { preHandler: [preHandler] }, async () => 'ok');
  await fastify.ready();
  assertAllRoutesDeclared(routes);
  await fastify.close();
  const other = Fastify();
  const otherRoutes = fastifyRoutes(other);
  other.put('/forgotten', async () => 'ok');
  await other.ready();
  assert.throws(() => assertAllRoutesDeclared(otherRoutes), /PUT \/forgotten/);
  await other.close();

  const GET = protect(rbac, 'readDoc', () => new Response(), { getUserId: userOf });
  assertAllRoutesDeclared([{ method: 'GET', path: '/api/docs', handlers: [GET] }]);
  assert.throws(() => assertAllRoutesDeclared([]), /no routes/);
});

test('the tenant type stays branded in the handler', async () => {
  const { rbac } = await createMulti();
  protect(
    rbac,
    'readDoc',
    (_request, access) => {
      const tenantId: TenantId | null = access.tenantId;
      return new Response(tenantId);
    },
    { getUserId: userOf, getTenantId: tenantOf },
  );
});
