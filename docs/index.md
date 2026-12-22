---
layout: home
title: Decide who can do what in your TypeScript app
titleTemplate: Propylon
---

## One question, one line

A request reaches your server: Ben wants to edit an invoice. Should it go through?

```ts
const decision = await rbac.checkOperation('ben', 'editInvoice');
```

To answer, Propylon looks at three things:

1. **Is Ben's account active?** A suspended person can do nothing.
2. **Is the invoices feature switched on?** You can switch off a whole feature without touching anybody's role.
3. **Does one of Ben's roles allow editing?** If the role was only for this week, it stops working when the week is over.

Three times yes, and Ben may edit. Otherwise the answer says what is missing.

## Where to start

| You want to | Read |
|---|---|
| Understand what this is and whether you need it | [What is Propylon?](/guide/introduction) |
| See it work in ten minutes, without a database | [Your first check](/guide/getting-started) |
| Protect an Express, Fastify, Hono or Next.js app | [Protect your routes](/guide/http) |
| Give each of your customers their own users and roles | [Several customers in one app](/guide/tenants) |

## What it protects you from

Access control often breaks in the same few ways. Propylon prevents these for you:

- **Giving away too much.** Nobody can hand out a permission that they do not have themselves.
- **Promoting yourself.** Nobody can change their own roles.
- **Locking everybody out.** The last administrator cannot be removed.
- **Letting people in by accident.** If the database is down or a check fails, the answer is no.
