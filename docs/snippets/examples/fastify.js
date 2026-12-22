import fastify from 'fastify';
import { fastifyGuard } from 'propylon/http';
import { rbac } from './access.js';

// Demo sign-in. Replace it with your own.
const sessions = new Map([
  ['ada-session', 'ada'],
  ['ben-session', 'ben'],
]);
const getUserId = (request) => sessions.get(request.headers.session);

const guard = (operation) => ({
  preHandler: fastifyGuard(rbac, operation, { getUserId }),
});

const app = fastify();

app.get('/invoices', guard('listInvoices'), async () => {
  return [{ id: '1', total: 120 }];
});

app.delete('/invoices/:id', guard('deleteInvoice'), async (request) => {
  return { deleted: request.params.id };
});

await app.listen({ port: Number(process.env.PORT ?? 3000) });
