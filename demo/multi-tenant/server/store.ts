import { randomBytes } from 'node:crypto';
import { parseTenantId, type TenantId } from 'propylon';
import type { MyAccess } from 'propylon/client';
import { toErrorBody } from 'propylon/http';
import { createAccess, FEATURES, FIRST_ORGANIZATIONS, FIRST_USERS, STARTER_ROLES, type FeatureKey } from './access.ts';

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

/** An area that the person can open: one organization, or the platform for your own team. */
export interface Workspace {
  /** The start of every API path in this workspace. */
  readonly base: string;
  readonly name: string;
  readonly isPlatform: boolean;
  readonly isSuspended: boolean;
}

/** What the app itself keeps for one organization. Propylon keeps the roles, features and audit log. */
interface Organization {
  readonly id: TenantId;
  readonly name: string;
  status: 'active' | 'suspended' | 'closed';
  readonly memberIds: Set<string>;
  readonly items: Map<FeatureKey, Map<string, Item>>;
}

const MAX_ROWS = 50;
const MAX_ORGANIZATIONS = 20;
const MAX_PEOPLE = 200;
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
const missing = refuse(403, 'MISSING_PERMISSIONS', 'You do not have the required permission.');
const full = refuse(409, 'LIMIT_REACHED', 'The demo has no room for more rows.');

const readPosition = (before: unknown) => {
  if (before === undefined || before === null) return {};
  return /^\d{1,15}$/.test(String(before)) ? { beforeSequence: Number(before) } : null;
};
const invalidPosition = refuse(422, 'INVALID_INPUT', 'The page position is not valid.');

