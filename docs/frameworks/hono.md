---
title: 'Hono feature-gated role-based access control'
description: 'Protect Hono routes with feature-gated role permissions. Add guard middleware, resolve the user and verify the 200, 401 and 403 responses.'
---

# Hono

Hono passes a context object through middleware. The guard reads the session from that context and calls the next handler only when access is allowed.

You’ll add two endpoints. A viewer can call `GET /invoices`, while `DELETE /invoices/1` also requires delete permission. The handlers return sample JSON so you can try both outcomes without a database.

## 1. Install the packages

Use a new folder with Node.js and npm. If you already have an ES module project, run just the install command from its server directory.

```sh [Terminal]
npm init -y
npm pkg set type=module
npm install propylon hono @hono/node-server
```

## 2. Create `access.js`

<!--@include: ../parts/access.md-->

<<< @/snippets/examples/access.js [access.js]

## 3. Create `server.js`

Save this file next to `access.js`. Import `guard` from `propylon/http/hono`. Pass the shared instance, the operation to check and a function that identifies the current account.

<<< @/snippets/examples/hono.js [server.js]

Inside a guarded handler, use `accessOf(c)` to read the verified user and tenant. Pass the Hono context itself. The underlying raw request is a different object.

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
