# Prisma

You keep Prisma for your own tables. Propylon uses the same PostgreSQL database, but it reads and writes its own tables itself.

First [create the tables of Propylon](/guide/postgres#step-1-create-the-tables) and install `pg`.

::: danger Prisma can delete the tables of Propylon
Prisma removes tables that it does not know. Do [step 2](#step-2-protect-the-tables-of-propylon) **before** you change your database schema again.
:::

## Step 1: Connect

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

## Step 2: Protect the tables of Propylon

Tell Prisma to leave the tables of Propylon alone. Prisma needs the full name of each one:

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

## Good to know

- **Several customers:** add `tenancy: 'multi'` to `createPostgresAdapter`.
- **Transactions are separate.** If you change an invoice and a role together, one of them can fail while the other is saved.
- **Tested versions:** Prisma 7.10.1, with PostgreSQL 17.
