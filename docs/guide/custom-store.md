---
title: 'Write a custom storage adapter'
description: 'Connect Propylon to a database other than PostgreSQL or MongoDB by writing a storage adapter and running the conformance tests.'
---

# Use another database

Propylon comes with storage for [PostgreSQL](/guide/postgres) and [MongoDB](/guide/mongodb). To use another database, you write a **storage adapter**: an object with a few methods that read and write records.

This page is for advanced use. If you can use PostgreSQL or MongoDB, you do not need it. You can also keep your own data in MySQL or SQLite, and give Propylon a small database of its own.

## What you have to write

All access rules stay in the library. Your adapter only keeps data. It must do three things correctly:

1. **Refuse duplicates.** Two people cannot have the same sign-in name, and two roles cannot have the same name.
2. **Save everything or nothing.** One change can write several records. If one write fails, none of them may stay.
3. **Keep customers apart.** With several customers, each query must name the customer that it is for. Call `assertScope` before the first query.

For one organization, implement the type `StorageAdapter`:

| Method | What it does |
|---|---|
| `loadDecisionSnapshot` | Reads everything that is needed to check one person |
| `runAtomicScopeChange` | Runs one change, and raises the revision number. Returns `CONFLICT` if another change was faster |
| `seedScope` | Does the same, and first creates the scope if it does not exist |
| `readAuditLog` | Reads the audit log, newest entry first |
| `getRevisions` | Reads the revision numbers. Needed only for the [shared cache](/reference/configuration#cache-modes) |

A **scope** is the area that a record belongs to: your app, your platform, or one customer. Its **revision** is a number that goes up with every change.

For several customers, implement `MultiTenantStorageAdapter`. It has four more methods: `createTenantAtomically`, `createSupportSession`, `createInvitation` and `consumeInvitation`.

Import both types from `propylon`. The adapters in `src/postgres` and `src/mongodb` are good examples to start from.

## Check that it works

You do not have to write the tests. This runs all of them against your adapter, including changes at the same moment, and failures in the middle of a change:

<<< @/snippets/testing.ts#conformance{ts} [storage.test.ts]

`createEmptyStore` is your own function. It must return an empty store each time.

Use the adapter only when every test passes. An adapter with a mistake can let people in who should stay out.
