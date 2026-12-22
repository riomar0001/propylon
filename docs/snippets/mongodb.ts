// #region adapter
import { MongoClient } from 'mongodb';
import { createMongoAdapter } from 'propylon/mongodb';

const client = new MongoClient(process.env['MONGODB_URL'] ?? '', {
  connectTimeoutMS: 5_000,
  serverSelectionTimeoutMS: 5_000,
  socketTimeoutMS: 10_000,
});

export const storage = createMongoAdapter({ client, tenancy: 'multi', operationTimeoutMs: 5_000 });
// #endregion adapter
