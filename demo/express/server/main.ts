import express, { type Request, type Response } from 'express';
import { accessOf } from 'propylon/http';
import { guard } from 'propylon/http/express';
import { API_PORT } from '../demo.ts';
import { FEATURES, type OperationName } from './access.ts';
import { createStore, type Reply } from './store.ts';

const store = await createStore();
const server = express();
server.use(express.json());

type WithId = Request<{ id: string }>;

const allow = (operation: OperationName) =>
  guard(store.rbac, operation, { getUserId: (req: Request<any>) => store.getUserId(req.headers.authorization) });
const send = (res: Response, { status, body }: Reply) => res.status(status).json(body);
const actor = (req: Request<any>) => accessOf(req).userId!;

server.get('/api/accounts', allow('sign-in'), (_req, res) => {
  send(res, store.listAccounts());
});
server.post('/api/sign-in', allow('sign-in'), async (req, res) => {
  send(res, await store.signIn(req.body));
});
server.get('/api/me', allow('manage-access'), async (req, res) => {
  send(res, await store.getProfile(actor(req)));
});

server.get('/api/users', allow('users.view'), async (_req, res) => {
  send(res, await store.listUsers());
});
server.post('/api/users', allow('manage-access'), async (req, res) => {
  send(res, await store.createUser(actor(req), req.body));
});
server.put('/api/users/:id/status', allow('manage-access'), async (req: WithId, res) => {
  send(res, await store.setUserStatus(actor(req), req.params.id, req.body));
});
server.post('/api/users/:id/roles', allow('manage-access'), async (req: WithId, res) => {
  send(res, await store.assignRole(actor(req), req.params.id, req.body));
});
server.delete(
  '/api/users/:id/roles/:roleId',
  allow('manage-access'),
  async (req: Request<{ id: string; roleId: string }>, res) => {
    send(res, await store.revokeRole(actor(req), req.params.id, req.params.roleId));
  },
);

server.get('/api/roles', allow('manage-access'), async (req, res) => {
  send(res, await store.listRoles(actor(req)));
});
server.post('/api/roles', allow('manage-access'), async (req, res) => {
  send(res, await store.createRole(actor(req), req.body));
});
server.put('/api/roles/:id', allow('manage-access'), async (req: WithId, res) => {
  send(res, await store.updateRole(actor(req), req.params.id, req.body));
});
server.delete('/api/roles/:id', allow('manage-access'), async (req: WithId, res) => {
  send(res, await store.deleteRole(actor(req), req.params.id));
});

server.get('/api/features', allow('manage-access'), async (req, res) => {
  send(res, await store.listFeatures(actor(req)));
});
server.put('/api/features/:id', allow('manage-access'), async (req: WithId, res) => {
  send(res, await store.setFeatureStatus(actor(req), req.params.id, req.body));
});

server.get('/api/audit-logs', allow('manage-access'), async (req, res) => {
  send(res, await store.listAuditLogs(actor(req), req.query.before));
});

for (const feature of FEATURES) {
  server.get(`/api/${feature}`, allow(`${feature}.view`), (_req, res) => {
    send(res, store.listItems(feature));
  });
  server.post(`/api/${feature}`, allow(`${feature}.create`), (req, res) => {
    send(res, store.createItem(feature, req.body));
  });
  server.put(`/api/${feature}/:id`, allow(`${feature}.edit`), (req: WithId, res) => {
    send(res, store.updateItem(feature, req.params.id, req.body));
  });
  server.delete(`/api/${feature}/:id`, allow(`${feature}.delete`), (req: WithId, res) => {
    send(res, store.deleteItem(feature, req.params.id));
  });
}

server.listen(API_PORT, '127.0.0.1');
