---
layout: home
title: Decide who can do what in your TypeScript app
titleTemplate: Propylon
---

## One question, one answer

```ts
await rbac.checkOperation('ben', 'deleteInvoice');
// { allowed: false, code: 'MISSING_PERMISSIONS', ... }
```

The answer is yes only if:

1. Ben's account is active,
2. the invoices feature is switched on,
3. and one of Ben's roles allows it.

## Start here

1. [Install Propylon](/guide/installation)
2. [Do the quick start](/guide/getting-started): two small files, no database
3. Use it in your framework: [Express](/frameworks/express), [Next.js](/frameworks/nextjs), [Hono](/frameworks/hono), [Fastify](/frameworks/fastify), [NestJS](/frameworks/nestjs) or [another one](/frameworks/other)
