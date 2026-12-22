import type { Collection, Db, Document, IndexDescription } from 'mongodb';
import type { Tenancy } from '../storage.js';
import type { Row } from './records.js';

const unique = (key: Record<string, 1>, partialFilterExpression?: Row): IndexDescription => ({
  key,
  unique: true,
  ...(partialFilterExpression === undefined ? {} : { partialFilterExpression }),
});

const BY_ID = unique({ scopeId: 1, id: 1 });
const BY_KEY = unique({ scopeId: 1, key: 1 });

/** The uniqueness rules of STO-1, and what a check needs to be fast. */
const INDEXES = {
  accounts: [unique({ nameKey: 1 })],
  members: [BY_ID],
  roles: [
    BY_ID,
    unique({ scopeId: 1, nameKey: 1 }),
    unique({ scopeId: 1, isSystem: 1 }, { isSystem: true }),
    unique({ scopeId: 1, isDefault: 1 }, { isDefault: true }),
  ],
  assignments: [
    BY_ID,
    unique({ scopeId: 1, userId: 1, roleId: 1 }, { revokedAt: null }),
    { key: { scopeId: 1, roleId: 1 } },
  ],
  grants: [BY_ID, unique({ scopeId: 1, userId: 1, featureKey: 1, action: 1 }, { revokedAt: null })],
  features: [BY_KEY],
  audit_log: [unique({ scopeId: 1, sequence: 1 })],
} as const;

const TENANT_INDEXES = {
  entitlements: [BY_ID],
  support_sessions: [BY_ID, { key: { scopeId: 1, staffId: 1 } }],
  invitations: [BY_ID, unique({ scopeId: 1, secretHash: 1 })],
} as const;

export type CollectionName =
  'scopes' | 'platform_locks' | 'platform_features' | keyof typeof INDEXES | keyof typeof TENANT_INDEXES;

export const nameOf = (name: CollectionName): string => `propylon_${name}`;

export function collection(db: Db, name: CollectionName): Collection<Document> {
  return db.collection(nameOf(name));
}

/** Creates what is missing. MongoDB leaves an index alone that exists already. */
export async function createIndexes(db: Db, tenancy: Tenancy, maxTimeMS: number): Promise<void> {
  const all = Object.entries({ ...INDEXES, ...(tenancy === 'multi' ? TENANT_INDEXES : {}) });
  await Promise.all(
    all.map(([name, indexes]) => collection(db, name as CollectionName).createIndexes([...indexes], { maxTimeMS })),
  );
}
