---
title: 'NestJS feature-gated role-based access control'
description: 'Build a NestJS guard that checks feature-gated role permissions with Propylon, then verify allowed and denied requests.'
---

# NestJS

In NestJS, a guard can run before every controller method. This example uses Nest’s own `CanActivate` interface and Propylon’s `checkOperation`. The controller declares the operation name, and one global guard handles identity and denials.

## 1. Prepare a Nest application

In an existing project, install `propylon` and adapt the examples to your modules. For a new project, run the following commands.

```sh [Terminal]
npx @nestjs/cli@latest new invoice-demo --package-manager npm
cd invoice-demo
npm install propylon
```

These examples assume TypeScript, ES module output and an entry point that supports top-level `await`. Match the relative import extensions to your project. Keep your existing bootstrap code if the project already starts correctly.

## 2. Configure the invoice policy

Create `src/access.ts`. For the local exercise, use a fresh memory store with a viewer and an administrator.

<<< @/snippets/examples/access.js{ts} [src/access.ts]

## 3. Resolve the operation before the controller runs

Create `src/access.guard.ts`. The decorator associates an operation name with a handler. The guard reads it, resolves the current account and checks access. A missing annotation raises a configuration error so an unclassified route cannot run silently.

<<< @/snippets/examples/nest/access.guard.ts [src/access.guard.ts]

<!--@include: ../parts/sign-in.md-->

## 4. Register the routes and guard

In `src/app.controller.ts`, annotate each endpoint with the corresponding operation. For an intentionally public route, declare a public operation in the policy and add its name to `OperationName`.

<<< @/snippets/examples/nest/app.controller.ts [src/app.controller.ts]

Register `APP_GUARD` in `src/app.module.ts`. In an existing application, merge this provider into the current module and annotate the existing routes before enabling it globally.

<<< @/snippets/examples/nest/app.module.ts [src/app.module.ts]

The minimal `src/main.ts` starts the application on port 3000 unless `PORT` is set.

<<< @/snippets/examples/nest/main.ts [src/main.ts]

Update starter tests that still expect the generated sample controller. Start the server with `npm run start`.

## 5. Exercise the controller

Use a second terminal. The first request lists invoices. The second uses the same identity to attempt deletion. The last changes only the session.

```sh [Terminal]
curl -H "session: view-demo" http://localhost:3000/invoices
curl -X DELETE -H "session: view-demo" http://localhost:3000/invoices/1
curl -X DELETE -H "session: admin-demo" http://localhost:3000/invoices/1
```

The viewer receives the list and then a 403. The guard constructs a Nest `HttpException` with only the public error code.

```json [Response]
{
  "code": "MISSING_PERMISSIONS"
}
```

The administrator reaches the delete handler and receives the invoice ID. Omitting the session produces a 401. If a route throws a configuration error, check its `@Operation` annotation and confirm the operation exists in the catalog’s operation registry.
