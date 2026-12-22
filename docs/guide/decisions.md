# How Propylon decides

Each check asks up to three questions, one after the other. The first "no" ends it.

<ol class="path">
  <li><strong>Is the person signed in, and is the account active?</strong><span>If not: <code>UNAUTHENTICATED</code> or <code>ACCOUNT_SUSPENDED</code></span></li>
  <li><strong>Is the feature open for this person?</strong><span>If not: <code>MISSING_PERMISSIONS</code></span></li>
  <li><strong>Does a role or a grant give every permission that is needed?</strong><span>If not: <code>MISSING_PERMISSIONS</code></span></li>
  <li><strong>The person may do it.</strong><span><code>allowed: true</code></span></li>
</ol>

For example, Ben is a Clerk, and Clerks can view and edit invoices:

| Situation | May Ben edit an invoice? |
|---|---|
| Everything is normal | Yes |
| Ben's account is suspended | No |
| The invoices feature is off | No |
| Ben's Clerk role ended yesterday | No |
| Ben has a second role that gives him less | Yes. Roles only add, they never take away |

A closed feature and a missing role give the same code, so the answer does not reveal which features you are still working on. To find out the real reason, use [`explain`](#find-out-why).

## The state of a feature

Every feature is in one of three states:

| State | Who can use it | When to use it |
|---|---|---|
| `on` | Everybody whose role allows it | Normal use |
| `internal` | System Admins only | You are still building or testing it |
| `off` | Nobody, not even a System Admin | Something is wrong, or it is not ready |

Changing the state never changes a role. So you can prepare the roles for a new feature while it is `internal`, and everybody gets access at the moment you set it to `on`.

::: info Managing access is a feature too
Propylon adds six features of its own: `users`, `roles`, `user-roles`, `user-grants`, `features` and `audit-log`. They control who may manage access, and they are always `on`.
:::

## Roles and grants

A person gets permissions in two ways:

- **From a role.** This is the normal way. A person can have several roles, and the permissions add up.
- **From a grant.** This is one permission for one person, with a reason. Use it for an exception, so that you do not have to invent a role for it.

The System Admin role is special. It has every permission, including those of features that you add later. You cannot edit it.

## Access that ends

You can give a role or a grant a start, an end, or both:

```ts
period: { startsAt: '2030-07-01T00:00:00Z', endsAt: '2030-07-15T00:00:00Z' }
```

In this example, access works from the first moment of 1 July. It stops at the first moment of 15 July, so 14 July is the last full day.

- Leave out `startsAt`, and access starts now. Leave out `endsAt`, and it never ends.
- Access stops by itself. You do not need a cleanup job.
- Always write the time zone: `Z` for UTC, or an offset such as `+02:00`. Propylon refuses a time without one, because it could mean two different moments.

## Who may do an operation

Most operations need permissions, but some do not. `access` says which kind it is:

<<< @/snippets/start.ts#access{ts}

| `access` | Who may do it |
|---|---|
| `'public'` | Everybody, even without signing in |
| `'signed-in'` | Every user with an active account |
| `'permission'` | Users who have all permissions listed in `require` |
| `'system-admin'` | System Admins only |

[Protect your routes](/guide/http#when-the-request-decides-what-is-needed) explains `conditionalRequire`.

## When something breaks

If the database does not answer, Propylon says no. The decision then has the code `INTERNAL_ERROR` and the status 500. The real error goes to your [`onError` function](/reference/configuration), and never to the person who asked.

## Find out why

"Why can't Ben edit this invoice?" `explain` shows you each permission that is needed, and where Ben gets it from.

<<< @/snippets/jobs.ts#explain{ts}

Here, Ben has an account but no role yet:

```js
invoices:view { granted: false, featureState: 'on', sources: [] }
invoices:edit { granted: false, featureState: 'on', sources: [] }
```

The feature is `on`, but `sources` is empty: nothing gives Ben this permission. If a role had ended, you would see it in the list with the state `expired`.

Only a System Admin may ask, so `requestedBy` is the person who wants to know. If `NODE_ENV` is `development` or `test`, you can leave it out. Do not show the result to normal users.
