import { serve } from '@hono/node-server';
import { Hono, type Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { accessOf } from 'propylon/http';
import { guard } from 'propylon/http/hono';
import { API_PORT } from '../demo.ts';
import { FEATURES, type OperationName } from './access.ts';
import { createStore, type Reply } from './store.ts';

const store = await createStore();
const server = new Hono();

const allow = (operation: OperationName) =>
  guard(store.rbac, operation, { getUserId: (c: Context) => store.getUserId(c.req.header('authorization')) });
const send = (c: Context, { status, body }: Reply) => c.json(body, status as ContentfulStatusCode);
const actor = (c: Context) => accessOf(c).userId!;
const id = (c: Context) => c.req.param('id')!;
// A body that is not JSON becomes null, and the store refuses it as invalid input.
const bodyOf = (c: Context): Promise<unknown> => c.req.json().catch(() => null);

server.get('/api/accounts', allow('sign-in'), (c) => send(c, store.listAccounts()));
server.post('/api/sign-in', allow('sign-in'), async (c) => send(c, await store.signIn(await bodyOf(c))));
server.get('/api/me', allow('manage-access'), async (c) => send(c, await store.getProfile(actor(c))));

server.get('/api/users', allow('users.view'), async (c) => send(c, await store.listUsers()));
server.post('/api/users', allow('manage-access'), async (c) =>
  send(c, await store.createUser(actor(c), await bodyOf(c))),
);
server.put('/api/users/:id/status', allow('manage-access'), async (c) =>
  send(c, await store.setUserStatus(actor(c), id(c), await bodyOf(c))),
);
server.post('/api/users/:id/roles', allow('manage-access'), async (c) =>
  send(c, await store.assignRole(actor(c), id(c), await bodyOf(c))),
);
server.delete('/api/users/:id/roles/:roleId', allow('manage-access'), async (c) =>
  send(c, await store.revokeRole(actor(c), id(c), c.req.param('roleId')!)),
);

server.get('/api/roles', allow('manage-access'), async (c) => send(c, await store.listRoles(actor(c))));
server.post('/api/roles', allow('manage-access'), async (c) =>
  send(c, await store.createRole(actor(c), await bodyOf(c))),
);
server.put('/api/roles/:id', allow('manage-access'), async (c) =>
  send(c, await store.updateRole(actor(c), id(c), await bodyOf(c))),
);
server.delete('/api/roles/:id', allow('manage-access'), async (c) => send(c, await store.deleteRole(actor(c), id(c))));

server.get('/api/features', allow('manage-access'), async (c) => send(c, await store.listFeatures(actor(c))));
server.put('/api/features/:id', allow('manage-access'), async (c) =>
  send(c, await store.setFeatureStatus(actor(c), id(c), await bodyOf(c))),
);

server.get('/api/audit-logs', allow('manage-access'), async (c) =>
  send(c, await store.listAuditLogs(actor(c), c.req.query('before'))),
);

for (const feature of FEATURES) {
  server.get(`/api/${feature}`, allow(`${feature}.view`), (c) => send(c, store.listItems(feature)));
  server.post(`/api/${feature}`, allow(`${feature}.create`), async (c) =>
    send(c, store.createItem(feature, await bodyOf(c))),
  );
  server.put(`/api/${feature}/:id`, allow(`${feature}.edit`), async (c) =>
    send(c, store.updateItem(feature, id(c), await bodyOf(c))),
  );
  server.delete(`/api/${feature}/:id`, allow(`${feature}.delete`), (c) => send(c, store.deleteItem(feature, id(c))));
}

serve({ fetch: server.fetch, port: API_PORT, hostname: '127.0.0.1' });
