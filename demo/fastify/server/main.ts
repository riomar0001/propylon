import fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { accessOf } from 'propylon/http';
import { guard } from 'propylon/http/fastify';
import { API_PORT } from '../demo.ts';
import { FEATURES, type OperationName } from './access.ts';
import { createStore, type Reply } from './store.ts';

const store = await createStore();
const server = fastify();

type WithId = { Params: { id: string } };

const allow = (operation: OperationName) => ({
  preHandler: guard(store.rbac, operation, {
    getUserId: (request: FastifyRequest<any>) => store.getUserId(request.headers.authorization),
  }),
});
const send = (reply: FastifyReply<any>, { status, body }: Reply) => reply.code(status).send(body);
const actor = (request: FastifyRequest<any>) => accessOf(request).userId!;

server.get('/api/accounts', allow('sign-in'), async (_request, reply) => send(reply, store.listAccounts()));
server.post('/api/sign-in', allow('sign-in'), async (request, reply) => send(reply, await store.signIn(request.body)));
server.get('/api/me', allow('manage-access'), async (request, reply) =>
  send(reply, await store.getProfile(actor(request))),
);

server.get('/api/users', allow('users.view'), async (_request, reply) => send(reply, await store.listUsers()));
server.post('/api/users', allow('manage-access'), async (request, reply) =>
  send(reply, await store.createUser(actor(request), request.body)),
);
server.put<WithId>('/api/users/:id/status', allow('manage-access'), async (request, reply) =>
  send(reply, await store.setUserStatus(actor(request), request.params.id, request.body)),
);
server.post<WithId>('/api/users/:id/roles', allow('manage-access'), async (request, reply) =>
  send(reply, await store.assignRole(actor(request), request.params.id, request.body)),
);
server.delete<{ Params: { id: string; roleId: string } }>(
  '/api/users/:id/roles/:roleId',
  allow('manage-access'),
  async (request, reply) =>
    send(reply, await store.revokeRole(actor(request), request.params.id, request.params.roleId)),
);

server.get('/api/roles', allow('manage-access'), async (request, reply) =>
  send(reply, await store.listRoles(actor(request))),
);
server.post('/api/roles', allow('manage-access'), async (request, reply) =>
  send(reply, await store.createRole(actor(request), request.body)),
);
server.put<WithId>('/api/roles/:id', allow('manage-access'), async (request, reply) =>
  send(reply, await store.updateRole(actor(request), request.params.id, request.body)),
);
server.delete<WithId>('/api/roles/:id', allow('manage-access'), async (request, reply) =>
  send(reply, await store.deleteRole(actor(request), request.params.id)),
);

server.get('/api/features', allow('manage-access'), async (request, reply) =>
  send(reply, await store.listFeatures(actor(request))),
);
server.put<WithId>('/api/features/:id', allow('manage-access'), async (request, reply) =>
  send(reply, await store.setFeatureStatus(actor(request), request.params.id, request.body)),
);

server.get<{ Querystring: { before?: string } }>('/api/audit-logs', allow('manage-access'), async (request, reply) =>
  send(reply, await store.listAuditLogs(actor(request), request.query.before)),
);

for (const feature of FEATURES) {
  server.get(`/api/${feature}`, allow(`${feature}.view`), async (_request, reply) =>
    send(reply, store.listItems(feature)),
  );
  server.post(`/api/${feature}`, allow(`${feature}.create`), async (request, reply) =>
    send(reply, store.createItem(feature, request.body)),
  );
  server.put<WithId>(`/api/${feature}/:id`, allow(`${feature}.edit`), async (request, reply) =>
    send(reply, store.updateItem(feature, request.params.id, request.body)),
  );
  server.delete<WithId>(`/api/${feature}/:id`, allow(`${feature}.delete`), async (request, reply) =>
    send(reply, store.deleteItem(feature, request.params.id)),
  );
}

await server.listen({ port: API_PORT, host: '127.0.0.1' });
