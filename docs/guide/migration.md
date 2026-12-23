---
title: 'Add RBAC to an existing Node.js app'
description: 'Move an existing Node.js app to Propylon one route at a time. Map current roles, import users, compare decisions and keep a way back.'
---

# Add Propylon to an existing app

Keep your sign-in system, user IDs and application tables. Start with one feature, compare decisions against your current rules, and switch over one route at a time.

This guide migrates invoice access in a single organization. It assumes an existing Node.js app and a **new Propylon store**. If customers have separate memberships, [set up tenants](/guide/tenants) first. Import each membership in its own tenant. In multi-tenant mode, `seed` creates platform roles.

## 1. Write down the current rules

Suppose the delete route contains this check after sign-in.

```ts [invoices.ts]
if (session.role !== 'billing') {
  return new Response('Forbidden', { status: 403 });
}
```

Before replacing it, list what each role can actually do. Include denied requests in your test cases.

| Current role | Propylon role | List invoices | Delete invoices |
|---|---|---|---|
| `reader` | Viewer | Allow | Deny |
| `billing` | Billing manager | Allow | Allow |
| Unknown or missing | Review before import | Deny | Deny |

Keep account suspension, organization membership and invoice ownership checks in place. An operation check alone cannot tell whether an invoice belongs to the current customer.

::: tip Try the complete example locally
In a Node.js 24 ES module project, save the [complete example](https://github.com/riomar0001/propylon/blob/main/docs/snippets/migration.ts) as `migration.ts`. Run these commands in the same directory.

```sh [Terminal]
npm install propylon
node migration.ts
```

The example uses memory and prints `Migration checks passed.` It does not connect to your database.
:::

## 2. Define the operations

[Install Propylon in your existing project](/guide/installation#_2-install-one-copy). Choose [PostgreSQL](/guide/postgres) or [MongoDB](/guide/mongodb) and follow the adapter guide through the connection step. Use a staging database for the first import.

Create a server module such as `access.ts`. Import `storage` from your adapter module and define the actions each route requires.

```ts [access.ts]
import { storage } from './storage.js';
```

<<< @/snippets/migration.ts#policy{ts} [access.ts]

<<< @/snippets/migration.ts#instance{ts} [access.ts]

Share the configuration with the migration script by adding this line to the end of `access.ts`.

```ts [access.ts]
export { catalog, operations, storage, rbac };
```

## 3. Prepare roles and the first administrator

Create a separate migration script. Run the following setup and import steps from that script, outside your request handlers.

```ts [migration.ts]
import { catalog, operations, storage, rbac } from './access.js';
```

<<< @/snippets/migration.ts#setup{ts} [migration.ts]

Replace both administrator fields with values from an existing trusted account. This account becomes the owner. A billing manager only needs the invoice permissions shown above. Do not automatically promote every legacy administrator to System Admin.

`seed` preserves existing roles with matching names. If you have already run it, review the saved permissions before assigning those roles.

## 4. Import existing accounts

Replace this sample array with a batch from your user table. Select active, verified accounts and exclude the administrator you just bootstrapped. Leave disabled accounts out and keep sign-in blocked for them.

<<< @/snippets/migration.ts#accounts{ts} [migration.ts]

Use the same stable string ID in the import and in your sign-in integration. The email is the sign-in name. Passwords, password hashes and sessions stay with your current provider.

<<< @/snippets/migration.ts#import{ts} [migration.ts]

The script looks up the stored role ID and always passes it explicitly. An unmapped role stops the batch before any writes. For users with multiple roles, add the remaining assignments with [`assignRole`](/guide/administration#add-a-user) and preserve any expiry dates.

::: warning Resuming a partial import
Each `createUser` commits separately. Record completed IDs in your migration job. After a failure, check the affected account and its [audit entries](/guide/audit-logs) before retrying unfinished rows. An `ALREADY_EXISTS` result does not prove that the account has the intended role.
:::

## 5. Compare decisions before enforcing them

Run both checks against the same accounts. Keep the existing rule in charge of live requests while you compare. This example only evaluates access and never calls the delete handler.

<<< @/snippets/migration.ts#compare{ts} [migration.ts]

Use your actual legacy check in place of `oldAllowed`. Investigate every mismatch, especially an old denial that becomes an allowance. Check user IDs, role assignments, feature status and expiry dates. Also test signed-out, suspended and unknown accounts.

## 6. Switch one route at a time

Start with a read-only route. Once the results agree, switch the delete route. Replace the old role comparison with the following check after sign-in and before any write.

```ts [invoices.ts]
const decision = await rbac.checkOperation(
  String(session.userId),
  'deleteInvoice',
);
if (!decision.allowed) {
  return new Response(decision.code, { status: decision.httpStatus });
}

// Continue with the existing ownership check and delete handler.
```

You can also use a [framework guard](/guide/http#choose-your-guard). Resolve the ID from the verified session. Return `null` when signed out. Never fall back to the old rule because Propylon denied a request or returned an error.

## 7. Keep changes in sync and plan rollback

- **Before switching** — Pause role changes briefly or replay changes made during the import. Recheck new users, suspensions and revocations.
- **During rollout** — Use a server-side switch for each migrated route. Monitor unexpected denials, newly allowed operations and internal errors. Keep one source of truth for access changes.
- **If you roll back** — Reconcile recent changes with the old system first, especially revocations. Switch the affected routes back together and retain the Propylon audit history.
- **After rollout** — Connect account creation, role updates and suspension to the [administration API](/guide/administration). Retire the old checks only after reviewing the [production checklist](/guide/production).
