# More about guards

First, add guards to your app: [Express](/frameworks/express), [Next.js](/frameworks/nextjs), [Hono](/frameworks/hono), [Fastify](/frameworks/fastify), [NestJS](/frameworks/nestjs) or [another framework](/frameworks/other). This page shows what else you can do.

## Know who is asking

After the guard has said yes, `accessOf` gives you the user ID:

<<< @/snippets/http.ts#express{ts}

It works in Express, Fastify and Hono. With `protect`, the second argument of your function has it: `(request, access) => ...`.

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

Then check it in your route when you need it:

<<< @/snippets/http.ts#conditional{ts}

`assertAllowed` throws an error if the answer is no. `protect` sends that error for you. In Express, Fastify and Hono, send it from your error handler with `toErrorBody(error)`.

## If you have several customers

In an app with [several customers](/guide/tenants), also say which customer the request is for:

<<< @/snippets/tenants.ts#guard{ts}

Here it is the first part of the address: `acme` in `acme.example.com`.

::: details Requests with a body
The guard refuses a body whose `tenantId` or `tenant_id` names another customer. In Express, put the guard after the body parser. For file uploads, set `bodyCheck: 'manual'` and call `assertBodyTenant` yourself.
:::
