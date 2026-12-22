# Manage users and roles

Everything that changes access goes through `rbac.admin`. This page shows the common tasks. The examples continue the [first check](/guide/getting-started): Ada is the System Admin.

## How every method works

The first argument is always the person who makes the change. In your app, that is the signed-in user. Propylon checks whether this person may do it.

The result tells you what happened:

```ts
const result = await rbac.admin.createRole(userId, input);

if (result.ok) {
  // result.data is the new role
} else {
  // result.code is the reason, such as 'MISSING_PERMISSIONS'
}
```

So a refused change is not an exception. [Result codes](/reference/codes) lists the reasons, and [Administration methods](/reference/administration) lists every method.

## Create a role

<<< @/snippets/admin.ts#role{ts}

A role can hold only permissions that an operation in your app really uses. This keeps switches without an effect out of your admin page.

## Add a user

<<< @/snippets/admin.ts#user{ts}

- `userId` is the ID that your sign-in uses for this person.
- `signInName` is the name that people know, such as an email address.
- `roleId` is optional.

To give another role to somebody who already has an account, use `assignRole`.

## Give new users a role automatically

Mark one role as the default role:

<<< @/snippets/admin.ts#default-role{ts}

From now on, a user that you add without a `roleId` gets this role. For users who were there before the default role, call this each time somebody signs in:

<<< @/snippets/admin.ts#sign-in{ts}

It gives the role once. If you later take the role away from a person, it does not come back.

## Make an exception for one person

Ben is an auditor and can only view invoices. This week, Ben also has to edit them:

<<< @/snippets/admin.ts#grant{ts}

After a week the permission ends by itself. The reason is required, so that everybody can later see why the exception was made.

## Take access away

<<< @/snippets/admin.ts#remove{ts}

`revokeRole` takes one role away. `suspendUser` blocks the person completely, and `reactivateUser` undoes that.

- **Also end the person's session in your sign-in.** Propylon says no to every new check, but it does not know your sessions.
- **Look at `givenAccess` in the result.** It lists the access that this person gave to others. That access stays, so you may want to review it.

## When two people edit the same thing

Ada and Carla open the same role. Carla saves first. If Ada saves now, Carla's change must not be lost without anybody noticing.

That is why each role has a `version`. Send back the version that you loaded:

<<< @/snippets/admin.ts#update{ts}

If somebody saved in the meantime, you get `VERSION_CONFLICT` and nothing changes. Load the role again and show the new content.

`permissions` replaces the whole list. Always send all permissions that the role should have, not only the new ones.

## Switch a feature on

<<< @/snippets/admin.ts#feature{ts}

A person who is not a System Admin cannot switch on a feature that they would get access to themselves.

## See who did what

Propylon writes down every change: who made it, when, what it was before and after, and the reason. Nobody can edit or delete an entry through the library.

<<< @/snippets/admin.ts#audit{ts}

The newest entry comes first:

```txt
2026-12-22T20:56:38.063Z ada suspend_user Left the company
2026-12-22T20:56:38.061Z ada revoke_role null
2026-12-22T20:56:38.057Z ada grant_permission Covers for Carla during the holidays
```

To read the next page, pass on `nextBeforeSequence`:

<<< @/snippets/admin.ts#audit-next{ts}

## The rules that always apply

These rules hold for everybody, whatever your code does:

| Rule | Why |
|---|---|
| You can give only permissions that you have, and not for longer than you have them | Nobody can create more power than they were given |
| You cannot change your own access, or edit a role that you have | Nobody can promote themselves |
| You can take away only permissions that you have | A junior manager cannot strip a senior one. `removalPolicy: 'open'` switches this rule off |
| Only a System Admin can make or remove a System Admin | |
| At least one System Admin without an end date must remain | You cannot lock yourselves out |
| Nobody can suspend the owner or take their System Admin role | See below |

They also hold when two changes happen at the same moment.

## The owner

The first administrator is also the **owner**. Other System Admins cannot remove the owner, so a stolen administrator account cannot take over your app.

To hand over the ownership, the owner calls `startOwnerTransfer` with the ID of the new person. That person then calls `acceptOwnerTransfer`. You can change how strongly the owner is protected with [`ownerPolicy`](/reference/configuration#owner-policies).
