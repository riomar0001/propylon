# Entry points

Import only what you use. Propylon has no runtime dependencies, and `pg` is needed only for `propylon/postgres`.

| Import | Main exports | Runs in |
|---|---|---|
| `propylon` | `createRbac`, `defineCatalog`, `defineOperations`, `parseTenantId`, `parsePeriod`, `parsePermissionSet`, `RbacDeniedError`, all types | Server |
| `propylon/http` | `protect`, `protectAction`, `expressGuard`, `fastifyGuard`, `honoGuard`, `accessOf`, `toErrorBody`, `assertAllRoutesDeclared` | Server |
| `propylon/client` | `createAccessView`, `describeRole`, `togglePermission` | Browser, server |
| `propylon/setup` | `seed`, `bootstrapAdmin`, `recoverAdmin` | Scripts only |
| `propylon/postgres` | `createPostgresAdapter` | Server |
| `propylon/memory` | `createMemoryAdapter` | Tests, development |
| `propylon/testing` | `createFakeClock`, `runConformanceSuite` | Tests |
| `propylon/core` | `checkDecision`, `evaluateAccess`, `heldUntil`, `checkDelegation`, `evaluateTenantGate` | Anywhere |
| `propylon/migrations/*` | SQL files | Migration tool |

`propylon/core` holds the pure rules: no clock, no store, no global state. The gate on the [home page](/) runs its `checkDecision` in your browser.
