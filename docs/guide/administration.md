# Manage access

`rbac.admin` holds the methods for roles, users, grants, features and the audit log. The first argument is always the person who acts. Each method checks that this person may do it.

Methods return `{ ok: true, data }` or `{ ok: false, code, httpStatus, details? }`. They do not throw for an expected refusal. See [all methods](/reference/administration) and [all codes](/reference/codes).

## Create a role

<<< @/snippets/admin.ts#role{ts}

## Add a user

<<< @/snippets/admin.ts#user{ts}

Without `roleId`, the user gets the default role, if you have one. Create a default role with `isDefault: true`.

Call `ensureDefaultRole` at every sign-in. It gives the default role when that is still pending, and never a second time.

<<< @/snippets/admin.ts#sign-in{ts}

## Give one permission for a short time

<<< @/snippets/admin.ts#grant{ts}

## Change a role

Two people can edit the same role at the same time. Send the `version` that you loaded. When somebody saved first, you get `VERSION_CONFLICT` and nothing changes.

<<< @/snippets/admin.ts#update{ts}

## Open a feature

<<< @/snippets/admin.ts#gate{ts}

A person who is not a System Admin cannot open a feature that would give access to themselves.

## Suspend a user

`suspendUser` stops every new check for that person. It does not end their session in your sign-in system, so do that too. The result lists the access that this person gave to others, for a review.

## The rules that always apply

- You can give only what you hold, and for no longer than you hold it.
- You cannot change your own access, and you cannot edit a role that you hold.
- Only a System Admin can give or take the system role.
- One permanent System Admin must remain.
- With `removalPolicy: 'strict'`, you can take away only what you hold.
- The owner keeps the system role until they hand over the ownership with `startOwnerTransfer`, and the other person accepts with `acceptOwnerTransfer`.

All of these run inside the same database change as the write. Two changes at the same moment cannot get around them.

## Read the audit log

Each change writes one entry in the same database change: who, what, when, before, after and the reason. There is no method to edit or delete an entry.

<<< @/snippets/admin.ts#audit{ts}
