---
title: 'Protect Node.js API routes with guards'
description: 'Add authorization guards to Node.js routes. Choose a guard for your framework, return clear errors and find routes you forgot to protect.'
---

# Protect server routes

A guard connects a request to an operation. It resolves the current identity, asks Propylon for a decision and stops denied requests before your handler runs. Use this guide when adding guards to an existing server. For a complete app, start with a [framework example](/frameworks/express).

## Choose your guard

Every module exports `guard`. The first two arguments are the shared `rbac` instance and the operation name. Middleware takes an options object next. Web handlers and actions also take the function to run on success.

| Server | Import path | Where the result goes |
|---|---|---|
| [Express](/frameworks/express) | `propylon/http/express` | Middleware before the handler |
| [Fastify](/frameworks/fastify) | `propylon/http/fastify` | The route’s `preHandler` |
| [Hono](/frameworks/hono) | `propylon/http/hono` | Middleware before the handler |
| [Next.js](/frameworks/nextjs) | `propylon/http/next` | A Route Handler returning a `Response` |
| Next.js Server Action | `propylon/http/next/action` | A function returning a result with `ok` |
| [Web Request API](/frameworks/other) | `propylon/http/web` | A handler returning a `Response` |

For [NestJS](/frameworks/nestjs), use a Nest guard that calls `checkOperation`. A custom router can use `assertAllowed` and `toErrorBody`.

## Know who is asking

The following Express fragments assume `express`, the [shared instance](/guide/setup) and your own `userIdFromCookie` function. That function verifies the session and returns the account ID or `null`. Import the common helpers once.

```ts [server.ts]
import { guard } from 'propylon/http/express';
import {
  accessOf,
  assertAllRoutesDeclared,
  expressRoutes,
  toErrorBody,
} from 'propylon/http';
```

<<< @/snippets/http.ts#express{ts} [server.ts]

In Express and Fastify, call `accessOf(request)` after the guard succeeds. In Hono, pass the context. Calling it before the guard throws because the identity has not been established. Web handlers receive the verified access as a second argument.

## Let an administrator change roles

In the [extended policy](/guide/decisions#define-a-reusable-policy), `createRole` requires sign-in. The administration method checks the actual management permissions while writing the change. This avoids relying on a decision that may have become stale.

<<< @/snippets/http.ts#admin-errors{ts} [server.ts]

The handler sends the created record on success. On failure, `toErrorBody` returns an HTTP status and a public body. Keep raw error details in server logs.

## Ask for an extra permission

An invoice export might optionally contain reports. Require invoice viewing on every request and declare report viewing as a permitted extra.

<<< @/snippets/rules.ts#conditional{ts} [rules.ts]

This separate Web handler imports `guard` from `propylon/http/web`. Check the extra permission before fetching the optional report data. Without this second check the base operation only authorizes invoice access.

<<< @/snippets/web.ts#conditional{ts} [export.ts]

The Web guard converts a thrown `RbacDeniedError` into an error response. For Express, Fastify or Hono, handle thrown denials with `toErrorBody` in your framework’s error handler.

## If you have several customers

A multi-tenant guard also needs `getTenantId`. This example assumes your server has already validated the hostname and that the first label of `acme.example.com` is a tenant identifier.

<<< @/snippets/tenants.ts#guard{ts} [server.ts]

The guard checks membership and rejects conflicting tenant IDs in the body. In Express, mount the body parser first. Web handlers default to a 1 MiB body check limit. If you select `bodyCheck: 'manual'` for uploads, validate the tenant fields yourself with `assertBodyTenant` before processing data. Use the resolved tenant ID for every database query.

## Find a route that you forgot

Run a coverage check after registering your routes. Give public endpoints an explicit `public` operation so a missing guard remains distinguishable from intentional anonymous access.

<<< @/snippets/http.ts#routes{ts} [routes.test.ts]

For Hono pass `honoRoutes(app)` instead. For Fastify, collect routes with `fastifyRoutes(app)` before registering them and check the returned list after `app.ready()`. This checks registration. Keep [request tests](/guide/testing) for what each route actually permits.
