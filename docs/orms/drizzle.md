# Drizzle

You keep Drizzle for your own tables. Propylon uses the same PostgreSQL database, but it reads and writes its own tables itself.

First [create the tables of Propylon](/guide/postgres#step-1-create-the-tables) and install `pg`.

::: danger Drizzle can delete the tables of Propylon
Drizzle removes tables that it does not know. Do [step 2](#step-2-protect-the-tables-of-propylon) **before** you change your database schema again.
:::

## Step 1: Connect

Share one connection pool:

```ts
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { createPostgresAdapter } from 'propylon/postgres';

const pool = new pg.Pool({
  connectionString: process.env['DATABASE_URL'],
  connectionTimeoutMillis: 5_000,
});

export const db = drizzle({ client: pool });
export const storage = createPostgresAdapter({ pool, statementTimeoutMs: 5_000 });
```

## Step 2: Protect the tables of Propylon

Tell Drizzle Kit to leave the tables of Propylon alone:

```ts
// drizzle.config.ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  dbCredentials: { url: process.env['DATABASE_URL'] ?? '' },
  tablesFilter: ['!propylon_*'], // [!code highlight]
});
```

## Good to know

- **Several customers:** add `tenancy: 'multi'` to `createPostgresAdapter`.
- **Transactions are separate.** If you change an invoice and a role together, one of them can fail while the other is saved.
- **Tested versions:** Drizzle ORM 0.45.4 with Drizzle Kit 0.31.11, with PostgreSQL 17.
