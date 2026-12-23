import express, { type NextFunction, type Request, type Response } from 'express';
import { accessOf } from 'propylon/http';
import { guard } from 'propylon/http/express';
import { API_PORT } from '../demo.ts';
import { FEATURES, type OperationName } from './access.ts';
import { createStore, type Reply } from './store.ts';

const store = await createStore();
const server = express();
server.use(express.json());

type WithId = Request<{ id: string }>;

const send = (res: Response, { status, body }: Reply) => res.status(status).json(body);
const signedInUser = (req: Request<any>) => store.getUserId(req.headers.authorization);

// Demo only: these two routes are open to everyone.
server.get('/api/accounts', (_req, res) => {
  send(res, store.listAccounts());
});
server.post('/api/sign-in', (req, res) => {
  send(res, store.signIn(req.body));
});

// Routes inside one organization. The address names it, and the guard checks that the person has access to it.
const allow = (operation: OperationName) =>
  guard(store.rbac, operation, {
    getUserId: signedInUser,
    getTenantId: (req: Request<any>) => req.params.tenantId,
  });
const actor = (req: Request<any>) => accessOf(req).userId!;
const tenant = (req: Request<any>) => accessOf(req).tenantId!;

server.get('/api/t/:tenantId/me', allow('manage-access'), async (req, res) => {
  send(res, await store.getProfile(tenant(req), actor(req)));
});

server.get('/api/t/:tenantId/users', allow('users.view'), async (req, res) => {
  send(res, await store.listUsers(tenant(req)));
});
server.post('/api/t/:tenantId/users', allow('manage-access'), async (req, res) => {
  send(res, await store.createUser(tenant(req), actor(req), req.body));
});
server.put('/api/t/:tenantId/users/:id/status', allow('manage-access'), async (req: WithId, res) => {
  send(res, await store.setUserStatus(tenant(req), actor(req), req.params.id, req.body));
});
server.post('/api/t/:tenantId/users/:id/roles', allow('manage-access'), async (req: WithId, res) => {
  send(res, await store.assignRole(tenant(req), actor(req), req.params.id, req.body));
});
server.delete(
  '/api/t/:tenantId/users/:id/roles/:roleId',
  allow('manage-access'),
  async (req: Request<{ id: string; roleId: string }>, res) => {
    send(res, await store.revokeRole(tenant(req), actor(req), req.params.id, req.params.roleId));
  },
);

server.get('/api/t/:tenantId/roles', allow('manage-access'), async (req, res) => {
  send(res, await store.listRoles(tenant(req), actor(req)));
});
server.post('/api/t/:tenantId/roles', allow('manage-access'), async (req, res) => {
  send(res, await store.createRole(tenant(req), actor(req), req.body));
});
server.put('/api/t/:tenantId/roles/:id', allow('manage-access'), async (req: WithId, res) => {
  send(res, await store.updateRole(tenant(req), actor(req), req.params.id, req.body));
});
server.delete('/api/t/:tenantId/roles/:id', allow('manage-access'), async (req: WithId, res) => {
  send(res, await store.deleteRole(tenant(req), actor(req), req.params.id));
});

server.get('/api/t/:tenantId/features', allow('manage-access'), async (req, res) => {
  send(res, await store.listFeatures(tenant(req), actor(req)));
});
server.put('/api/t/:tenantId/features/:id', allow('manage-access'), async (req: WithId, res) => {
  send(res, await store.setFeatureStatus(tenant(req), actor(req), req.params.id, req.body));
});

server.get('/api/t/:tenantId/audit-logs', allow('manage-access'), async (req, res) => {
  send(res, await store.listAuditLogs(tenant(req), actor(req), req.query.before));
});

server.get('/api/t/:tenantId/support-sessions', allow('manage-access'), async (req, res) => {
  send(res, await store.listSupportSessions(tenant(req), actor(req)));
});
server.post('/api/t/:tenantId/support-sessions/:id/approve', allow('manage-access'), async (req: WithId, res) => {
  send(res, await store.approveSupport(tenant(req), actor(req), req.params.id));
});
server.post('/api/t/:tenantId/support-sessions/:id/end', allow('manage-access'), async (req: WithId, res) => {
  send(res, await store.endSupport(tenant(req), actor(req), req.params.id));
});

for (const feature of FEATURES) {
  server.get(`/api/t/:tenantId/${feature}`, allow(`${feature}.view`), (req, res) => {
    send(res, store.listItems(tenant(req), feature));
  });
  server.post(`/api/t/:tenantId/${feature}`, allow(`${feature}.create`), (req, res) => {
    send(res, store.createItem(tenant(req), feature, req.body));
  });
  server.put(`/api/t/:tenantId/${feature}/:id`, allow(`${feature}.edit`), (req: WithId, res) => {
    send(res, store.updateItem(tenant(req), feature, req.params.id, req.body));
  });
  server.delete(`/api/t/:tenantId/${feature}/:id`, allow(`${feature}.delete`), (req: WithId, res) => {
    send(res, store.deleteItem(tenant(req), feature, req.params.id));
  });
}

// Routes without an organization. The store checks what the person may do on the platform.
function requireSignIn(req: Request, res: Response, next: NextFunction) {
  const userId = signedInUser(req);
  if (userId === undefined) {
    res.status(401).json({ code: 'UNAUTHENTICATED', message: 'Sign in first.' });
    return;
  }
  res.locals.userId = userId;
  next();
}
const staff = (res: Response): string => res.locals.userId;

server.get('/api/workspaces', requireSignIn, async (_req, res) => {
  send(res, await store.listWorkspaces(staff(res)));
});

const platform = express.Router();
platform.use(requireSignIn);
platform.get('/me', async (_req, res) => {
  send(res, await store.getPlatformProfile(staff(res)));
});
platform.get('/organizations', async (_req, res) => {
  send(res, await store.listOrganizations(staff(res)));
});
platform.post('/organizations', async (req, res) => {
  send(res, await store.createOrganization(staff(res), req.body));
});
platform.put('/organizations/:id/status', async (req: WithId, res) => {
  send(res, await store.setOrganizationStatus(staff(res), req.params.id, req.body));
});
platform.post('/organizations/:id/entitlements', async (req: WithId, res) => {
  send(res, await store.grantEntitlement(staff(res), req.params.id, req.body));
});
platform.delete(
  '/organizations/:id/entitlements/:entitlementId',
  async (req: Request<{ id: string; entitlementId: string }>, res) => {
    send(res, await store.revokeEntitlement(staff(res), req.params.id, req.params.entitlementId));
  },
);
platform.post('/organizations/:id/support-sessions', async (req: WithId, res) => {
  send(res, await store.requestSupport(staff(res), req.params.id, req.body));
});
platform.get('/releases', async (_req, res) => {
  send(res, await store.listReleases(staff(res)));
});
platform.put('/releases/:id', async (req: WithId, res) => {
  send(res, await store.updateRelease(staff(res), req.params.id, req.body));
});
platform.get('/audit-logs', async (req, res) => {
  send(res, await store.listPlatformLogs(staff(res), req.query.before));
});
server.use('/api/platform', platform);

server.listen(API_PORT, '127.0.0.1');
