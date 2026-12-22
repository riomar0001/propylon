# Store data in PostgreSQL

The memory storage forgets everything when your app stops. For a real app, use PostgreSQL or [MongoDB](/guide/mongodb).

## Step 1: Create the tables

Propylon comes with SQL files in `node_modules/propylon/migrations`. Run the ones that fit your app, in this order:

| Your app | Files |
|---|---|
| One organization | `single/001_init.sql` |
| [Several customers](/guide/tenants) | `multi/001_init.sql` |
| Several customers, with [row security](#optional-row-security) | `multi/001_init.sql`, then `multi-rls/001_row_security.sql` |

Use your own migration tool, or `psql`:

```sh
psql my_database -f node_modules/propylon/migrations/single/001_init.sql
```

You can run a file twice. All table names start with `propylon_`.

## Step 2: Connect

Install the PostgreSQL driver:

```sh
npm install pg
```

Then use this storage in place of `createMemoryAdapter`:

<<< @/snippets/postgres.ts#adapter{ts}

This example is for several customers. For one organization, leave out `tenancy`.

Keep both time limits. Without them, a slow database can block a request for ever.

Everything else stays the same. Do you use [Prisma](/orms/prisma), [Drizzle](/orms/drizzle) or [TypeORM](/orms/typeorm)? Then read its page before your next migration.

## Step 3: Prepare the data

`seed` and `bootstrapAdmin` belong in scripts that you start yourself, not in your app. They do not check who calls them, so no route may ever reach them.

- Run **`seed` at each deployment**. It adds what is missing, such as a new feature, and does not change your roles.
- Run **`bootstrapAdmin` once**, to create the first administrator. Later, it refuses to run when somebody else is a System Admin.

## Step 4: Limit what the app can do

Connect your app with a database user that does not own the tables. Then nobody can use the app to change the audit log.

| Tables | Rights for the app |
|---|---|
| `propylon_audit_log` | `SELECT`, `INSERT` |
| All other `propylon_` tables | `SELECT`, `INSERT`, `UPDATE`, `DELETE` |

Use the owner of the tables only for the migrations.

## If you run more than one server

Each server remembers access data for up to 30 seconds. So when you take away Ben's role on one server, another server may still let Ben in for that time.

Is that too long? Then use `shared`:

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
- It does not cover `propylon_accounts` and `propylon_platform_features`, because these tables belong to your whole platform.

## Versions and language settings

- Propylon is tested with PostgreSQL 17.
- Use a UTF-8 locale for the database. With the locale `C`, PostgreSQL treats `É` and `é` as different letters when it compares names.
