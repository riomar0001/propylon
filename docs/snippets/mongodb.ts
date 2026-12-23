// #region adapter
import { client } from './db.js';
import { createMongoAdapter } from 'propylon/mongodb';

export const storage = createMongoAdapter({
  client,
  operationTimeoutMs: 5_000,
});
// #endregion adapter
