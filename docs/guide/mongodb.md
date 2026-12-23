---
title: 'MongoDB RBAC storage'
description: 'Store roles, permissions and audit logs in MongoDB. Connect your existing client, prepare the indexes and limit the app’s database rights.'
---

# Store data in MongoDB

Use an existing MongoDB replica set and a connected `MongoClient`. Propylon uses transactions to save access changes and audit entries together. A standalone MongoDB server cannot provide these transactions.

## Step 1: Connect your client

Create `storage.ts` beside `db.ts`. Import the client your application already uses. Replace `./db.js` with the module that exports it. The adapter uses the database in your connection string unless you pass `databaseName`.

<<< @/snippets/mongodb.ts#adapter{ts} [storage.ts]

## Step 2: Use the adapter

Pass `storage` to `createRbac` and `seed` in place of the memory adapter. The example uses single tenancy. For [multiple tenants](/guide/tenants), set `tenancy: 'multi'` in both `createMongoAdapter` and `createRbac`.

Reuse the client across requests. Set connection, server selection and socket timeouts on the client. The adapter’s `operationTimeoutMs` limits individual operations.

## Step 3: Initialize Propylon

Run `seed` from a deployment script. It prepares the `rbac_` collections and indexes and adds missing features. No separate migration is required. Keep the indexes in place because they enforce uniqueness.

Run `bootstrapAdmin` once to create the first administrator. Keep both setup functions out of request handlers.

Follow the [persistent setup walkthrough](/guide/setup) to create the scripts. Check `listInvoices` with the owner ID, restart the server and repeat the same check. If the second lookup fails, compare the database settings used by deployment and by the server.

## Step 4: Limit what the app can do

Use separate credentials for deployment and runtime. The deployment script needs permission to create indexes. Limit the running application to these actions.

| Collections | Actions for the app |
|---|---|
| `rbac_audit_log` | `find`, `insert` |
| All other `rbac_` collections | `find`, `insert`, `update`, `remove` |

## Good to know

- **More than one server:** a removed role can work for up to 30 seconds on your other servers. [You can change that](/guide/postgres#if-you-run-more-than-one-server).
- **`CONFLICT`:** too many people changed something at the same moment. Nothing was saved. Try again.
- **Transactions are separate.** If you change an invoice and a role together, one of them can fail while the other is saved.
- **Tested versions:** MongoDB 8.0 as a replica set, with the driver `mongodb` 6.22, 7.10 and 8.0. Sharded clusters are not tested.
