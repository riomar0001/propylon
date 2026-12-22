# PostgreSQL

`propylon/postgres` keeps all records in your own database. Install the `pg` package next to Propylon. The adapter is tested with PostgreSQL 17.

## Run the migrations

The package holds plain SQL files. Run them with your migration tool or with `psql`. You can run each file again without a change.

| App | Files in `propylon/migrations`, in this order |
|---|---|
| One app | `single/001_init.sql` |
| Many tenants | `multi/001_init.sql` |
| Many tenants with row security | `multi/001_init.sql`, then `multi-rls/001_row_security.sql` |

## Create the adapter

<<< @/snippets/postgres.ts#adapter{ts}

For one app, leave `tenancy` out. Set `connectionTimeoutMillis` on the pool: the statement timeout does not cover the wait for a connection.

## Give the app few rights

Connect the app as a role that does not own the tables:

- `SELECT`, `INSERT`, `UPDATE` and `DELETE` on the tables that start with `propylon_`
- only `SELECT` and `INSERT` on `propylon_audit_log`

Use the owner role only for the migrations.

## Row security

Row security is a second barrier between tenants, inside the database. It is optional.

- It has no effect for a superuser or for a role with `BYPASSRLS`.
- It does not cover `propylon_accounts` and `propylon_platform_features`. These tables belong to the whole platform.

## Several processes

Each process keeps its own cache. When you remove access in one process, another one can still allow it until `cacheTtlMs` ends, which is 30 seconds by default.

To close that gap, set `cache: { mode: 'shared' }`. Each check then compares a revision number with the database. To turn the cache off, set `cacheTtlMs: 0`.

## Changes at the same time

When two changes meet, one wins and the other runs again on the new data. After three tries, the result is `CONFLICT`, and the person can try again.

## Locale

Use a UTF-8 locale. With the locale `C`, PostgreSQL ignores the case of names only for ASCII letters.
