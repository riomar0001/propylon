# Propylon

Feature-gated role-based access control for TypeScript and Node.js.

- You declare features and operations once. The compiler rejects a wrong feature, action or operation name.
- Every check looks at the account, the feature gate, the roles, the direct grants and their periods.
- Nobody can give access that they do not hold, change their own access, or remove the last administrator.
- When a store or a check fails, the answer is "no".
- One app, or many isolated tenants with a platform team above them.

The root, `core` and `client` entry points have no runtime dependencies.

## Requirements

Node.js 20 or later, ES modules, TypeScript 5.4 or later with `strict` and `exactOptionalPropertyTypes`.
`propylon/postgres` needs the `pg` package. It is tested with PostgreSQL 17.

## Start

```ts
import { createRbac, defineCatalog, defineOperations } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on' },
  reports: { name: 'Reports', defaultStatus: 'internal' },
});

const operations = defineOperations(catalog, {
  health: { access: 'public' },
  profile: { access: 'signed-in' },
  listInvoices: { access: 'permission', require: { invoices: ['view'] } },
  editInvoice: { access: 'permission', require: { invoices: ['view', 'edit'] } },
  exportInvoices: {
    access: 'permission',
    require: { invoices: ['view'] },
    conditionalRequire: { reports: ['view'] },
  },
});

const storage = createMemoryAdapter();

// In a deployment script, not in the app:
await seed({
  storage,
  catalog,
  operations,
  starterRoles: [{ name: 'Clerk', permissions: { invoices: ['view', 'edit'] } }],
});
await bootstrapAdmin({ storage, userId: 'user-1', signInName: 'ada@example.com' });

// In the app:
const rbac = createRbac({ tenancy: 'single', catalog, operations, storage });

const decision = await rbac.checkOperation('user-1', 'editInvoice');
if (!decision.allowed) console.log(decision.httpStatus, decision.code, decision.missing);
```

The user ID must come from your sign-in. Propylon starts after the identity of the user is proven.

A feature has one of three states: `on`, `internal` (System Admins only) and `off`. Propylon adds six core features for
access control itself: `users`, `roles`, `user-roles`, `user-grants`, `features` and `audit-log`.

## Decisions to record

| Decision | Option | Default |
|---|---|---|
| Who may remove access | `removalPolicy: 'strict'` (only what they hold), `'open'` | `strict` |
| Protection of the owner | `ownerPolicy: 'none'`, `'protected'`, `'sole'` | `protected` |
| Role for new users | A role with `isDefault: true` | None |
| Longest time that removed access can still work | `cacheTtlMs` (`0` turns the cache off) | 30 000 |
| Support access to a tenant | `supportAccess: 'consent'`, `'notify'` | `consent` |
| How long to keep the audit log | Set by your legal duties | You decide |

## Results

Methods of `rbac.admin` and `rbac.platform` return `{ ok: true, data }` or `{ ok: false, code, httpStatus, details? }`.
They do not throw for expected outcomes. The cause of an `INTERNAL_ERROR` goes to `onError`, and never to the caller.

```ts
const created = await rbac.admin.createRole('user-1', { name: 'Auditor', permissions: { invoices: ['view'] } });
if (!created.ok) return;

await rbac.admin.assignRole('user-1', {
  userId: 'user-2',
  roleId: created.data.id,
  period: { endsAt: '2030-01-01T00:00:00Z' },
});
```

Call `rbac.admin.ensureDefaultRole(userId)` at every sign-in. It gives the default role when that is still pending.
`suspendUser` and `suspendAccount` stop every new check. Also end the sessions of the user in your sign-in system.

## Guard your routes

```ts
import { accessOf, assertAllRoutesDeclared, expressGuard, expressRoutes, protect } from 'propylon/http';

// Web standard Request and Response, and Next.js route handlers
export const GET = protect(rbac, 'listInvoices', (request, access) => Response.json({ user: access.userId }), {
  getUserId: (request) => readSession(request),
});

// Express. In a multi-tenant app, mount the guard after the body parser.
app.get('/invoices', expressGuard(rbac, 'listInvoices', { getUserId: (req) => req.session.userId }), (req, res) => {
  res.json({ user: accessOf(req).userId });
});

// In one test: fails when a route has no guard
assertAllRoutesDeclared(expressRoutes(app));
```

`fastifyGuard`, `honoGuard` and `protectAction` (Next.js server actions) work in the same way.

A permission that depends on the input is checked in the handler:

```ts
await rbac.assertAllowed(access.userId, 'exportInvoices', { extra: { reports: ['view'] } });
```

