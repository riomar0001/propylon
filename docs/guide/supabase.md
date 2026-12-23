---
title: 'Supabase Auth roles and permissions'
description: 'Add role-based access control to an app that uses Supabase Auth. Verify the bearer token on your server and check permissions on each route.'
---

# Supabase Auth

Use Supabase to sign users in and Propylon to decide which operations they can perform. This guide protects a server route with a Supabase access token. You can also store Propylon data in [Supabase Postgres](#use-supabase-postgres).

## 1. Set up the server

Start with [Propylon installed](/guide/installation) and an existing Supabase project. Install the SDK in your server project.

```sh [Terminal]
npm install @supabase/supabase-js
```

Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` from your project settings. This example uses a publishable key. No service role key is needed.

## 2. Verify the access token

Create `identity.ts` on the server. The helper extracts the bearer token and calls [Supabase Auth getUser](https://supabase.com/docs/reference/javascript/auth-getuser). It returns the verified user’s `id`.

```ts [identity.ts]
import { createClient } from '@supabase/supabase-js';
import { getUserId } from 'propylon/auth/supabase';

const client = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_PUBLISHABLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

export function identify(header: string | null | undefined) {
  return getUserId(client.auth, header);
}
```

In your signed-in client, send the session’s `access_token` in the Authorization header. The example assumes your browser already has a signed-in Supabase client called `supabase`.

```ts [invoices-client.ts]
const { data } = await supabase.auth.getSession();
if (!data.session) throw new Error('Sign in first');

const token = data.session.access_token;
await fetch('/invoices', {
  headers: { Authorization: `Bearer ${token}` },
});
```

<!--@include: ../parts/auth-guard.md-->

## Use Supabase Postgres

Authentication and storage are independent. To keep roles and audit logs in the same Supabase project, use the built-in PostgreSQL adapter.

1. Obtain a [PostgreSQL connection string](https://supabase.com/docs/guides/database/connecting-to-postgres) from the Connect panel. Use a direct connection or a session pooler for a persistent server.
2. Run the [Propylon migrations](/guide/postgres#step-1-create-the-tables) in a private schema outside the Data API’s exposed schemas. Use that schema in the search path for both migrations and application connections.
3. Connect the server with a [limited database role](/guide/postgres#step-4-limit-what-the-app-can-do). Keep the connection string server-side.

A route guard checks requests to your server. If browsers query Supabase tables directly, configure [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security) for those queries separately.
