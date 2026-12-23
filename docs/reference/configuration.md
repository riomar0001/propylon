---
title: 'Configuration reference'
description: 'Every createRbac setting with its default, plus cache modes, owner policies and the options for features, actions and operations.'
---

# Settings

You pass these settings to `createRbac`. It checks them at once and throws an error if one is wrong or unknown, so a typing mistake shows up when your app starts.

Only the first four are required. This example sets a few more:

<<< @/snippets/config.ts#config{ts} [access.ts]

## Required

| Setting | What it is |
|---|---|
| `tenancy` | `'single'` for one organization, `'multi'` for [several customers](/guide/tenants) |
| `catalog` | Your features, from `defineCatalog` |
| `operations` | What your server can do, from `defineOperations` |
| `storage` | Where the data is kept: `createMemoryAdapter`, `createPostgresAdapter`, `createMongoAdapter` or [your own](/guide/custom-store) |

## Optional

| Setting | What it changes | Default |
|---|---|---|
| `removalPolicy` | `'strict'`: people can take away only permissions that they have. `'open'`: it is enough that they may manage access | `'strict'` |
| `ownerPolicy` | How strongly the owner is protected. See [below](#owner-policies) | `'protected'` |
| `supportAccess` | `'consent'`: the customer must approve support access. `'notify'`: you only tell them. Only with `'multi'` | `'consent'` |
| `cacheTtlMs` | How long a server remembers access data, in milliseconds. `0` means not at all. At most 86,400,000 (one day) | `30_000` |
| `cache.mode` | `'local'` or `'shared'`. See [below](#cache-modes) | `'local'` |
| `cache.maxEntries` | How many entries each server remembers, up to 10,000,000 | `10_000` |
| `cache.store` | An external cache such as Redis. Only with `'shared'` | None |
| `onError` | A function that receives internal errors, for your log | `console.error` |
| `clock` | Another clock, for [tests](/guide/testing#test-that-access-ends) | The system clock |

## Owner policies

The owner is the first administrator, until they hand over the ownership.

| Value | Meaning |
|---|---|
| `'none'` | The owner is a System Admin like any other |
| `'protected'` | Nobody can suspend the owner or take the System Admin role from them |
| `'sole'` | The same, and the owner is also the only person who can be a System Admin |

## Cache modes

Use a separate cache namespace for each application, environment and database. Two databases can have identical account IDs and revision numbers. Only trusted servers should be able to write cache entries. Propylon checks the request key and revisions on a cache hit and reloads mismatched entries from storage.

The `propylon:v2:` key prefix separates these entries from older cache formats. During an upgrade, expect a temporary increase in database reads as the new cache fills.

| Value | How it works | Choose it if |
|---|---|---|
| `'local'` | Each server uses its own memory. After a change, another server can use old data until `cacheTtlMs` is over | You run one server, or a short delay is fine |
| `'shared'` | Each check asks the database whether something has changed. Old data is never used | You run several servers and removed access must stop at once |

An external cache needs three methods: `get`, `set` and `delete`. It must delete an entry after the time that `set` receives.

## Features

`defineCatalog` takes your features. The key, such as `invoices`, can contain lowercase letters, digits and hyphens, and starts with a letter.

| Field | What it is | Default |
|---|---|---|
| `name` | The name that people see | Required |
| `description` | A longer explanation | Empty |
| `defaultStatus` | The [state](/guide/decisions#a-feature-has-three-states) when `seed` creates the feature. Later, you change it with `rbac.admin` | `'off'` |
| `defaultTenantStatus` | With several customers: the state for a customer who has not chosen one | `'off'` |
| `requires` | The keys of features that must be open first. See [required features](/guide/decisions#a-feature-can-require-another-feature) | `[]` |

The actions are `view`, `create`, `edit` and `delete`. If you need others, such as `approve`, pass the full list as the second argument:

```ts [rules.ts]
defineCatalog(features, {
  actions: ['view', 'create', 'edit', 'delete', 'approve'],
});
```

The list must contain `create`, `edit` and `delete`, because managing access uses them. `view` is the **base action**, which every other action needs. You can choose another one with `baseAction`.
