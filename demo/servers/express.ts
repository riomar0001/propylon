import express, { type Request, type Response } from 'express';
import { accessOf } from 'propylon/http';
import { guard } from 'propylon/http/express';
import { userIdOf, type OperationName } from '../shared/access.ts';
import { createApp, type Reply } from '../shared/app.ts';
import { portOf } from '../shared/backends.ts';

const { rbac, ...app } = await createApp();
const server = express();
server.use(express.json());

const allow = (operation: OperationName) =>
  guard(rbac, operation, { getUserId: (req: Request) => userIdOf(req.headers.session) });
const send = (res: Response, { status, body }: Reply) => res.status(status).json(body);

server.get('/me', allow('profile'), async (req, res) => {
  send(res, await app.profile(accessOf(req).userId!));
});
server.get('/feature', allow('manageFeature'), async (req, res) => {
  send(res, await app.getFeature(accessOf(req).userId!));
});
server.put('/feature', allow('manageFeature'), async (req, res) => {
  send(res, await app.setFeature(accessOf(req).userId!, req.body));
});

server.get('/invoices', allow('listInvoices'), (_req, res) => {
  send(res, app.listInvoices());
});
server.post('/invoices', allow('createInvoice'), (_req, res) => {
  send(res, app.createInvoice());
});
server.patch('/invoices/:id', allow('payInvoice'), (req: Request<{ id: string }>, res) => {
  send(res, app.payInvoice(req.params.id));
});
server.delete('/invoices/:id', allow('deleteInvoice'), (req: Request<{ id: string }>, res) => {
  send(res, app.deleteInvoice(req.params.id));
});

server.listen(portOf('express'), '127.0.0.1');
