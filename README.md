# Propylon

Propylon is a TypeScript library that decides who may do what on your server.

Before your app does something for a person, it asks one question:

```ts
const decision = await rbac.checkOperation('ben', 'editInvoice');
```

The answer is yes only if Ben's account is active, the invoices feature is switched on, and one of Ben's roles allows
editing. You can change roles and switch features on and off while the app runs. The code above stays the same.

**It also protects you from common mistakes.** Nobody can give away more access than they have, change their own access,
or remove the last administrator. If the database is down, the answer is no.

**It does not sign people in.** Your own sign-in finds out who somebody is, and Propylon takes over from there.

## Try it

You need Node.js 20 or later. In TypeScript, you need version 5.4 or later, with `strict` and
`exactOptionalPropertyTypes`. Propylon is not on npm yet: run `npm pack` in this folder, and install the file that it
creates in your project.

This program creates an administrator (Ada), a role (Clerk) and a user (Ben). Then it asks what Ben may do.

```ts
import { createRbac, defineCatalog, defineOperations } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

const catalog = defineCatalog({
  invoices: { name: 'Invoices', defaultStatus: 'on' },
});

const operations = defineOperations(catalog, {
  listInvoices: { access: 'permission', require: { invoices: ['view'] } },
  editInvoice: { access: 'permission', require: { invoices: ['view', 'edit'] } },
  deleteInvoice: { access: 'permission', require: { invoices: ['view', 'delete'] } },
});

const storage = createMemoryAdapter();

await seed({ storage, catalog, operations });
await bootstrapAdmin({ storage, userId: 'ada', signInName: 'ada@example.com' });

const rbac = createRbac({ tenancy: 'single', catalog, operations, storage });

const clerk = await rbac.admin.createRole('ada', {
  name: 'Clerk',
  permissions: { invoices: ['view', 'edit'] },
});
if (!clerk.ok) throw new Error(clerk.code);

const ben = await rbac.admin.createUser('ada', {
  userId: 'ben',
  signInName: 'ben@example.com',
  roleId: clerk.data.id,
});
if (!ben.ok) throw new Error(ben.code);

console.log('Can Ben edit an invoice?');
console.log(await rbac.checkOperation('ben', 'editInvoice'));

console.log('Can Ben delete an invoice?');
console.log(await rbac.checkOperation('ben', 'deleteInvoice'));
```

It prints:

```txt
Can Ben edit an invoice?
{ allowed: true }
Can Ben delete an invoice?
{
  allowed: false,
  code: 'MISSING_PERMISSIONS',
  missing: { invoices: [ 'delete' ] },
  httpStatus: 403
}
```

[Your first check](docs/guide/getting-started.md) explains each step.

## Documentation

| You want to | Read |
|---|---|
| Understand the idea and the words | [What is Propylon?](docs/guide/introduction.md) |
| Know how an answer is made | [How Propylon decides](docs/guide/decisions.md) |
| Protect Express, Fastify, Hono or Next.js | [Protect your routes](docs/guide/http.md) |
| Add users, create roles, take access away | [Manage users and roles](docs/guide/administration.md) |
| Hide a button that a person cannot use | [Show and hide buttons](docs/guide/client.md) |
| Check access in work that takes longer | [Background jobs and WebSockets](docs/guide/jobs.md) |
| Give each customer their own users and roles | [Several customers in one app](docs/guide/tenants.md) |
| Keep the data in a database | [Store data in PostgreSQL](docs/guide/postgres.md) |
| Write tests | [Test your access rules](docs/guide/testing.md) |
| Prepare for real users | [Before you go live](docs/guide/production.md) |
| Look something up | [Settings](docs/reference/configuration.md), [methods](docs/reference/administration.md), [result codes](docs/reference/codes.md), [imports](docs/reference/entry-points.md) |

It is best to read these pages as a website. It has search, and it shows the code examples, which are in separate files:

```sh
npm run docs:dev
```

`npm run docs:build` writes the finished website to `docs/.vitepress/dist`.

## Work on Propylon

```sh
npm test
```

This builds the package, checks the types and runs every test. The PostgreSQL tests start a real temporary server. The
code examples of the documentation are files in `docs/snippets`, and the tests check them too.
