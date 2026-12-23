---
title: 'Set up persistent roles and permissions'
description: 'Keep roles and permissions between restarts. Separate migrations, seeding, the first administrator and the server in a production app.'
---

# Initialize a persistent application

The quick start creates everything in one file because the memory store disappears when Node exits. A persistent app has three different lifecycles. Migrations prepare storage, setup records the initial access rules, and your server handles requests.

This walkthrough uses one organization. For isolated customers, follow [multi-tenant setup](/guide/tenants) because the first administrator belongs to the platform.

## 1. Keep the shared definitions separate

Create these modules in the same server directory. The examples use ES modules and `.js` import paths for compiled Node.js output. Use your project’s usual TypeScript runner or build step.

| File | What belongs in it | When it runs |
|---|---|---|
| `rules.ts` | [Catalog and operation definitions](/guide/decisions#define-a-reusable-policy) | Imported by setup and the server |
| `storage.ts` | Your [PostgreSQL](/guide/postgres) or [MongoDB](/guide/mongodb) adapter | Once per process |
| `seed.ts` | Initial features and starter roles | At deployment |
| `bootstrap.ts` | The designated owner’s account | Once, under operator control |
| `access.ts` | The shared `rbac` instance | At server startup |

Keep the server and setup scripts pointed at the same logical database. The migration or setup account may need more database privileges than the running server.

## 2. Register features and initial roles

Save this as `seed.ts`. With PostgreSQL, apply the [SQL migration](/guide/postgres#step-1-create-the-tables) first. With MongoDB, setup prepares the indexes.

```ts [seed.ts]
import { seed } from 'propylon/setup';
import { catalog, operations } from './rules.js';
import { storage } from './storage.js';

const changes = await seed({
  storage,
  catalog,
  operations,
  starterRoles: [
    { name: 'Viewer', permissions: { invoices: ['view'] } },
  ],
});

console.log(changes.createdFeatures, changes.createdRoles);
```

The initial Viewer role is deliberately unassigned. If every new user should receive it, set `isDefault: true` when creating it. A repeat run adds missing roles and features while preserving edits to existing roles. Removing a role from the seed list does not delete a stored role. Deleting a role while leaving it in the list can recreate it on a later deployment.

## 3. Establish the first owner

Run `bootstrap.ts` after seeding. Supply the stable ID and sign-in name of an existing trusted identity. This creates the access record. Your identity provider still manages the credentials.

```ts [bootstrap.ts]
import { bootstrapAdmin } from 'propylon/setup';
import { storage } from './storage.js';

const userId = process.env.OWNER_ID;
const signInName = process.env.OWNER_SIGN_IN;
if (!userId || !signInName) throw new Error('Missing owner settings');

await bootstrapAdmin({ storage, userId, signInName });
```

Keep both scripts out of request handlers. They run with setup authority. Setup failures throw `RbacSetupError` and should stop the deployment. Close any database resources owned by the script in a `finally` block. Keep the owner ID available for [recovery](/guide/production#when-no-administrator-can-sign-in).

## 4. Create the server instance

In `access.ts`, import only the policy and storage modules. Each route can now import the same instance.

```ts [access.ts]
import { createRbac } from 'propylon';
import { catalog, operations } from './rules.js';
import { storage } from './storage.js';

export const rbac = createRbac({
  tenancy: 'single',
  catalog,
  operations,
  storage,
});
```

Validate the installation with a read-only check using the owner’s real ID. With the example catalog, `listInvoices` should succeed. Restart the server without running bootstrap and check again. If the account disappears, confirm both processes use the same database and schema.

## 5. Connect real users

Create access records as part of your trusted onboarding flow or [import existing accounts](/guide/migration). A valid sign-in token identifies someone. It does not create an assignment. Test a new account before and after granting a role and confirm that both the allowed and denied cases match your policy.
