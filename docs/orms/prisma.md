# Prisma with PostgreSQL

Keep Prisma for your application tables. Propylon uses the PostgreSQL driver directly for roles, permissions and the audit log. You can use one database without creating ORM models for these tables.

Start with an existing Prisma project and [install Propylon](/guide/installation). Add the driver and TypeScript types in your app folder.

```sh [Terminal]
npm install pg @prisma/adapter-pg
npm install -D @types/pg
```

## 1. Protect Propylon tables before migrating

Merge these settings into `prisma.config.ts`. The example uses Prisma 7 and the `public` schema. Use the first eight names for a single organization. Add the final four only for multi-tenancy. See [Prisma external tables](https://www.prisma.io/docs/orm/prisma-schema/data-model/externally-managed-tables).

```ts [prisma.config.ts]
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
      // Remove the next four lines for single tenancy.
      'public.propylon_entitlements',
      'public.propylon_invitations',
      'public.propylon_platform_features',
      'public.propylon_support_sessions',
    ],
  },
});
```

<!--@include: ../parts/orm-tables.md-->

## 3. Create the database clients

Adjust the generated client import to match your Prisma generator output. Use matching Prisma client and adapter versions. Run `npx prisma generate` if the client is missing.

```ts [db.ts]
// db.ts
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { createPostgresAdapter } from 'propylon/postgres';
import { PrismaClient } from './generated/prisma/client';

export const pool = new pg.Pool({
  connectionString: process.env['DATABASE_URL'],
  connectionTimeoutMillis: 5_000,
});

export const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
export const storage = createPostgresAdapter({
  pool,
  statementTimeoutMs: 5_000,
});
```

<!--@include: ../parts/orm-access.md-->

Original integration tested with Prisma 7.10.1, with PostgreSQL 17.
