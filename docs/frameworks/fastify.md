---
title: 'Fastify feature-gated role-based access control'
description: 'Protect Fastify routes with feature-gated role permissions. Add a preHandler guard, resolve the user and verify the 200, 401 and 403 responses.'
---

# Fastify

Fastify runs the `preHandler` hook after parsing the request body. Register the guard there so it can stop an unauthorized request before the handler runs.

You’ll add two endpoints. A viewer can call `GET /invoices`, while `DELETE /invoices/1` also requires delete permission. The handlers return sample JSON so you can try both outcomes without a database.

## 1. Install the packages

Use a new folder with Node.js and npm. If you already have an ES module project, run just the install command from its server directory.

```sh [Terminal]
npm init -y
npm pkg set type=module
npm install propylon fastify
```

## 2. Create `access.js`

<!--@include: ../parts/access.md-->

<<< @/snippets/examples/access.js [access.js]

## 3. Create `server.js`

Save this file next to `access.js`. Import `guard` from `propylon/http/fastify`. Pass the shared instance, the operation to check and a function that identifies the current account.

<<< @/snippets/examples/fastify.js [server.js]

To check route coverage in a test, register `fastifyRoutes(app)` before adding routes. Wait for `app.ready()` before passing the collected routes to `assertAllRoutesDeclared`.

<!--@include: ../parts/sign-in.md-->

## 4. Start the server

```sh [Terminal]
node server.js
```

Leave this process running. If you set `PORT`, replace 3000 in the test commands with your chosen port.

## 5. Verify each outcome

<!--@include: ../parts/try.md-->

## Move to your application

Replace the sample handlers with your own queries. Keep the guard before the query, constrain the query to records the caller may access, and [test route coverage](/guide/http#find-a-route-that-you-forgot). When roles should survive restarts, follow [persistent setup](/guide/setup).
