---
layout: home
title: Feature-gated access control for TypeScript
titleTemplate: Propylon
---

## Declare once, check everywhere

You name each feature and each operation in one place. The compiler rejects a feature, an action or an operation that does not exist.

<<< @/snippets/start.ts#declare{ts}

Then you ask one question at every entry to your server.

<<< @/snippets/start.ts#check{ts}

## What it refuses

- **More access than your own.** People can give only the permissions that they hold, and for no longer than they hold them.
- **Changes to your own access.** Nobody can edit a role that they hold or give themselves another one.
- **The removal of the last administrator.** One permanent System Admin always remains, also when two changes race.
- **Access after a failure.** When the store or a check fails, the answer is "no".
- **A look into another tenant.** A tenant that you do not belong to and a tenant that does not exist give the same answer.

## Find your way

- [Get started](/guide/getting-started) with a working check in one file.
- [Guard routes](/guide/http) in Express, Fastify, Hono, Next.js or any handler with a web `Request`.
- [Serve many tenants](/guide/tenants) with plans, support access and invitations.
- [Store the records in PostgreSQL](/guide/postgres), or [write your own store](/guide/custom-store).
- [Read the list for production](/guide/production) before you go live.
