// #region adapter
import { pool } from './db.js';
import { createPostgresAdapter } from 'propylon/postgres';

export const storage = createPostgresAdapter({
  pool,
  statementTimeoutMs: 5_000,
});
// #endregion adapter
