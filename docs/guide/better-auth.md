---
title: 'Better Auth roles and permissions'
description: 'Add role-based access control to an app that uses Better Auth. Read the user ID from the session and guard Web, Next.js and Express routes.'
---

# Better Auth

When your app already uses Better Auth, keep its sign-in pages, session cookies and account database. Propylon reads the user ID from the verified session and checks what that account can do.

## 1. Start with a working session

Install both packages in your server project if you have not already done so.

```sh [Terminal]
npm install propylon better-auth
```

Follow the [Better Auth setup guide](https://better-auth.com/docs/installation) to configure your server instance and sign-in endpoints. The examples assume `auth.ts` exports that instance as `auth`. Keep it on the server. The browser client is a separate object.

## 2. Match the two account records

Use `session.user.id` as the Propylon `userId` when you [register a user](/guide/administration#add-a-user). If your app already owns account IDs, resolve the provider ID to that internal account before checking access. Use one mapping consistently at onboarding and on every request.

For the first administrator, use a designated account from your identity system in the [bootstrap script](/guide/setup). Never make the first visitor an administrator automatically.

## 3. Protect a Web or Next.js route

This example assumes `access.ts` exports a configured `rbac` with a `listInvoices` operation. Place the imports relative to the handler in your project.

```ts [route.ts]
import { getUserId } from 'propylon/auth/better-auth';
import { guard } from 'propylon/http/next';
import { auth } from './auth.js';
import { rbac } from './access.js';

export const GET = guard(
  rbac,
  'listInvoices',
  (_request, access) => Response.json({ userId: access.userId }),
  {
    getUserId: (request) => getUserId(auth, request.headers),
  },
);
```

The helper calls [`auth.api.getSession`](https://better-auth.com/docs/basic-usage) with the current request headers. Better Auth reads the session cookie and returns the session or `null`. Pass the whole `Headers` object. The helper returns the account ID, not the session ID.

For a standard Web route, change the guard import to `propylon/http/web`. Inside a Next.js Server Action, read the current headers using `await headers()` from `next/headers` and pass them to `getUserId`. Use the [action guard](/frameworks/nextjs#authorize-a-server-action) for the action itself.

## 4. Adapt Node request headers

Express and Fastify expose Node headers. [Better Auth’s Node adapter](https://better-auth.com/docs/integrations/express) converts them to the Web format. Here is an Express example for an existing `app`.

```ts [server.ts]
import { fromNodeHeaders } from 'better-auth/node';
import { getUserId } from 'propylon/auth/better-auth';
import { guard } from 'propylon/http/express';

app.get(
  '/invoices',
  guard(rbac, 'listInvoices', {
    getUserId: (req) => getUserId(auth, fromNodeHeaders(req.headers)),
  }),
  (_req, res) => res.json({ allowed: true }),
);
```

For Hono, use `getUserId(auth, c.req.raw.headers)`. With Fastify, use the same conversion as Express inside the `preHandler` guard.

## 5. Check the integration

Open the route in a signed-out browser, then sign in and repeat the request. The response tells you which part to inspect.

| Result | Interpretation | Next check |
|---|---|---|
| 401 | Better Auth returned no session. | Confirm the browser sent the session cookie to this server. |
| 403 | The account cannot list invoices. | Compare the verified ID with the stored account, role and feature status. |
| 200 | The handler ran. | Confirm the returned ID matches the signed-in account. |
| 500 | Session lookup or authorization failed unexpectedly. | Inspect server logs without recording cookies. |

Sign out and repeat the request. Do not reuse a session object across visitors. A request made after sign-out should no longer reach the protected handler.
