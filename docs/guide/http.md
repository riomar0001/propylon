# More about guards

First, add guards to your app: [Express](/frameworks/express), [Next.js](/frameworks/nextjs), [Hono](/frameworks/hono), [Fastify](/frameworks/fastify), [NestJS](/frameworks/nestjs) or [another framework](/frameworks/other). This page shows what else you can do.

## Choose your guard

Import `guard` from the module for your framework. The first two arguments are always the RBAC instance and the operation name.

| Where the check runs | Import path | What `guard` returns |
|---|---|---|
| Express | `propylon/http/express` | Route middleware |
| Fastify | `propylon/http/fastify` | A `preHandler` hook |
| Hono | `propylon/http/hono` | Route middleware |
| Next.js Route Handler | `propylon/http/next` | A handler returning a `Response` |
| Next.js Server Action | `propylon/http/next/action` | A function returning a success or error result |
| Web Request API | `propylon/http/web` | A handler returning a `Response` |

## Know who is asking

After the guard has said yes, `accessOf` gives you the user ID:

<<< @/snippets/http.ts#express{ts}

It works in Express, Fastify and Hono. In a Next.js or Web route, your handler receives access as its second argument `(request, access) => ...`.

## Find a route that you forgot

This throws an error and names each route without a guard. Call it in a test:

<<< @/snippets/http.ts#routes{ts}

- **Hono:** use `honoRoutes(app)`.
- **Fastify:** call `fastifyRoutes(app)` before you add your routes. Check the list after `app.ready()`.

Give public routes a guard too, with an operation that has `access: 'public'`. It lets everybody in.

## Let an administrator change roles

The methods of `rbac.admin` check the permissions themselves. So the guard only checks that somebody is signed in:

<<< @/snippets/http.ts#admin-errors{ts}

`toErrorBody` turns a refused change into a status and a message that is safe to show. You can pass on `req.body` as it is, because Propylon checks every field.

## Ask for an extra permission

Everybody who can view invoices may export them. But an export **with reports** also needs `view` on reports.

Name the extra permission in the operation:

<<< @/snippets/start.ts#conditional{ts}

For a Web handler, import `guard` from `propylon/http/web`. Check the extra permission only when the request includes reports.

<<< @/snippets/web.ts#conditional{ts}

If `assertAllowed` throws a denial, the Web guard sends the error response. In Express, Fastify and Hono, use `toErrorBody(error)` in your error handler.

## If you have several customers

In an app with [several customers](/guide/tenants), also say which customer the request is for:

<<< @/snippets/tenants.ts#guard{ts}

Here it is the first part of the address: `acme` in `acme.example.com`.

::: details Requests with a body
The guard refuses a body whose `tenantId` or `tenant_id` names another customer. In Express, put the guard after the body parser. For file uploads, set `bodyCheck: 'manual'` and call `assertBodyTenant` yourself.
:::
