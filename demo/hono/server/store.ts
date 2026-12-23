import { randomBytes } from 'node:crypto';
import type { MyAccess } from 'propylon/client';
import { toErrorBody } from 'propylon/http';
import { createAccess, FEATURES, FIRST_USERS, type FeatureKey } from './access.ts';

/** What a route sends back. The framework decides how to write it. */
export interface Reply {
  readonly status: number;
  readonly body: unknown;
}

export interface Person {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

export interface UserRow extends Person {
  readonly status: 'active' | 'suspended';
  /** Empty for a suspended account, whose access is closed. */
  readonly roles: MyAccess['roles'];
}

export interface Item {
  readonly id: string;
  readonly name: string;
  readonly detail: string;
}

const MAX_ROWS = 50;
const MAX_SESSIONS = 200;
const MAX_TEXT = 80;

const SAMPLES: Record<FeatureKey, readonly (readonly [name: string, detail: string])[]> = {
  invoices: [
    ['Invoice 1001', '$225.00, paid'],
    ['Invoice 1002', '$370.00, due in 14 days'],
    ['Invoice 1003', '$515.00, overdue'],
  ],
  customers: [
    ['Harbor Books', 'Retail'],
    ['Northside Dental', 'Healthcare'],
    ['Willow Bakery', 'Food and drink'],
  ],
  products: [
    ['Starter plan', '$19 a month'],
    ['Team plan', '$49 a month'],
    ['Setup service', '$300 once'],
  ],
  orders: [
    ['Order 501', 'Harbor Books, shipped'],
    ['Order 502', 'Willow Bakery, packing'],
    ['Order 503', 'Northside Dental, new'],
  ],
  reports: [
    ['Monthly revenue', 'Updated today'],
    ['Late payments', 'Updated yesterday'],
  ],
};

type Result = { readonly ok: true; readonly data: unknown } | { readonly ok: false; readonly code: string };

function replyWith(result: Result, status = 200): Reply {
  if (result.ok) return { status, body: result.data };
  const error = toErrorBody(result);
  if (!error) throw new Error(`Unexpected result: ${result.code}`);
  return error;
}

function refuse(status: number, code: string, message: string): Reply {
  return { status, body: { code, message } };
}

const fieldsOf = (body: unknown): Record<string, unknown> =>
  typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};

function parseText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.normalize('NFC').trim();
  return text.length > 0 && text.length <= MAX_TEXT ? text : null;
}

function parseItem(body: unknown): Omit<Item, 'id'> | null {
  const fields = fieldsOf(body);
  const name = parseText(fields['name']);
  const detail = parseText(fields['detail']);
  return name === null || detail === null ? null : { name, detail };
}

const invalidText = refuse(422, 'INVALID_INPUT', `Fill in every field with at most ${MAX_TEXT} characters.`);
const notFound = refuse(404, 'NOT_FOUND', 'This no longer exists. Load the page again.');
const full = refuse(409, 'LIMIT_REACHED', `The demo keeps at most ${MAX_ROWS} rows.`);

