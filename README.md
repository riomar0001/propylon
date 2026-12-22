# Propylon

Propylon is a TypeScript library that decides who may do what on your server.

```ts
await rbac.checkOperation('ben', 'deleteInvoice');
// { allowed: false, code: 'MISSING_PERMISSIONS', ... }
```

## Install

You need Node.js 20 or later. Propylon is not on npm yet, so you build the package yourself.

**1.** Create a project next to this folder:

```sh
mkdir my-app
cd my-app
npm init -y
npm pkg set type=module
```

**2.** Run this **in the Propylon folder**:

```sh
npm install
npm pack --pack-destination ../my-app
```

**3.** Run this **in `my-app`**:

```sh
npm install ./propylon-0.1.0.tgz
```

## Quick start

**1.** Create `access.js`:

```js
import { createRbac, defineCatalog, defineOperations } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

// 1. The parts of your app
const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on' },
});

// 2. What your server can do, and what a person needs for it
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

// 3. The first role, for an empty database. New users get it.
//    Later, an administrator can change it while the app runs
const viewer = {
  name: 'Viewer',
  permissions: { invoices: ['view'] },
  isDefault: true,
};

// 4. Two people: Ada is the administrator, Ben is a Viewer
const storage = createMemoryAdapter();
await seed({ storage, catalog, operations, starterRoles: [viewer] });
await bootstrapAdmin({
  storage,
  userId: 'ada',
  signInName: 'ada@example.com',
});

export const rbac = createRbac({
  tenancy: 'single',
  catalog,
  operations,
  storage,
});

await rbac.admin.createUser('ada', {
  userId: 'ben',
  signInName: 'ben@example.com',
});
```

**2.** Create `check.js`:

```js
import { rbac } from './access.js';

const view = await rbac.checkOperation('ben', 'listInvoices');
console.log('Ben views invoices:', view);

const adaDelete = await rbac.checkOperation('ada', 'deleteInvoice');
console.log('Ada deletes an invoice:', adaDelete);

const benDelete = await rbac.checkOperation('ben', 'deleteInvoice');
console.log('Ben deletes an invoice:', benDelete);
```

**3.** Run `node check.js`. You should see:

```txt
Ben views invoices: { allowed: true }
Ada deletes an invoice: { allowed: true }
Ben deletes an invoice: {
  allowed: false,
  code: 'MISSING_PERMISSIONS',
  missing: { invoices: [ 'delete' ] },
  httpStatus: 403
}
```

## Use it in your framework

There is a complete example for [Express](docs/frameworks/express.md), [Next.js](docs/frameworks/nextjs.md),
[Hono](docs/frameworks/hono.md), [Fastify](docs/frameworks/fastify.md), [NestJS](docs/frameworks/nestjs.md) and
[other frameworks](docs/frameworks/other.md).

## Read the documentation

Run this in the Propylon folder. It opens a website with search, and shows the code examples:

```sh
npm install
npm run docs:dev
```

`npm run docs:build` writes the finished website to `docs/.vitepress/dist`.

## Work on Propylon

| Command | What it does |
|---|---|
| `npm run typecheck` | Builds the package and checks the types, also of the tests |
| `npm run lint` | Finds likely mistakes with oxlint |
| `npm run format` | Formats the code with Prettier. `npm run format:check` only reports |

`npm test` builds the package, checks the types and runs every test. The PostgreSQL tests start a real temporary server.
The MongoDB tests do the same with Docker, and are skipped when Docker is not running.
The code examples are files in `docs/snippets`, and the tests run them too, except the ones for Next.js and NestJS.