- Jobs: carry `rbac.asJob({ actorId, onBehalfOf })`. It checks the person when the job runs.
- Live connections: `rbac.createConnectionGuard({ userId, operation, onDenied })` checks again at each cache period.
- Debugging: `rbac.explain(userId, operation, { requestedBy })` says why. It answers System Admins only, or anybody when
  `NODE_ENV` is `development` or `test`. Do not show its result to end users.

## User interface

```ts
import { createAccessView } from 'propylon/client';

const view = createAccessView(await fetchMyAccess());
view.can('invoices', 'edit');
```

`propylon/client` runs in a browser. It hides controls and never protects anything: the server checks every operation.

## PostgreSQL

Run the migrations with your own migration tool or with `psql`. Each file can run again without a change.

| App | Files in `propylon/migrations`, in this order |
|---|---|
| Single-tenant | `single/001_init.sql` |
| Multi-tenant | `multi/001_init.sql` |
| Multi-tenant with row security | `multi/001_init.sql`, `multi-rls/001_row_security.sql` |

```ts
import pg from 'pg';
import { createPostgresAdapter } from 'propylon/postgres';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5_000 });
const storage = createPostgresAdapter({ pool, tenancy: 'multi', statementTimeoutMs: 5_000 });
```

- Connect the app as a role that does not own the tables. Give it `SELECT`, `INSERT`, `UPDATE` and `DELETE` on the
  `propylon_` tables, but only `SELECT` and `INSERT` on `propylon_audit_log`.
- Row security has no effect for a superuser or a role with `BYPASSRLS`. It does not cover `propylon_accounts` and
  `propylon_platform_features`, which belong to the whole platform.
- Use a UTF-8 locale. With the locale `C`, PostgreSQL compares names without case only for ASCII letters.
- A change that loses against another one runs again, up to three times. After that the result is `CONFLICT`.

With several processes, removed access can work in another process until `cacheTtlMs` ends. Use
`cache: { mode: 'shared' }` to compare revisions with the store at each check.

## Many tenants

```ts
import { parseTenantId } from 'propylon';

const rbac = createRbac({ tenancy: 'multi', catalog, operations, storage });

await rbac.platform.createTenant('staff-1', {
  tenantId: 'acme',
  name: 'Acme',
  admin: { userId: 'user-1', signInName: 'ada@acme.example' },
});
await rbac.platform.grantEntitlement('staff-1', { tenantId: 'acme', feature: 'invoices', origin: 'plan-basic' });

const tenant = parseTenantId(request.headers.get('x-tenant'));
if (!tenant.ok) return;
await rbac.checkOperation(tenant.data, 'user-1', 'listInvoices');
```

- Here `seed` and `bootstrapAdmin` set up the platform team, and `createTenant` sets up a tenant.
- A product feature is open in a tenant when the platform state, the entitlement and the state of the tenant all allow it.
  In the platform state, `internal` means "only the preview tenants".
- Staff enter a tenant only through `platform.requestSupportSession`: the permissions of one tenant role, at most 8 hours,
  and approved by a Tenant Admin. For access control itself, a session gives only `view`.
- `invitations.create` returns the secret once. The store keeps only its hash.

## Your own store

Implement `StorageAdapter` or `MultiTenantStorageAdapter` and prove it with one call. All access rules are in the library.
The store keeps records, uniqueness and atomic changes.

```ts
import { test } from 'node:test';
import { runConformanceSuite } from 'propylon/testing';

await runConformanceSuite({ tenancy: 'multi', createAdapter: createEmptyStore, test });
```

Without `test`, it returns `{ ok, results }`. `createFakeClock` from the same entry point moves time in your own tests.

## What your app must still do

- Sign-in, sessions and rate limits.
- Rules for single records, such as "authors edit only their own drafts". Check them after Propylon allows the operation.
- Audit entries for denied requests and for reading, the signed chain of audit entries, and how long you keep the log.
- Deleting the data of a closed tenant, and listing users: the library has no method for either.
- Never give the key of a removed feature to a new feature. Old roles may still hold the old key. Pin
  `catalog.snapshot(operations)` in a test, so that a review shows each change of keys and actions.
- Suspending an account can leave a tenant without an active administrator. `platform.recoverTenantAdmin` restores one,
  and needs two different staff members.

## Documentation website

```powershell
npm run docs:dev
```

`npm run docs:build` writes the static site to `docs/.vitepress/dist`. The code samples are files in `docs/snippets`:
`npm test` compiles them and runs those that need no server.

## Development

```powershell
npm test
```

This builds the package, checks the types and runs every test. The PostgreSQL tests start a real temporary server.
