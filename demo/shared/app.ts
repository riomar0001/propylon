import { toErrorBody } from 'propylon/http';
import { createAccess, type Access } from './access.ts';

/** What a route sends back. Each framework writes it in its own way. */
export interface Reply {
  readonly status: number;
  readonly body: unknown;
}

export interface Invoice {
  readonly id: string;
  readonly customer: string;
  readonly total: number;
  readonly paid: boolean;
}

const MAX_INVOICES = 20;
const CUSTOMERS = ['Harbor Books', 'Northside Dental', 'Willow Bakery', 'Summit Cycles', 'Juniper Studio'];
const GATE_STATES = ['on', 'internal', 'off'] as const;

type Result = Awaited<ReturnType<Access['admin']['myAccess' | 'listFeatures' | 'setFeatureStatus']>>;

function replyWith(result: Result): Reply {
  if (result.ok) return { status: 200, body: result.data };
  const error = toErrorBody(result);
  if (!error) throw new Error(`Unexpected result: ${result.code}`);
  return error;
}

function parseGateChange(body: unknown) {
  if (typeof body !== 'object' || body === null) return null;
  const { status, expectedVersion } = body as Record<string, unknown>;
  const state = GATE_STATES.find((known) => known === status);
  if (!state || typeof expectedVersion !== 'number' || !Number.isSafeInteger(expectedVersion)) return null;
  return { status: state, expectedVersion };
}

/** The invoice app itself. It has no access checks: the guard of each framework runs before these functions. */
export async function createApp() {
  const rbac = await createAccess();
  const invoices = new Map<string, Invoice>();
  let nextNumber = 1;

  function addInvoice(paid = false): Invoice {
    const id = String(nextNumber);
    const customer = CUSTOMERS[(nextNumber - 1) % CUSTOMERS.length]!;
    const invoice = { id, customer, total: 80 + ((nextNumber * 145) % 600), paid };
    invoices.set(id, invoice);
    nextNumber += 1;
    return invoice;
  }
  addInvoice(true);
  addInvoice();
  addInvoice();

  const notFound: Reply = { status: 404, body: { code: 'INVOICE_NOT_FOUND' } };

  return {
    rbac,
    profile: async (userId: string): Promise<Reply> => replyWith(await rbac.admin.myAccess(userId)),

    async getFeature(userId: string): Promise<Reply> {
      const features = await rbac.admin.listFeatures(userId);
      if (!features.ok) return replyWith(features);
      return { status: 200, body: features.data.find(({ key }) => key === 'invoices') };
    },
    async setFeature(userId: string, body: unknown): Promise<Reply> {
      const change = parseGateChange(body);
      if (!change) return { status: 400, body: { code: 'INVALID_BODY' } };
      return replyWith(await rbac.admin.setFeatureStatus(userId, { key: 'invoices', ...change }));
    },

    listInvoices: (): Reply => ({ status: 200, body: [...invoices.values()] }),
    createInvoice(): Reply {
      if (invoices.size >= MAX_INVOICES) return { status: 409, body: { code: 'TOO_MANY_INVOICES' } };
      return { status: 201, body: addInvoice() };
    },
    payInvoice(id: string): Reply {
      const invoice = invoices.get(id);
      if (!invoice) return notFound;
      const paid = { ...invoice, paid: true };
      invoices.set(id, paid);
      return { status: 200, body: paid };
    },
    deleteInvoice: (id: string): Reply => (invoices.delete(id) ? { status: 200, body: { deleted: id } } : notFound),
  };
}

export type App = Awaited<ReturnType<typeof createApp>>;
