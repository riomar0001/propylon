---
title: 'Production checklist and recovery'
description: 'Prepare Propylon for production with a deployment checklist, and restore access when no administrator can sign in.'
---

# Before you go live

Go through this list once before real people use your app.

## Checklist

**Setup**

- `seed` runs at each deployment.
- No route can reach the functions of `propylon/setup`.
- The app's database user cannot change the audit log ([PostgreSQL](/guide/postgres#step-4-limit-what-the-app-can-do), [MongoDB](/guide/mongodb#step-4-limit-what-the-app-can-do)).
- `onError` sends errors to the place where you look at them.

**Tests**

- One test checks that [every route has a guard](/guide/http#find-a-route-that-you-forgot).
- One test [notices changes to your features](/guide/testing#notice-changes-to-your-features).

**Emergency**

- You know what to do [when no administrator can sign in](#when-no-administrator-can-sign-in).

## Questions to decide

Propylon has a careful default for each of these. Check that it fits you.

| Question | Default | Setting |
|---|---|---|
| Who may take away a permission? | Only people who have it themselves | `removalPolicy` |
| Can other administrators remove the owner? | No | `ownerPolicy` |
| What may a new user do? | Nothing | A [default role](/guide/administration#give-new-users-a-role-automatically) |
| How long can removed access still work on another server? | 30 seconds | `cacheTtlMs`, `cache.mode` |
| May your support team enter a customer's account? | Only when the customer agrees | `supportAccess` |

[Settings](/reference/configuration) explains each one.

## What your app still has to do

Propylon does not do these things for you:

- **Sign-in, sessions and rate limits.** When you suspend a person, also end their sessions.
- **Rules for single records**, such as "authors edit only their own drafts". Check them after Propylon has said yes.
- **A log of refused requests, and of who has read what.** The audit log contains only changes.
- **Rules for how long you keep the audit log.** This depends on the laws that apply to you.
- **Protection against your own database administrators.** Propylon does not sign the audit log, so somebody who controls the database can change it.
- **A list of all users.** The library has no method for it. Read it from your own user table.
- **Deleting the data of a customer who has left.** Closing a customer stops all access, but deletes nothing.

## When no administrator can sign in

Run `recoverAdmin` from `propylon/setup` in a script. It makes one person an active System Admin again. If that person has no account yet, also pass a `signInName`.

```ts [recover.ts]
import { recoverAdmin } from 'propylon/setup';

const { notify } = await recoverAdmin({
  storage,
  userId: 'admin-1',
  configuredOwnerId: process.env['OWNER_ID'],
});
```

While the owner is protected, which is the default, `userId` must be the same as `configuredOwnerId`. Keep that ID in the settings of your deployment. Then somebody who can only start the script cannot make themselves the administrator.

`notify` lists the other people who manage access. Tell them what you did.
