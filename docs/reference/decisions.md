---
title: 'Decision API reference'
description: 'Reference for checkOperation, assertAllowed and explain: arguments, results, thrown errors and typed operation names.'
---

# Decision API

Use these methods on the instance returned by `createRbac`. Operation names come from the definitions passed to `defineOperations`. In TypeScript, keeping the inferred registry type lets the compiler catch misspelled names.

## Choose a method

| Method | Successful result | On denial |
|---|---|---|
| `checkOperation(userId, name, options?)` | `{ allowed: true }` | Returns `allowed: false` with `code`, `httpStatus` and optional `missing` |
| `assertAllowed(userId, name, options?)` | Resolves with no value | Throws `RbacDeniedError` with a public payload |
| `explain(userId, name, options?)` | `{ ok: true, data }` containing the decision and its sources | A successful explanation can describe a denied operation. A rejected diagnostic request returns `ok: false`. |

For multi-tenancy, pass the parsed tenant ID first. Use `parseTenantId` to validate an external string and check the result before accessing `data`. Parsing checks the form of the ID. The authorization check determines membership.

## Inputs

- `userId` comes from verified sign-in. For an anonymous request, pass `null` to a normal operation check. Public operations accept anonymous users.
- `name` identifies the server operation. Keep it fixed in the route or select it from trusted server logic.
- `options.extra` adds permissions declared in `conditionalRequire`. It cannot remove a base requirement. Undeclared extras cause an internal error and a denial.
- `options.requestedBy` applies to `explain`. Use the identity of the administrator running the diagnostic. Development and test modes relax this check, so keep explanations off public endpoints.

## Return a safe error

Use `toErrorBody` when one error handler receives both Propylon denials and unrelated exceptions. Let the application’s normal error handler deal with unknown failures.

```ts [invoices.ts]
import { toErrorBody } from 'propylon/http';

try {
  await rbac.assertAllowed(userId, 'editInvoice');
} catch (error) {
  const response = toErrorBody(error);
  if (!response) throw error;
  return Response.json(response.body, { status: response.status });
}
```

The Web and Next.js route guards already convert a denial thrown by their handler. [Result codes](/reference/codes) lists the public outcomes. [Administration methods](/reference/administration) use `ok` to report whether a change succeeded.

## Work outside a request

`asJob` binds an operation check to a background worker and a requesting account. `createConnectionGuard` schedules repeated checks and returns a handle with `stop()`. Read [jobs and live connections](/guide/jobs) before using either because the timing of a check affects which data may be released.
