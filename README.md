# Propylon

Propylon checks permissions on your Node.js server. Your app signs the user in, passes their ID to Propylon and runs the requested operation only when allowed.

```js
const decision = await rbac.checkOperation(userId, 'deleteInvoice');
if (!decision.allowed) return new Response(decision.code, { status: decision.httpStatus });
await deleteInvoice(invoiceId);
```

## Try it without a database

From the repository root, run these commands with Node.js 24 and npm.

```sh
npm ci
npm run demo
```

The demo builds the library and runs the two files below. The viewer can list invoices. Deleting one also requires `delete`, so the viewer gets a 403 and the administrator succeeds. No invoices are actually deleted.

## Add it to your app

Propylon requires Node.js 20 or newer. For a published release, run `npm install propylon`. To use this checkout before publication, run `npm pack` in the repository after `npm ci`, then install the resulting file in your app with `npm install /path/to/propylon-0.1.0.tgz`. Use the filename printed by npm.

The example uses ES modules. In a new project run `npm init -y` and `npm pkg set type=module` first. See the [installation guide](docs/guide/installation.md) for the full sequence.

## Quick start

The catalog defines features. Operations declare the permissions they require. Roles give those permissions to users. This example sets up an empty in-memory store on each run. Keep seeding and administrator setup separate from request handling in a persistent app.

**1.** Create `access.js`:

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

**2.** Create `check.js`:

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

**3.** Run `node check.js`. You should see:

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

## Use it in your framework

Import `guard` from the module for your framework. For example, a Next.js Route Handler uses `import { guard } from 'propylon/http/next'`. A Server Action uses `propylon/http/next/action`. See [all guard imports](docs/guide/http.md#choose-your-guard).

There is a complete example for [Express](docs/frameworks/express.md), [Next.js](docs/frameworks/nextjs.md),
[Hono](docs/frameworks/hono.md), [Fastify](docs/frameworks/fastify.md), [NestJS](docs/frameworks/nestjs.md) and
[other frameworks](docs/frameworks/other.md).

## Connect a sign-in provider

Use `getUserId` from [Supabase Auth](docs/guide/supabase.md) or [Firebase Authentication](docs/guide/firebase.md) to verify bearer tokens in your server guard. Install only the SDK you use.

## Read the documentation

Run this in the Propylon folder. Open the local URL printed by VitePress.

```sh
npm run docs:dev
```

`npm run docs:build` writes the finished website to `docs/.vitepress/dist`.

## Work on Propylon

Use Node.js 24 for development. Source code lives in `src/`. The public exports start in `index.ts`. Look in `core/` for permission rules, `runtime/` for checks and caching, `admin/` for changes, and `setup/` for initialization. Each storage adapter has its own directory.

See the [release guide](RELEASING.md) for npm publishing.

| Command | What it does |
|---|---|
| `npm run typecheck` | Builds the package and checks the types, also of the tests |
| `npm run lint` | Finds likely mistakes with oxlint |
| `npm run format` | Formats the code with Prettier. `npm run format:check` only reports |

`npm test` builds the package, checks the types and runs every test. The PostgreSQL tests start a real temporary server.
The MongoDB tests do the same with Docker, and are skipped when Docker is not running.
The code examples are files in `docs/snippets`, and the tests run them too, except the ones for Next.js and NestJS.
