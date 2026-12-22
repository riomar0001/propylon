# Your own store

You can keep the records in another database. Implement `StorageAdapter` for one app, or `MultiTenantStorageAdapter` for many tenants. Both types come from `propylon`.

## What a store does

All access rules are in the library. A store only keeps records, and it must do three things well:

- **Uniqueness.** Two people cannot have the same sign-in name, and two roles cannot have the same name.
- **Atomic changes.** `runAtomicScopeChange` runs the work against one consistent state. It saves all writes together with a higher revision, or nothing.
- **Isolation.** Every query of a tenant names that tenant. Call `assertScope` before the first query.

| Method | Purpose |
|---|---|
| `loadDecisionSnapshot` | Reads everything that a decision about one person needs |
| `runAtomicScopeChange` | Runs one change, or returns `CONFLICT` |
| `seedScope` | The same, and creates the scope when it does not exist |
| `readAuditLog` | Reads audit entries, newest first |
| `getRevisions` | Optional. The shared cache mode needs it |

A multi-tenant store adds `createTenantAtomically`, `createSupportSession`, `createInvitation` and `consumeInvitation`.

## Prove it

One call runs every check against your store: the decision vectors, races, rollbacks and the isolation of tenants.

<<< @/snippets/testing.ts#conformance{ts}

`createEmptyStore` is your function. It must return an empty store each time. Without `test`, the call returns `{ ok, results }`.
