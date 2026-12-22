# What to import from where

Propylon is split into parts, so that you load only what you need.

| Import | What you get | Where to use it |
|---|---|---|
| `propylon` | `createRbac`, `defineCatalog`, `defineOperations`, `parseTenantId`, `parsePeriod`, `parsePermissionSet`, `RbacDeniedError` and the types | Your server |
| `propylon/http` | `expressGuard`, `fastifyGuard`, `honoGuard`, `protect`, `protectAction`, `accessOf`, `toErrorBody`, `assertAllRoutesDeclared` | Your server |
| `propylon/client` | `createAccessView`, `describeRole`, `togglePermission` | The browser |
| `propylon/postgres` | `createPostgresAdapter` | Your server. Needs the package `pg` |
| `propylon/mongodb` | `createMongoAdapter` | Your server. Needs the package `mongodb` |
| `propylon/setup` | `seed`, `bootstrapAdmin`, `recoverAdmin` | Scripts that you start yourself |
| `propylon/memory` | `createMemoryAdapter` | Tests and first steps |
| `propylon/testing` | `createFakeClock`, `runConformanceSuite` | Tests |
| `propylon/core` | `checkDecision`, `evaluateAccess`, `heldUntil`, `checkDelegation`, `evaluateTenantGate` | Special cases |
| `propylon/migrations/*` | SQL files | Your migration tool |

Propylon does not install any other packages.

`propylon/core` contains only the rules, as plain functions without storage. Most apps never need it. The demo on the [home page](/) uses it to run in your browser.
