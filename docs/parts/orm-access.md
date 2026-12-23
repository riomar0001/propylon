## 4. Connect the adapter to your access rules

Move the catalog and operations from the [quick start](/guide/getting-started) into `rules.ts` and export both constants. Keep database initialization in `db.ts`. Set `DATABASE_URL` before starting the server.

```ts [access.ts]
// access.ts
import { createRbac } from 'propylon';
import { storage } from './db.js';
import { catalog, operations } from './rules.js';

// Reuse this instance across requests.
export const rbac = createRbac({
  tenancy: 'single',
  catalog,
  operations,
  storage,
});
```

Run this in a separate setup script with the same storage and rules imports.

```ts [setup.ts]
import { seed, bootstrapAdmin } from 'propylon/setup';
import { storage } from './db.js';
import { catalog, operations } from './rules.js';

// Run on deployment to add missing features.
await seed({ storage, catalog, operations });

// Run once. Use the ID and sign-in name from your identity provider.
await bootstrapAdmin({
  storage,
  userId: 'admin-1',
  signInName: 'admin-1@example.com',
});
```

Restart your app and check `await rbac.checkOperation('admin-1', 'listInvoices')` using the ID you bootstrapped. Expect `{ allowed: true }` with the quick-start catalog. If the tables are missing, compare the database and schema used by the migration and the app.

## 5. Check access before an ORM query

```ts [invoices.ts]
// Inside a route that has already authenticated the session
const decision = await rbac.checkOperation(
  session.userId,
  'listInvoices',
);
if (!decision.allowed)
  return new Response(decision.code, { status: decision.httpStatus });
// Now query only the invoices this person may see.
```

Propylon commits access changes in its own transactions. Rolling back an invoice update does not undo a role assignment. Keep those operations separate or plan how to recover if only one succeeds.

Before deployment, [limit database privileges](/guide/postgres#step-4-limit-what-the-app-can-do) and decide [how quickly revocations must reach other servers](/guide/postgres#if-you-run-more-than-one-server).
