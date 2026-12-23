import { createRbac } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';

import { catalog, operations } from './rules.ts';

const storage = createMemoryAdapter();
await seed({ storage, catalog, operations });
await bootstrapAdmin({
  storage,
  userId: 'admin-1',
  signInName: 'admin-1@example.com',
});

export const rbac = createRbac({
  tenancy: 'single',
  catalog,
  operations,
  storage,
});