/** The app behind the routes. It is the same in every demo, and each framework puts its own guard in front. */
export async function createStore() {
  const rbac = await createAccess();
  const people = new Map<string, Person>(FIRST_USERS.map(({ id, name, email }) => [id, { id, name, email }]));
  const sessions = new Map<string, string>();
  const items = new Map<FeatureKey, Map<string, Item>>();
  let nextId = 1;
  const newId = () => String((nextId += 1));

  for (const feature of FEATURES) {
    const rows = SAMPLES[feature].map(([name, detail]) => ({ id: newId(), name, detail }));
    items.set(feature, new Map(rows.map((row) => [row.id, row])));
  }
  const rowsOf = (feature: FeatureKey) => items.get(feature)!;

  async function describe(person: Person): Promise<UserRow> {
    const access = await rbac.admin.myAccess(person.id);
    if (access.ok) return { ...person, status: 'active', roles: access.data.roles };
    if (access.code !== 'ACCOUNT_SUSPENDED') throw new Error(access.code);
    return { ...person, status: 'suspended', roles: [] };
  }

  return {
    rbac,

    /** Reads the session that this server created at sign-in. */
    getUserId(authorization: unknown): string | undefined {
      if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) return undefined;
      return sessions.get(authorization.slice('Bearer '.length));
    },

    // Demo only: anyone can list the accounts and sign in without a password.
    listAccounts: (): Reply => ({ status: 200, body: [...people.values()] }),
    async signIn(body: unknown): Promise<Reply> {
      const person = people.get(String(fieldsOf(body)['userId']));
      if (!person) return notFound;
      const access = await rbac.admin.myAccess(person.id);
      if (!access.ok) return replyWith(access);
      const [oldest] = sessions.keys();
      if (sessions.size >= MAX_SESSIONS && oldest) sessions.delete(oldest);
      const token = randomBytes(32).toString('base64url');
      sessions.set(token, person.id);
      return { status: 200, body: { token } };
    },

    async getProfile(userId: string): Promise<Reply> {
      const access = await rbac.admin.myAccess(userId);
      if (!access.ok) return replyWith(access);
      return { status: 200, body: { person: people.get(userId), access: access.data } };
    },

    async listUsers(): Promise<Reply> {
      return { status: 200, body: await Promise.all([...people.values()].map(describe)) };
    },
    async createUser(actorId: string, body: unknown): Promise<Reply> {
      const fields = fieldsOf(body);
      const name = parseText(fields['name']);
      const email = parseText(fields['email']);
      if (name === null || email === null || !/^[^\s@]+@[^\s@]+$/.test(email)) {
        return refuse(422, 'INVALID_INPUT', 'Enter a name and a valid email address.');
      }
      if (people.size >= MAX_ROWS) return full;
      const person = { id: `user-${randomBytes(4).toString('hex')}`, name, email };
      const roleId = fields['roleId'];
      const user = await rbac.admin.createUser(actorId, {
        userId: person.id,
        signInName: email,
        ...(roleId !== undefined && { roleId: String(roleId) }),
      });
      if (!user.ok) return replyWith(user);
      people.set(person.id, person);
      return { status: 201, body: await describe(person) };
    },
    async setUserStatus(actorId: string, userId: string, body: unknown): Promise<Reply> {
      const status = fieldsOf(body)['status'];
      if (status === 'active') return replyWith(await rbac.admin.reactivateUser(actorId, { userId }));
      if (status !== 'suspended') return refuse(422, 'INVALID_INPUT', 'The status is active or suspended.');
      const result = await rbac.admin.suspendUser(actorId, { userId });
      if (!result.ok) return replyWith(result);
      for (const [token, owner] of sessions) if (owner === userId) sessions.delete(token);
      return { status: 200, body: result.data.user };
    },
    async assignRole(actorId: string, userId: string, body: unknown): Promise<Reply> {
      const { roleId, endsAt } = fieldsOf(body);
      const period = endsAt === undefined ? {} : { period: { endsAt: String(endsAt) } };
      return replyWith(await rbac.admin.assignRole(actorId, { userId, roleId: String(roleId), ...period }), 201);
    },
    revokeRole: async (actorId: string, userId: string, roleId: string): Promise<Reply> =>
      replyWith(await rbac.admin.revokeRole(actorId, { userId, roleId })),

    // Propylon parses these inputs itself, so the request body goes in unchanged.
    listRoles: async (actorId: string): Promise<Reply> => replyWith(await rbac.admin.listRoles(actorId)),
    createRole: async (actorId: string, body: unknown): Promise<Reply> =>
      replyWith(await rbac.admin.createRole(actorId, body as never), 201),
    updateRole: async (actorId: string, roleId: string, body: unknown): Promise<Reply> =>
      replyWith(await rbac.admin.updateRole(actorId, { ...fieldsOf(body), roleId } as never)),
    deleteRole: async (actorId: string, roleId: string): Promise<Reply> =>
      replyWith(await rbac.admin.deleteRole(actorId, { roleId })),

    listFeatures: async (actorId: string): Promise<Reply> => replyWith(await rbac.admin.listFeatures(actorId)),
    setFeatureStatus: async (actorId: string, key: string, body: unknown): Promise<Reply> =>
      replyWith(await rbac.admin.setFeatureStatus(actorId, { ...fieldsOf(body), key } as never)),

    async listAuditLogs(actorId: string, before: unknown): Promise<Reply> {
      const isFirstPage = before === undefined || before === null;
      if (!isFirstPage && !/^\d{1,15}$/.test(String(before))) {
        return refuse(422, 'INVALID_INPUT', 'The page position is not valid.');
      }
      const position = isFirstPage ? {} : { beforeSequence: Number(before) };
      return replyWith(await rbac.admin.readAuditLog(actorId, { limit: 20, ...position }));
    },

    listItems: (feature: FeatureKey): Reply => ({ status: 200, body: [...rowsOf(feature).values()] }),
    createItem(feature: FeatureKey, body: unknown): Reply {
      const fields = parseItem(body);
      if (!fields) return invalidText;
      if (rowsOf(feature).size >= MAX_ROWS) return full;
      const item = { id: newId(), ...fields };
      rowsOf(feature).set(item.id, item);
      return { status: 201, body: item };
    },
    updateItem(feature: FeatureKey, id: string, body: unknown): Reply {
      const fields = parseItem(body);
      if (!fields) return invalidText;
      if (!rowsOf(feature).has(id)) return notFound;
      const item = { id, ...fields };
      rowsOf(feature).set(id, item);
      return { status: 200, body: item };
    },
    deleteItem: (feature: FeatureKey, id: string): Reply =>
      rowsOf(feature).delete(id) ? { status: 200, body: { id } } : notFound,
  };
}

export type Store = Awaited<ReturnType<typeof createStore>>;
