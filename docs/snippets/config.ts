import { createMemoryAdapter } from 'propylon/memory';
import { catalog, operations } from './start.ts';

const storage = createMemoryAdapter();
const logger = { error: (..._details: unknown[]) => {} };

// #region config
import { createRbac } from 'propylon';

export const rbac = createRbac({
  tenancy: 'single',
  catalog,
  operations,
  storage,
  removalPolicy: 'strict',
  ownerPolicy: 'protected',
  cacheTtlMs: 30_000,
  cache: { mode: 'shared', maxEntries: 10_000 },
  onError: (error, { operation, scope, userId }) => {
    logger.error('access check failed', {
      error,
      operation,
      scope,
      userId,
    });
  },
});
// #endregion config
