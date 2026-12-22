# Prisma, Drizzle and TypeORM

You keep your ORM for your own tables. Propylon uses the same PostgreSQL database, but it reads and writes its own tables itself.

First [create the tables of Propylon](/guide/postgres#step-1-create-the-tables) and install `pg`. Then follow the part for your ORM.

::: danger Your ORM can delete the tables of Propylon
Prisma and Drizzle remove tables that they do not know. For them, the tables of Propylon are unknown. Set the exception on this page **before** you change your database schema again.
:::

## Prisma

Share one connection pool:

```ts
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { createPostgresAdapter } from 'propylon/postgres';
import { PrismaClient } from './generated/prisma/client';

const pool = new pg.Pool({
  connectionString: process.env['DATABASE_URL'],
  connectionTimeoutMillis: 5_000,
});

export const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
export const storage = createPostgresAdapter({ pool, statementTimeoutMs: 5_000 });
```

Then tell Prisma to leave the tables of Propylon alone. Prisma needs the full name of each one:

```ts
// prisma.config.ts
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: { url: process.env['DATABASE_URL'] ?? '' },
  experimental: { externalTables: true },
  tables: {
    external: [
      'public.propylon_accounts',
      'public.propylon_assignments',
      'public.propylon_audit_log',
      'public.propylon_features',
      'public.propylon_grants',
      'public.propylon_members',
      'public.propylon_roles',
      'public.propylon_scopes',
      // Only with several customers:
      'public.propylon_entitlements',
      'public.propylon_invitations',
      'public.propylon_platform_features',
      'public.propylon_support_sessions',
    ],
  },
});
```

Prisma calls this function experimental, so check the SQL of each migration for `DROP TABLE "propylon_`.

## Drizzle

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

Then tell Drizzle Kit to leave the tables of Propylon alone:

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

## TypeORM

Give each one its own connections to the same database:

```ts
import pg from 'pg';
import { createPostgresAdapter } from 'propylon/postgres';
import { DataSource } from 'typeorm';

const url = process.env['DATABASE_URL'];

export const dataSource = new DataSource({ type: 'postgres', url, entities: [/* yours */] });

const pool = new pg.Pool({ connectionString: url, connectionTimeoutMillis: 5_000 });
export const storage = createPostgresAdapter({ pool, statementTimeoutMs: 5_000 });
```

`synchronize: true` keeps the tables of Propylon. `dropSchema: true` deletes them, together with your own.

## Good to know

- **Several customers:** add `tenancy: 'multi'` to `createPostgresAdapter`.
- **Transactions are separate.** If you change an invoice and a role together, one of them can fail while the other is saved.
- **MongoDB, MySQL and SQLite** cannot store the data of Propylon today. You can keep your own data there and give Propylon a small PostgreSQL database, or [write a storage adapter](/guide/custom-store).
- **Tested versions:** Prisma 7.10.1, Drizzle ORM 0.45.4 with Drizzle Kit 0.31.11, and TypeORM 1.1.4, with PostgreSQL 17.
