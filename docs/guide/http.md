# Guard routes

A guard checks one operation before your handler runs. It answers a denied request itself, with the right status and a safe message.

In these samples, `userIdFromCookie` stands for your own sign-in.

## Frameworks

::: code-group

<<< @/snippets/http.ts#web{ts} [Web and Next.js]

<<< @/snippets/http.ts#express{ts} [Express]

<<< @/snippets/http.ts#fastify{ts} [Fastify]

<<< @/snippets/http.ts#hono{ts} [Hono]

:::

`protect` works with every runtime that uses the web `Request` and `Response`, and with Next.js route handlers. The other guards store what they found, and `accessOf` reads it.

A public route needs a guard too, for an operation with `access: 'public'`. The guard then lets everybody in, and [the route test](#find-routes-without-a-guard) knows that the route is open on purpose.

## Next.js server actions

A server action is a public endpoint, so each one needs its own guard.

<<< @/snippets/http.ts#action{ts}

The result is `{ ok: true, data }` or `{ ok: false, error }`.

## Permissions that depend on the input

Declare them as `conditionalRequire`. Then check them in the handler with `extra`, when the input needs them.

<<< @/snippets/http.ts#conditional{ts}

`protect` and `protectAction` also turn the `RbacDeniedError` from `assertAllowed` into an answer. In Express, Fastify and Hono, use `toErrorBody` in your error handler.

## Errors for the client

The body of a denied request holds a code, a message and the missing permissions:

```json
{
  "code": "MISSING_PERMISSIONS",
  "message": "You do not have the required permission.",
  "missing": { "invoices": ["edit"] }
}
```

`toErrorBody` builds the same body from a failed result of `rbac.admin`:

<<< @/snippets/http.ts#admin-errors{ts}

You can pass the request body on as it is. Every method parses its input and refuses unknown fields.

## Find routes without a guard

Call this in one test, or at the start of the app. It throws and names each route that has no guard.

<<< @/snippets/http.ts#routes{ts}

Use `honoRoutes(app)` for Hono. For Fastify, call `fastifyRoutes(app)` before you register the routes, and check the list after `app.ready()`.

## Many tenants

A guard of a multi-tenant app also needs `getTenantId`:

<<< @/snippets/tenants.ts#guard{ts}

The guard checks that the person belongs to that tenant. It also refuses a body that names another tenant. For this, mount the Express guard after the body parser. For uploads, set `bodyCheck: 'manual'` and call `assertBodyTenant` yourself.
