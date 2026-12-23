---
title: 'Use TypeORM with Propylon'
description: 'Add role-based access control to a TypeORM and PostgreSQL app. Share one database and stop TypeORM from changing the access tables.'
---

# TypeORM with PostgreSQL

Keep TypeORM for your application tables. Propylon uses the PostgreSQL driver directly for roles, permissions and the audit log. You can use one database without creating ORM models for these tables.

Start with an existing TypeORM project and [install Propylon](/guide/installation). Add the driver and TypeScript types in your app folder.

```sh [Terminal]
npm install pg
npm install -D @types/pg
```

## 1. Protect Propylon tables before migrating

Keep `synchronize` and `dropSchema` disabled. Register only your own entities. Use reviewed migrations for schema changes. See [TypeORM data source options](https://typeorm.io/docs/data-source/data-source-options/).

<!--@include: ../parts/orm-tables.md-->

## 3. Create the database clients

Call `await dataSource.initialize()` once at server startup. TypeORM and Propylon each manage a pool, so budget connections for both. Close them with `dataSource.destroy()` and `pool.end()` at shutdown.

```ts [db.ts]
// db.ts
import pg from 'pg';
import { createPostgresAdapter } from 'propylon/postgres';
import { DataSource } from 'typeorm';

const url = process.env['DATABASE_URL'];

export const dataSource = new DataSource({
  type: 'postgres',
  url,
  entities: [], // Add your application entities here.
  synchronize: false,
  dropSchema: false,
});

export const pool = new pg.Pool({
  connectionString: url,
  connectionTimeoutMillis: 5_000,
});
export const storage = createPostgresAdapter({
  pool,
  statementTimeoutMs: 5_000,
});
```

<!--@include: ../parts/orm-access.md-->

Original integration tested with TypeORM 1.1.4, with PostgreSQL 17.
