::: warning Demo sessions are public
The fixed strings in the example let anyone impersonate either account. Use them only for local testing. Before deployment, replace the lookup with your server’s session verification. Return the authenticated user ID, or `null` for an anonymous request. Never accept a user ID or role from a request as proof of identity.

For session cookies, see [Better Auth](/guide/better-auth). For bearer tokens, follow [Supabase Auth](/guide/supabase) or [Firebase Authentication](/guide/firebase).
:::
