# Testing

`propylon/testing` and the memory store let you test access without a database and without waiting.

## Pin the catalog

A changed key or action can change who gets in. Pin the catalog in one test, so that a review shows each change.

<<< @/snippets/testing.ts#snapshot{ts}

::: warning Never use an old key again
Old roles can still hold the key of a removed feature. If you give that key to a new feature, those roles open it.
:::

## Move the time

<<< @/snippets/testing.ts#clock{ts}

## Break the store

The memory store can fail on purpose. Use it to prove that your app stays closed.

<<< @/snippets/testing.ts#fault{ts}

Next to `failNextRead`, there are `failNextWrite`, `conflictNext` and `crashAfterWrites`. Each one acts one time.

## Find open routes

`assertAllRoutesDeclared` fails when a route has no guard. See [Guard routes](/guide/http#find-routes-without-a-guard).
