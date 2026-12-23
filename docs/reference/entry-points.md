---
title: 'Package imports'
description: 'Every Propylon import path, what it exports and where to use it: the core library, guards, sign-in helpers, storage, setup and testing.'
---

# What to import from where

Propylon is split into parts, so that you load only what you need.

| Import | What you get | Where to use it |
|---|---|---|
| `propylon` | `createRbac`, `defineCatalog`, `defineOperations`, `parseTenantId`, `parsePeriod`, `parsePermissionSet`, `RbacDeniedError` and the types | Your server |
| `propylon/auth/better-auth` | `getUserId` | [Better Auth sessions](/guide/better-auth) |
| `propylon/auth/supabase` | `getUserId` | [Supabase Auth](/guide/supabase) |
| `propylon/auth/firebase` | `getUserId` | [Firebase Authentication](/guide/firebase) |
| `propylon/http` | `accessOf`, `toErrorBody`, `assertAllRoutesDeclared` and route helpers | Shared HTTP utilities |
| `propylon/http/express` | `guard` | Express |
| `propylon/http/fastify` | `guard` | Fastify |
| `propylon/http/hono` | `guard` | Hono |
| `propylon/http/next` | `guard` | Next.js Route Handlers |
| `propylon/http/next/action` | `guard`, `ActionResult` | Next.js Server Actions |
| `propylon/http/web` | `guard` | Web Request handlers |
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

## Existing HTTP imports

The original `expressGuard`, `fastifyGuard`, `honoGuard`, `protect` and `protectAction` imports from `propylon/http` still work. To migrate, import `guard` from the [matching module](/guide/http#choose-your-guard) and keep the same arguments.
