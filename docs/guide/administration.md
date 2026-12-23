# Manage users and roles

Use `rbac.admin` to add people, create roles and take access away.

The first argument is always **the person who makes the change**. Here, `admin-1` is the administrator’s user ID and `user-1` is the account being managed. Propylon checks whether this person may do it.

Every method returns a result:

```ts
const result = await rbac.admin.createRole('admin-1', input);

if (result.ok) {
  // It worked. See result.data
} else {
  // It was refused. See result.code
}
```

## Create a role

<<< @/snippets/admin.ts#role{ts}

A role can hold only permissions that one of your operations uses.

## Add a user

<<< @/snippets/admin.ts#user{ts}

- `userId` is the ID from your sign-in.
- `signInName` is a name such as an email address.

If the person already has an account, use `assignRole` in place of `createUser`.

## Give new users a role automatically

Create the role with `isDefault: true`:

<<< @/snippets/admin.ts#default-role{ts}

A new user without a `roleId` now gets this role.

To choose another default role later, call `updateRole` with `isDefault: true` for that role. Only one role can be the default.

::: info `starterRoles` is only a first setup
The roles that you pass to `seed` are created when they are missing. `seed` never changes a role that exists, so it keeps the choices of your administrators. If you delete a starter role, also remove it from `starterRoles`. Otherwise the next `seed` creates it again.
:::

For existing accounts, call `ensureDefaultRole` at sign-in. It applies a pending default role once.

<<< @/snippets/admin.ts#sign-in{ts}

## Give one extra permission

A user who normally only views invoices needs to edit them for one week.

<<< @/snippets/admin.ts#grant{ts}

After a week, the permission ends by itself. You must give a reason.

## Take access away

<<< @/snippets/admin.ts#remove{ts}

- `revokeRole` takes one role away.
- `suspendUser` blocks the person. `reactivateUser` ends the block.

Also end the person's session in your own sign-in. Propylon does not know your sessions.

The result has a list `givenAccess`. It shows the access that this person gave to others. That access stays, so check it.

## When two people edit the same thing

Two administrators open the same role. If one saves first, the other must reload the role before saving to avoid overwriting that change.

So each role has a `version`. Send back the version that you loaded:

<<< @/snippets/admin.ts#update{ts}

If somebody else saved first, you get `VERSION_CONFLICT` and nothing changes.

`permissions` replaces the whole list. Always send all of them.

## Switch a feature on or off

<<< @/snippets/admin.ts#feature{ts}

`status` can be `on`, `internal` or `off`. See [the three states](/guide/decisions#a-feature-has-three-states).

## See who did what

Read the [audit log](/guide/audit-logs) to see successful changes to access.

<<< @/snippets/admin.ts#audit{ts}

The newest entry comes first:

```txt
2026-12-22T20:56:38.063Z admin-1 suspend_user Left the company
2026-12-22T20:56:38.061Z admin-1 revoke_role null
```

::: details Read the next page
Pass on `nextBeforeSequence`:

<<< @/snippets/admin.ts#audit-next{ts}
:::

## The rules that always apply

- You can give only permissions that you have, and not for longer than you have them.
- You can take away only permissions that you have.
- You cannot change your own access.
- You cannot edit a role that you have.
- If you are not a System Admin, you cannot switch on a feature that would give access to yourself.
- Only a System Admin can make or remove a System Admin.
- One System Admin without an end date always stays.

## The owner

The first administrator is the **owner**. Nobody can suspend the owner or take their System Admin role.

To choose a new owner, the owner calls `startOwnerTransfer`. The new owner then calls `acceptOwnerTransfer`.

You can change this protection with [`ownerPolicy`](/reference/configuration#owner-policies).
