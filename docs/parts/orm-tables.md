## 2. Create the access tables

Apply `node_modules/propylon/migrations/single/001_init.sql` to your existing PostgreSQL database using your migration process. This guide assumes one organization.

For [multiple tenants](/guide/tenants), use the [multi-tenant migration](/guide/postgres#step-1-create-the-tables) instead. Set `tenancy: 'multi'` on both the adapter and the RBAC configuration.

In the same database, check which tables were created.

```sql [SQL console]
SELECT tablename FROM pg_tables
WHERE schemaname = 'public' AND starts_with(tablename, 'propylon_')
ORDER BY tablename;
```

Expect eight tables for single tenancy or twelve for multi. Review your ORM's next migration before applying it. If it changes a `propylon_` table, stop and check the configuration in step 1.