/** The app behind the routes. */
export async function createStore() {
  const rbac = await createAccess();
  const people = new Map<string, Person>(FIRST_USERS.map(({ id, name, email }) => [id, { id, name, email }]));
  const sessions = new Map<string, string>();
  const organizations = new Map<string, Organization>();
  let nextId = 1;
  const newId = () => String((nextId += 1));

  function addOrganization(tenantId: string, name: string, memberIds: readonly string[], hasSamples: boolean) {
    const id = parseTenantId(tenantId);
    if (!id.ok) throw new Error(id.code);
    const items = new Map<FeatureKey, Map<string, Item>>();
    for (const feature of FEATURES) {
      const rows = hasSamples ? SAMPLES[feature] : [];
      items.set(
        feature,
        new Map(
          rows.map(([title, detail]) => {
            const item = { id: newId(), name: `${name} ${title}`, detail };
            return [item.id, item];
          }),
        ),
      );
    }
    organizations.set(tenantId, { id: id.data, name, status: 'active', memberIds: new Set(memberIds), items });
  }
  for (const { id, name, admin } of FIRST_ORGANIZATIONS) addOrganization(id, name, [admin, 'consultant'], true);

  // The guard has checked the tenant, so a missing organization is a mistake in the app.
  function organizationOf(tenantId: TenantId): Organization {
    const organization = organizations.get(tenantId);
    if (!organization) throw new Error(`Unknown organization ${tenantId}`);
    return organization;
  }
  // Every read and write of records goes through here, so no query can forget the organization.
  const rowsOf = (tenantId: TenantId, feature: FeatureKey) => organizationOf(tenantId).items.get(feature)!;

  async function describe(tenantId: TenantId, person: Person): Promise<UserRow> {
    const access = await rbac.admin.myAccess(tenantId, person.id);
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
    signIn(body: unknown): Reply {
      const person = people.get(String(fieldsOf(body)['userId']));
      if (!person) return notFound;
      const [oldest] = sessions.keys();
      if (sessions.size >= MAX_SESSIONS && oldest) sessions.delete(oldest);
      const token = randomBytes(32).toString('base64url');
      sessions.set(token, person.id);
      return { status: 200, body: { token } };
    },

    /** Propylon answers for each organization, so an approved support session appears here too. */
    async listWorkspaces(userId: string): Promise<Reply> {
      const workspaces: Workspace[] = [];
      for (const { id, name, status } of organizations.values()) {
        if (!(await rbac.admin.myAccess(id, userId)).ok) continue;
        workspaces.push({ base: `t/${id}/`, name, isPlatform: false, isSuspended: status !== 'active' });
      }
      if ((await rbac.platform.admin.myAccess(userId)).ok) {
        workspaces.push({ base: 'platform/', name: 'Platform', isPlatform: true, isSuspended: false });
      }
      return { status: 200, body: { person: people.get(userId), workspaces } };
    },

    async getProfile(tenantId: TenantId, userId: string): Promise<Reply> {
      const access = await rbac.admin.myAccess(tenantId, userId);
      if (!access.ok) return replyWith(access);
      return { status: 200, body: { access: access.data } };
    },

    async listUsers(tenantId: TenantId): Promise<Reply> {
      const members = [...organizationOf(tenantId).memberIds].map((id) => people.get(id)!);
      return { status: 200, body: await Promise.all(members.map((person) => describe(tenantId, person))) };
    },
    async createUser(tenantId: TenantId, actorId: string, body: unknown): Promise<Reply> {
      const fields = fieldsOf(body);
      const name = parseText(fields['name']);
      const email = parseText(fields['email']);
      if (name === null || email === null || !/^[^\s@]+@[^\s@]+$/.test(email)) {
        return refuse(422, 'INVALID_INPUT', 'Enter a name and a valid email address.');
      }
      if (people.size >= MAX_PEOPLE) return full;
      const person = { id: `user-${randomBytes(4).toString('hex')}`, name, email };
      const roleId = fields['roleId'];
      const user = await rbac.admin.createUser(tenantId, actorId, {
        userId: person.id,
        signInName: email,
        ...(roleId !== undefined && { roleId: String(roleId) }),
      });
      if (!user.ok) return replyWith(user);
      people.set(person.id, person);
      organizationOf(tenantId).memberIds.add(person.id);
      return { status: 201, body: await describe(tenantId, person) };
    },
    async setUserStatus(tenantId: TenantId, actorId: string, userId: string, body: unknown): Promise<Reply> {
      const status = fieldsOf(body)['status'];
      if (status === 'active') return replyWith(await rbac.admin.reactivateUser(tenantId, actorId, { userId }));
      if (status !== 'suspended') return refuse(422, 'INVALID_INPUT', 'The status is active or suspended.');
      // The session stays, because the person may still work in another organization.
      const result = await rbac.admin.suspendUser(tenantId, actorId, { userId });
      return result.ok ? { status: 200, body: result.data.user } : replyWith(result);
    },
    async assignRole(tenantId: TenantId, actorId: string, userId: string, body: unknown): Promise<Reply> {
      const { roleId, endsAt } = fieldsOf(body);
      const period = endsAt === undefined ? {} : { period: { endsAt: String(endsAt) } };
      return replyWith(
        await rbac.admin.assignRole(tenantId, actorId, { userId, roleId: String(roleId), ...period }),
        201,
      );
    },
    revokeRole: async (tenantId: TenantId, actorId: string, userId: string, roleId: string): Promise<Reply> =>
      replyWith(await rbac.admin.revokeRole(tenantId, actorId, { userId, roleId })),

    // Propylon parses these inputs itself, so the request body goes in unchanged.
    listRoles: async (tenantId: TenantId, actorId: string): Promise<Reply> =>
      replyWith(await rbac.admin.listRoles(tenantId, actorId)),
    createRole: async (tenantId: TenantId, actorId: string, body: unknown): Promise<Reply> =>
      replyWith(await rbac.admin.createRole(tenantId, actorId, body as never), 201),
    updateRole: async (tenantId: TenantId, actorId: string, roleId: string, body: unknown): Promise<Reply> =>
      replyWith(await rbac.admin.updateRole(tenantId, actorId, { ...fieldsOf(body), roleId } as never)),
    deleteRole: async (tenantId: TenantId, actorId: string, roleId: string): Promise<Reply> =>
      replyWith(await rbac.admin.deleteRole(tenantId, actorId, { roleId })),

    listFeatures: async (tenantId: TenantId, actorId: string): Promise<Reply> =>
      replyWith(await rbac.admin.listFeatures(tenantId, actorId)),
    setFeatureStatus: async (tenantId: TenantId, actorId: string, key: string, body: unknown): Promise<Reply> =>
      replyWith(await rbac.admin.setFeatureStatus(tenantId, actorId, { ...fieldsOf(body), key } as never)),

    async listAuditLogs(tenantId: TenantId, actorId: string, before: unknown): Promise<Reply> {
      const position = readPosition(before);
      if (!position) return invalidPosition;
      return replyWith(await rbac.admin.readAuditLog(tenantId, actorId, { limit: 20, ...position }));
    },

    listItems: (tenantId: TenantId, feature: FeatureKey): Reply => ({
      status: 200,
      body: [...rowsOf(tenantId, feature).values()],
    }),
    createItem(tenantId: TenantId, feature: FeatureKey, body: unknown): Reply {
      const fields = parseItem(body);
      if (!fields) return invalidText;
      if (rowsOf(tenantId, feature).size >= MAX_ROWS) return full;
      const item = { id: newId(), ...fields };
      rowsOf(tenantId, feature).set(item.id, item);
      return { status: 201, body: item };
    },
    updateItem(tenantId: TenantId, feature: FeatureKey, id: string, body: unknown): Reply {
      const fields = parseItem(body);
      if (!fields) return invalidText;
      if (!rowsOf(tenantId, feature).has(id)) return notFound;
      const item = { id, ...fields };
      rowsOf(tenantId, feature).set(id, item);
      return { status: 200, body: item };
    },
    deleteItem: (tenantId: TenantId, feature: FeatureKey, id: string): Reply =>
      rowsOf(tenantId, feature).delete(id) ? { status: 200, body: { id } } : notFound,

    // The organization decides about support access. Propylon asks for its system role.
    listSupportSessions: async (tenantId: TenantId, actorId: string): Promise<Reply> =>
      replyWith(await rbac.supportSessions.list(tenantId, actorId)),
    approveSupport: async (tenantId: TenantId, actorId: string, sessionId: string): Promise<Reply> =>
      replyWith(await rbac.supportSessions.approve(tenantId, actorId, { sessionId })),
    endSupport: async (tenantId: TenantId, actorId: string, sessionId: string): Promise<Reply> =>
      replyWith(await rbac.supportSessions.end(tenantId, actorId, { sessionId })),

    // The platform. Every method of rbac.platform checks the platform role of the person itself.
    getPlatformProfile: async (userId: string): Promise<Reply> => {
      const access = await rbac.platform.admin.myAccess(userId);
      return access.ok ? { status: 200, body: { access: access.data } } : replyWith(access);
    },
    async listOrganizations(userId: string): Promise<Reply> {
      // The app owns this list, so the app has to ask before it answers.
      if (!(await rbac.platform.checkOperation(userId, 'viewTenants')).allowed) return missing;
      const rows = [];
      for (const { id, name, status } of organizations.values()) {
        const entitlements = await rbac.platform.listEntitlements(userId, { tenantId: id });
        // A support agent sees the organizations but not their plans.
        rows.push({ id, name, status, entitlements: entitlements.ok ? entitlements.data : null });
      }
      return { status: 200, body: rows };
    },
    async createOrganization(userId: string, body: unknown): Promise<Reply> {
      const fields = fieldsOf(body);
      const name = parseText(fields['name']);
      const adminName = parseText(fields['adminName']);
      const email = parseText(fields['email']);
      if (name === null || adminName === null || email === null || !/^[^\s@]+@[^\s@]+$/.test(email)) {
        return refuse(422, 'INVALID_INPUT', 'Enter both names and a valid email address.');
      }
      const id = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      if (!parseTenantId(id).ok) return refuse(422, 'INVALID_INPUT', 'Use letters or digits in the organization name.');
      if (organizations.size >= MAX_ORGANIZATIONS || people.size >= MAX_PEOPLE) return full;
      const admin = [...people.values()].find((person) => person.email.toLowerCase() === email.toLowerCase()) ?? {
        id: `user-${randomBytes(4).toString('hex')}`,
        name: adminName,
        email,
      };
      const tenant = await rbac.platform.createTenant(userId, {
        tenantId: id,
        name,
        admin: { userId: admin.id, signInName: admin.email },
        starterRoles: STARTER_ROLES,
      });
      if (!tenant.ok) return replyWith(tenant);
      people.set(admin.id, admin);
      addOrganization(id, name, [admin.id], false);
      return { status: 201, body: tenant.data };
    },
    async setOrganizationStatus(userId: string, tenantId: string, body: unknown): Promise<Reply> {
      const status = fieldsOf(body)['status'];
      if (status !== 'active' && status !== 'suspended') {
        return refuse(422, 'INVALID_INPUT', 'The status is active or suspended.');
      }
      const tenant = await rbac.platform.setTenantStatus(userId, { tenantId, status });
      if (!tenant.ok) return replyWith(tenant);
      organizations.get(tenantId)!.status = tenant.data.status;
      return { status: 200, body: tenant.data };
    },
    grantEntitlement: async (userId: string, tenantId: string, body: unknown): Promise<Reply> =>
      replyWith(await rbac.platform.grantEntitlement(userId, { ...fieldsOf(body), tenantId } as never), 201),
    revokeEntitlement: async (userId: string, tenantId: string, entitlementId: string): Promise<Reply> =>
      replyWith(await rbac.platform.revokeEntitlement(userId, { tenantId, entitlementId })),
    requestSupport: async (userId: string, tenantId: string, body: unknown): Promise<Reply> =>
      replyWith(await rbac.platform.requestSupportSession(userId, { ...fieldsOf(body), tenantId } as never), 201),
    listReleases: async (userId: string): Promise<Reply> => replyWith(await rbac.platform.listPlatformFeatures(userId)),
    updateRelease: async (userId: string, key: string, body: unknown): Promise<Reply> =>
      replyWith(await rbac.platform.updatePlatformFeature(userId, { ...fieldsOf(body), key } as never)),
    async listPlatformLogs(userId: string, before: unknown): Promise<Reply> {
      const position = readPosition(before);
      if (!position) return invalidPosition;
      return replyWith(await rbac.platform.admin.readAuditLog(userId, { limit: 20, ...position }));
    },
  };
}

export type Store = Awaited<ReturnType<typeof createStore>>;
