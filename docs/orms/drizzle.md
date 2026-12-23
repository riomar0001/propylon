---
title: 'Use Drizzle with Propylon'
description: 'Add role-based access control to a Drizzle and PostgreSQL app. Share one database and stop Drizzle Kit from changing the access tables.'
---

# Drizzle with PostgreSQL

Keep Drizzle for your application tables. Propylon uses the PostgreSQL driver directly for roles, permissions and the audit log. You can use one database without creating ORM models for these tables.

Start with an existing Drizzle project and [install Propylon](/guide/installation). Add the driver and TypeScript types in your app folder.

```sh [Terminal]
npm install pg
npm install -D @types/pg
```

## 1. Protect Propylon tables before migrating

Merge the filter into your existing [Drizzle Kit configuration](https://orm.drizzle.team/docs/drizzle-config-file#tablesfilter). Keep your own schema path. The filter excludes the tables managed by Propylon from Drizzle Kit schema comparisons.

```ts [drizzle.config.ts]
// drizzle.config.ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  dbCredentials: { url: process.env['DATABASE_URL'] ?? '' },
  tablesFilter: ['!rbac_*'], // [!code highlight]
});
```

<!--@include: ../parts/orm-tables.md-->

## 3. Create the database clients

This example uses the node-postgres driver. Import `db` for your application queries. Both clients share one pool, so close it once at shutdown.

```ts [db.ts]
// db.ts
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { createPostgresAdapter } from 'propylon/postgres';

export const pool = new pg.Pool({
  connectionString: process.env['DATABASE_URL'],
  connectionTimeoutMillis: 5_000,
});

export const db = drizzle({ client: pool });
export const storage = createPostgresAdapter({
  pool,
  statementTimeoutMs: 5_000,
});
```

<!--@include: ../parts/orm-access.md-->

Original integration tested with Drizzle ORM 0.45.4 with Drizzle Kit 0.31.11, with PostgreSQL 17.
