# How a decision is made

A check answers one question: may this person do this operation now? The answer is "yes" only when every step below says so.

1. **The account.** A person who is not signed in gets `UNAUTHENTICATED`. A suspended person gets `ACCOUNT_SUSPENDED`.
2. **The gate.** The feature must be open for this person.
3. **The permission.** A live role or a live grant must give each action that the operation requires.

When a permission is missing, the result names it:

```ts
{
  allowed: false,
  code: 'MISSING_PERMISSIONS',
  missing: { invoices: ['edit'] },
  httpStatus: 403,
}
```

## Feature gates

| State | Who gets in |
|---|---|
| `on` | Everybody whose role or grant allows it |
| `internal` | System Admins only |
| `off` | Nobody, not even a System Admin |

A gate does not change any role. When you turn a feature off and on again, everybody has the same access as before. You can also prepare the roles for a feature while it is still `internal`.

Propylon adds six core features for access control itself: `users`, `roles`, `user-roles`, `user-grants`, `features` and `audit-log`. They always stay `on`.

In a multi-tenant app, the gate has [three parts](/guide/tenants#when-a-feature-is-open).

## Roles

A role holds a set of permissions, such as `{ invoices: ['view', 'edit'] }`. A person can hold several roles, and the permissions add up. There is no "deny" rule that takes a permission away.

One role is special. The **system role** holds every permission of every feature that is not `off`. You cannot edit it, and it needs no update when you add a feature.

## Grants

A **grant** gives one action of one feature to one person, without a role. It needs a reason. Use it for an exception, such as cover during a holiday.

## Periods

Roles and grants can have a start and an end:

- The start is included, and the end is excluded.
- A missing start means "from now". A missing end means "for ever".
- Every instant needs an offset, such as `2030-01-01T00:00:00Z`. Propylon refuses a date without one.

Access ends by itself at the end of the period. No cleanup job has to run. The cache keeps the periods and not the answers, so it cannot make access last longer.

## Supported actions

Propylon knows which actions your app checks, because the operations declare them. A role cannot get an action that no operation requires. Old permissions that the app no longer checks give nothing, and a role shows them as `unusedPermissions`.

## When something fails

When the store does not answer, the decision is `INTERNAL_ERROR` with status 500, and the operation does not run. The cause goes to [`onError`](/reference/configuration), and never to the caller.

## Find out why

`explain` shows each source of each permission, and whether it is active, scheduled or expired.

<<< @/snippets/jobs.ts#explain{ts}

It answers only when `requestedBy` is a System Admin. With `NODE_ENV` set to `development` or `test`, you can leave `requestedBy` out. Do not show the result to end users.
