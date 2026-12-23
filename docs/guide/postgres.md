---
title: 'PostgreSQL RBAC storage'
description: 'Store roles, permissions and audit logs in PostgreSQL. Apply the migration, reuse your pg pool and limit the rights of the app’s database user.'
---

# Store data in PostgreSQL

Use an existing PostgreSQL database and a configured `pg` connection pool. Propylon uses your connection to store roles, permissions and audit entries.

## Step 1: Create the tables

Propylon comes with SQL files in `node_modules/propylon/migrations`. Run the ones that fit your app, in this order:

| Your app | Files |
|---|---|
| One organization | `single/001_init.sql` |
| [Several customers](/guide/tenants) | `multi/001_init.sql` |
| Several customers, with [row security](#optional-row-security) | `multi/001_init.sql`, then `multi-rls/001_row_security.sql` |

Apply the selected files through your existing migration process. All Propylon table names start with `rbac_`. Make sure the migration and application connections use the same schema.

## Step 2: Connect your pool

Create `storage.ts` beside `db.ts`. Import the pool your application already uses. Replace `./db.js` with the module that exports it.

<<< @/snippets/postgres.ts#adapter{ts} [storage.ts]

Pass `storage` to `createRbac` and `seed` in place of the memory adapter. For the multi-tenant migration, set `tenancy: 'multi'` in both `createPostgresAdapter` and `createRbac`.

Reuse the pool across requests. Set `connectionTimeoutMillis` on the pool to limit the wait for a connection. The adapter’s `statementTimeoutMs` limits each SQL statement.

Before your next migration, follow the guide for [Prisma](/orms/prisma), [Drizzle](/orms/drizzle) or [TypeORM](/orms/typeorm) if you use one of these tools.

## Step 3: Prepare the data

`seed` and `bootstrapAdmin` belong in scripts that you start yourself, not in your app. They do not check who calls them, so no route may ever reach them.

- Run **`seed` at each deployment**. It adds what is missing, such as a new feature, and does not change your roles.
- Run **`bootstrapAdmin` once**, to create the first administrator. Later, it refuses to run when somebody else is a System Admin.

Follow the [persistent setup walkthrough](/guide/setup) to create the scripts. Check `listInvoices` with the owner ID, restart the server and repeat the same check. If the second lookup fails, compare the database settings used by deployment and by the server.

## Step 4: Limit what the app can do

Use a runtime database role that does not own the tables. Grant only the following privileges so the application can append audit entries without editing or deleting previous entries.

| Tables | Rights for the app |
|---|---|
| `rbac_audit_log` | `SELECT`, `INSERT` |
| All other `rbac_` tables | `SELECT`, `INSERT`, `UPDATE`, `DELETE` |

Use the owner of the tables only for the migrations.

## If you run more than one server

Each server remembers access data for up to 30 seconds. So when you take away a user’s role on one server, another server may still allow that user in for that time.

Use shared caching when revocations must take effect across servers immediately.

| Setting | Effect |
|---|---|
| The default | Fast, but with this delay |
| `cache: { mode: 'shared' }` | No delay. Each check asks the database whether something has changed |
| `cacheTtlMs: 0` | No delay, but slower. Each check reads everything |

## If you see `CONFLICT`

Too many people changed something at the same moment. Nothing was saved. Try again.

## Optional: row security

Propylon already keeps your customers apart. With row security, the database checks it a second time.

- It has no effect if the app connects as a superuser or as a user with `BYPASSRLS`.
- It does not cover `rbac_accounts` and `rbac_platform_features`, because these tables belong to your whole platform.

## Versions and language settings

- Propylon is tested with PostgreSQL 17.
- Use a UTF-8 locale for the database. With the locale `C`, PostgreSQL treats `É` and `é` as different letters when it compares names.
