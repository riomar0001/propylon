# Protect your routes

You could call `checkOperation` at the start of each route. A **guard** does it for you: it checks the person before your code runs, and sends the error if the answer is no.

## Tell Propylon who is asking

A guard needs one function from you. It gets the request and returns the ID of the signed-in user, or `null`.

In the examples, that function is `userIdFromCookie`. It is only a stand-in for your own sign-in:

<<< @/snippets/sign-in.ts#sign-in{ts}

::: danger Use only an ID that your sign-in has proven
Never read the ID from something that the client can write freely, such as a form field or a plain header. Anybody could then pretend to be Ada.
:::

## Add a guard

Choose your framework. The second argument, `'listInvoices'`, is the operation that the route performs.

::: code-group

<<< @/snippets/http.ts#express{ts} [Express]

<<< @/snippets/http.ts#fastify{ts} [Fastify]

<<< @/snippets/http.ts#hono{ts} [Hono]

<<< @/snippets/http.ts#web{ts} [Next.js and web Request]

:::

If the person may not list invoices, your handler never runs. If they may, `accessOf` gives you the user ID that the guard has checked. With `protect`, you get it as the second argument of your handler.

Give public routes a guard too, with an operation that has `access: 'public'`. It lets everybody in, and it shows that the route is open on purpose.

## What the client gets

When the guard says no, it sends the right status and a body like this one:

```json
{
  "code": "MISSING_PERMISSIONS",
  "message": "You do not have the required permission.",
  "missing": { "invoices": ["edit"] }
}
```

The body is safe to show. It never holds details of an internal error. [Result codes](/reference/codes) lists every code.

## Next.js server actions

A server action can be called by anybody who finds its address, so protect each one:

<<< @/snippets/http.ts#action{ts}

The page gets `{ ok: true, data }` or `{ ok: false, error }`.

## When the request decides what is needed

Sometimes you know only from the request which permissions are needed. In this example, everybody who can view invoices may export them. To include the reports in the export, a person must also be allowed to view reports.

Declare the extra permission as `conditionalRequire`:

<<< @/snippets/start.ts#conditional{ts}

The guard checks only `require`. Check the extra permission yourself, with `extra`:

<<< @/snippets/http.ts#conditional{ts}

`assertAllowed` works like `checkOperation`, but it throws an error when the answer is no. `protect` and `protectAction` turn that error into the correct response. In Express, Fastify and Hono, do it in your error handler with `toErrorBody(error)`. It returns the status and the body, or `null` for an error that is not from Propylon.

## Routes that change access

The methods of `rbac.admin` check the person themselves. So the guard of such a route only has to know who is signed in: its operation has `access: 'signed-in'`. Use `toErrorBody` to turn a refused change into a response:

<<< @/snippets/http.ts#admin-errors{ts}

You can pass on the request body as it is. Propylon refuses fields that are missing, wrong or unknown.

## Find a route that you forgot

One route without a guard is enough to leak data. This function throws an error with the name of each route that has no guard:

<<< @/snippets/http.ts#routes{ts}

Call it in a test. As the example shows, you first turn your app into a list of routes:

| Framework | How to get the list |
|---|---|
| Express | `expressRoutes(app)` |
| Hono | `honoRoutes(app)` |
| Fastify | `fastifyRoutes(app)`. Call it **before** you add your routes, and check the list after `app.ready()` |

## If you have several customers

In an app with [several customers](/guide/tenants), a guard must also know which customer the request is for:

<<< @/snippets/tenants.ts#guard{ts}

Here, the customer is the first part of the address: `acme` in `acme.example.com`. The guard checks that the person belongs to Acme.

It also looks for `tenantId` or `tenant_id` in the request body, and refuses the request if it names another customer. This has two effects:

- In Express, put the guard after the body parser.
- For file uploads, set `bodyCheck: 'manual'` and call `assertBodyTenant` yourself.
