import fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { accessOf } from 'propylon/http';
import { guard } from 'propylon/http/fastify';
import { userIdOf, type OperationName } from '../shared/access.ts';
import { createApp, type Reply } from '../shared/app.ts';
import { portOf } from '../shared/backends.ts';

const { rbac, ...app } = await createApp();
const server = fastify();

const allow = (operation: OperationName) => ({
  preHandler: guard(rbac, operation, { getUserId: (request: FastifyRequest) => userIdOf(request.headers.session) }),
});
const send = (reply: FastifyReply, { status, body }: Reply) => reply.code(status).send(body);

type WithId = { Params: { id: string } };

server.get('/me', allow('profile'), async (request, reply) =>
  send(reply, await app.profile(accessOf(request).userId!)),
);
server.get('/feature', allow('manageFeature'), async (request, reply) =>
  send(reply, await app.getFeature(accessOf(request).userId!)),
);
server.put('/feature', allow('manageFeature'), async (request, reply) =>
  send(reply, await app.setFeature(accessOf(request).userId!, request.body)),
);

server.get('/invoices', allow('listInvoices'), async (_request, reply) => send(reply, app.listInvoices()));
server.post('/invoices', allow('createInvoice'), async (_request, reply) => send(reply, app.createInvoice()));
server.patch<WithId>('/invoices/:id', allow('payInvoice'), async (request, reply) =>
  send(reply, app.payInvoice(request.params.id)),
);
server.delete<WithId>('/invoices/:id', allow('deleteInvoice'), async (request, reply) =>
  send(reply, app.deleteInvoice(request.params.id)),
);

await server.listen({ port: portOf('fastify'), host: '127.0.0.1' });
