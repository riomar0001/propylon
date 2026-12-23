# Propylon

**Feature-gated role-based access control (RBAC) for Node.js and TypeScript.** A user needs two things to perform an operation: the feature must be available, and a role or grant must give the permission. Administrators can change both without redeploying your app.

[GitHub](https://github.com/riomar0001/propylon) · [Quick start](#quick-start) · [Migration guide](docs/guide/migration.md) · [API reference](docs/reference/entry-points.md) · [MIT license](LICENSE)

Imagine an invoicing app. A viewer can open an invoice, an editor can change it, and only a few people can delete one. Your sign-in provider identifies the account. Propylon checks the account, feature availability and permissions before your server performs the operation. Switch the invoices feature off, and nobody can use it, including administrators. Switch it back on, and every role works as before. A feature can also [require other features](docs/guide/decisions.md#a-feature-can-require-another-feature), so closing Invoices closes Reports too.

```js
// invoices.js — inside a route with a verified session
const decision = await rbac.checkOperation(session.userId, 'deleteInvoice');
if (!decision.allowed) {
  return new Response(decision.code, { status: decision.httpStatus });
}

// The application still checks which invoices belong to this customer.
await deleteCustomerInvoice(session.customerId, invoiceId);
```

## Install

Use Node.js 20 or newer. In an existing project, install Propylon in the server package.

```sh
npm install propylon
```

If your app already has users and roles, [migrate one route at a time](docs/guide/migration.md). You can keep your sign-in flow and compare decisions before changing what users can do.

## Quick start

Try three permission checks in a new folder. This example uses JavaScript modules and an in-memory store. You can run it without a database, an HTTP server or a sign-in provider.

```sh
mkdir invoice-demo
cd invoice-demo
npm init -y
npm pkg set type=module
npm install propylon
```

### 1. Create `access.js`

The **catalog** lists features. Each **operation** names the actions it needs. A **role** groups actions you can assign together. Here the Viewer role grants just enough access to list invoices.

```js
import { createRbac, defineCatalog, defineOperations } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

// Turning invoices on makes the feature available for permission checks.
// A user still needs permission from a role or grant.
const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on' },
});

// Your server asks about an operation by name. Listing needs only view,
// while deleting needs both view and delete. A Viewer can list
// invoices without being able to delete them.
const operations = defineOperations(catalog, {
  listInvoices: {
    access: 'permission',
    require: { invoices: ['view'] },
  },
  deleteInvoice: {
    access: 'permission',
    require: { invoices: ['view', 'delete'] },
  },
});

// A new user gets Viewer when no other role is specified.
// An admin can use rbac.admin.updateRole() to edit Viewer for everyone
// who holds it, or make another role the default for future users.
const viewer = {
  name: 'Viewer',
  permissions: { invoices: ['view'] },
  isDefault: true,
};

// Each demo run starts with an empty store, so seed creates Viewer.
// In a database, seed keeps the changes an admin made to Viewer.
const storage = createMemoryAdapter();
await seed({ storage, catalog, operations, starterRoles: [viewer] });

// Someone needs permission to create the first users. This one-time
// setup gives the first administrator that authority.
await bootstrapAdmin({
  storage,
  userId: 'admin-1',
  signInName: 'admin-1@example.com',
});

export const rbac = createRbac({
  tenancy: 'single',
  catalog,
  operations,
  storage,
});

// The first argument tells Propylon whose permissions to check.
// The administrator creates a separate account for the new user.
const newUser = await rbac.admin.createUser('admin-1', {
  userId: 'user-1',
  signInName: 'user-1@example.com',
});
if (!newUser.ok) throw new Error(newUser.code);
```

### 2. Create `check.js` in the same directory

This file asks about the same operation with two different accounts. Neither check changes an invoice. The application decides what to do with the answer.

```js
import { rbac } from './access.js';

// The Viewer role grants view. That covers everything listInvoices
// requires, so this first check should return allowed: true.
const view = await rbac.checkOperation('user-1', 'listInvoices');
console.log('Viewer lists invoices:', view);

// The System Admin role allows invoice deletion.
// This call only checks access. Your server would perform the deletion.
const adminDelete = await rbac.checkOperation(
  'admin-1',
  'deleteInvoice',
);
console.log('Administrator requests deletion:', adminDelete);

// The viewer already has view, so the denial lists only the missing
// permission, delete.
const viewerDelete = await rbac.checkOperation(
  'user-1',
  'deleteInvoice',
);
console.log('Viewer requests deletion:', viewerDelete);
```

### 3. Run the checks

```sh
node check.js
```

Expected output

```txt
Viewer lists invoices: { allowed: true }
Administrator requests deletion: { allowed: true }
Viewer requests deletion: {
  allowed: false,
  code: 'MISSING_PERMISSIONS',
  missing: { invoices: [ 'delete' ] },
  httpStatus: 403
}
```

The last check returns 403 because deletion requires both `view` and `delete`. The viewer already has `view`, so only `delete` appears in `missing`. Try adding `'delete'` to the Viewer permissions in `access.js` and run the script again. All three checks should now pass.

Every run creates a fresh store. In a persistent app, changing the seed definition leaves an existing role intact. Use [`updateRole`](docs/guide/administration.md) to edit the saved role. Current members receive the change. Choosing a different default role controls future assignments.

## Connect your application

1. **Keep access data between restarts.** Connect [PostgreSQL](docs/guide/postgres.md) or [MongoDB](docs/guide/mongodb.md). Run [setup](docs/guide/setup.md) separately from the web server and use a trusted identity for the first administrator.
2. **Resolve the current user.** Use your verified session or a helper for [Better Auth](docs/guide/better-auth.md), [Supabase Auth](docs/guide/supabase.md) or [Firebase Authentication](docs/guide/firebase.md). Register the same stable ID in Propylon.
3. **Protect each entry point.** Map a route to an operation. A [guard](docs/guide/http.md) stops denied requests before the handler runs. For [background jobs](docs/guide/jobs.md), check again when the work starts.
4. **Test both outcomes.** Confirm a viewer can list invoices and cannot delete one. Check that a denied request leaves the invoice untouched. Repeat after changing or removing the role.

### Pick a framework

| Guide | Where to check access |
| --- | --- |
| [Express](docs/frameworks/express.md) | `guard` middleware from `propylon/http/express` |
| [Fastify](docs/frameworks/fastify.md) | `preHandler` with `guard` from `propylon/http/fastify` |
| [Hono](docs/frameworks/hono.md) | `guard` middleware from `propylon/http/hono` |
| [Next.js](docs/frameworks/nextjs.md) | `propylon/http/next` for Route Handlers and `propylon/http/next/action` for Server Actions |
| [NestJS](docs/frameworks/nestjs.md) | A Nest guard that calls `checkOperation` |
| [Web Request and Node.js](docs/frameworks/other.md) | `propylon/http/web` for Web handlers or a direct check in a Node server |

## Go further

- **Design your policy** with [features and roles](docs/guide/introduction.md), [operation rules](docs/guide/decisions.md) and [tenant boundaries](docs/guide/tenants.md).
- **Manage access** with [role assignments and temporary grants](docs/guide/administration.md), [audit logs](docs/guide/audit-logs.md) and [browser controls](docs/guide/client.md).
- **Use an existing ORM** with [Prisma](docs/orms/prisma.md), [Drizzle](docs/orms/drizzle.md) or [TypeORM](docs/orms/typeorm.md).
- **Diagnose a denial** using the [decision API](docs/reference/decisions.md), [result codes](docs/reference/codes.md) and [configuration defaults](docs/reference/configuration.md).
- **Run a [demo app](demo/README.md)** for Express, Fastify, Hono, Next.js or NestJS. Each one has a React dashboard for users, roles, features and audit logs. A [multi-tenant demo](demo/multi-tenant/README.md) adds customer organizations, plans and support access.
- **Work with an AI assistant** by giving it [llms.txt](docs/public/llms.txt), a single file with the rules, a complete example and links to every guide.
- **Prepare for deployment** with [access tests](docs/guide/testing.md) and the [production and recovery guide](docs/guide/production.md).

## Work on Propylon

For contributors, use Node.js 24 in the repository root. Install dependencies and run the same example shown above.

```sh
npm ci
npm run demo
npm run docs:dev
```

Open the local address printed by VitePress. From a second terminal, run `npm test` to build the library, type-check the tests and exercise the examples. The PostgreSQL tests start a temporary database. The MongoDB tests use Docker and skip when it is unavailable.

Run `npm run lint`, `npm run format:check` and `npm run docs:build` before submitting changes. See the [release guide](RELEASING.md) for the npm publishing workflow.

## License

Released under the [MIT License](LICENSE).
