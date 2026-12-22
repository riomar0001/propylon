# Store data in PostgreSQL

The memory storage forgets everything when your app stops. For a real app, keep the data in your own PostgreSQL database.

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

It is safe to run a file twice. All tables have names that start with `propylon_`, so they do not get in the way of your own tables.

## Step 2: Connect

Install the PostgreSQL driver:

```sh
npm install pg
```

Then use this storage in place of `createMemoryAdapter`:

<<< @/snippets/postgres.ts#adapter{ts}

This example is for several customers. For one organization, leave out `tenancy`.

The two time limits make sure that a slow database gives an error instead of a request that never ends. Keep both: `statementTimeoutMs` does not cover the wait for a free connection.

Everything else stays the same. Pass `storage` to `seed`, `bootstrapAdmin` and `createRbac` as before.

## Step 3: Prepare the data

`seed` and `bootstrapAdmin` belong in scripts that you start yourself, not in your app. They do not check who calls them, so no route may ever reach them.

- Run **`seed` at each deployment**. It adds what is missing, such as a new feature, and does not change your roles.
- Run **`bootstrapAdmin` once**, to create the first administrator. Later, it refuses to run when somebody else is a System Admin.

## Step 4: Limit what the app can do

Your app should connect with a database user that does not own the tables. If somebody breaks into the app, they then cannot rewrite the audit log.

| Tables | Rights for the app |
|---|---|
| `propylon_audit_log` | `SELECT`, `INSERT` |
| All other `propylon_` tables | `SELECT`, `INSERT`, `UPDATE`, `DELETE` |

Use the owner of the tables only for the migrations.

## If you run more than one server

To be fast, each server remembers the access data for up to 30 seconds. When you take away Ben's role on one server, another one may still let Ben in until that time is over.

You have three choices:

| Setting | Effect |
|---|---|
| Keep the default | Fast. Removed access can still work for up to 30 seconds on other servers |
| `cache: { mode: 'shared' }` | Each check first asks the database whether something has changed. A change counts everywhere at once |
| `cacheTtlMs: 0` | No memory at all. Each check reads everything from the database |

If 30 seconds is too long for you, choose `shared`.

## If you see `CONFLICT`

When two changes happen at the same moment, one of them has to run again. After three tries, Propylon gives up and returns `CONFLICT`. Nothing was changed, so the person can simply try again.

## Optional: row security

Propylon already keeps your customers apart in every query. With the row security file, the database itself checks this a second time.

- It has no effect if the app connects as a superuser or as a user with `BYPASSRLS`.
- It does not cover `propylon_accounts` and `propylon_platform_features`, because these tables belong to your whole platform.

## Versions and language settings

- Propylon is tested with PostgreSQL 17.
- Use a UTF-8 locale for the database. With the locale `C`, PostgreSQL treats `É` and `é` as different letters when it compares names.
