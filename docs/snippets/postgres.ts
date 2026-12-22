// #region adapter
import pg from 'pg';
import { createPostgresAdapter } from 'propylon/postgres';

const pool = new pg.Pool({
  connectionString: process.env['DATABASE_URL'],
  connectionTimeoutMillis: 5_000,
});

export const storage = createPostgresAdapter({ pool, tenancy: 'multi', statementTimeoutMs: 5_000 });
// #endregion adapter
