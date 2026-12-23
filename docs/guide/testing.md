---
title: 'Test access rules'
description: 'Test allowed, denied and time-limited access with the Node.js test runner and an in-memory Propylon store.'
---

# Test your access rules

You can test who may do what without a database and without waiting. The memory storage is made for this, and `propylon/testing` adds a clock that you control.

Save the [reusable policy](/guide/decisions#define-a-reusable-policy) as `rules.ts`. In a Node.js 24 ES module project, start `access.test.ts` with these imports. Append the tests below and run `node --test access.test.ts`. Each test creates its own store so the order of execution cannot affect the result.

```ts [access.test.ts]
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRbac } from 'propylon';
import { createMemoryAdapter } from 'propylon/memory';
import { bootstrapAdmin, seed } from 'propylon/setup';
import { catalog, operations } from './rules.ts';
```

## Test that access ends

A user gets access for one hour. You do not want to wait an hour to see it end, so move the clock:

<<< @/snippets/testing.ts#clock{ts} [access.test.ts]

Give the same `clock` to `seed`, `bootstrapAdmin` and `createRbac`.

## Test what happens when the database fails

The memory storage can fail on purpose. Use this to see how your app behaves:

<<< @/snippets/testing.ts#fault{ts} [access.test.ts]

There are four kinds of failure. Each one happens once and then stops.

| Method of `storage.faults` | What goes wrong |
|---|---|
| `failNextRead()` | The next read fails |
| `failNextWrite()` | The next write fails |
| `conflictNext()` | The next change loses against another one |
| `crashAfterWrites(n)` | The next change stops after `n` writes |

## Test that every route has a guard

`assertAllRoutesDeclared` fails when you forget a guard. See [Find a route that you forgot](/guide/http#find-a-route-that-you-forgot).

## Notice changes to your features

A small change in the catalog can change who gets in. This test fails when somebody changes a feature, so the change shows up in the code review:

<<< @/snippets/testing.ts#snapshot{ts} [access.test.ts]

::: warning Never use the key of a removed feature again
Say you delete the feature `reports`, and a year later you add a new one with the same key. Old roles may still contain `reports`, and the people with those roles would get into the new feature.
:::
