# TypeORM

You keep TypeORM for your own tables. Propylon uses the same PostgreSQL database, but it reads and writes its own tables itself.

First [create the tables of Propylon](/guide/postgres#step-1-create-the-tables) and install `pg`.

## Connect

Give TypeORM and Propylon their own connections to the same database:

```ts
import pg from 'pg';
import { createPostgresAdapter } from 'propylon/postgres';
import { DataSource } from 'typeorm';

const url = process.env['DATABASE_URL'];

export const dataSource = new DataSource({ type: 'postgres', url, entities: [/* yours */] });

const pool = new pg.Pool({ connectionString: url, connectionTimeoutMillis: 5_000 });
export const storage = createPostgresAdapter({ pool, statementTimeoutMs: 5_000 });
```

## Schema changes

`synchronize: true` keeps the tables of Propylon. `dropSchema: true` deletes them, together with your own.

## Good to know

- **Several customers:** add `tenancy: 'multi'` to `createPostgresAdapter`.
- **Transactions are separate.** If you change an invoice and a role together, one of them can fail while the other is saved.
- **Tested versions:** TypeORM 1.1.4, with PostgreSQL 17.
