---
title: 'Manage users and roles'
description: 'Create users, edit roles, assign temporary access and handle simultaneous edits with the Propylon administration methods.'
---

# Manage users and roles

Use `rbac.admin` when someone changes access through your application. Each method checks the caller’s authority and records successful changes in the [audit log](/guide/audit-logs).

This walkthrough uses the [extended invoice policy](/guide/decisions#define-a-reusable-policy) and an initialized store with `admin-1` as the first administrator. Start with a fresh store for this example. The quick start already created `user-1`, whereas this walkthrough creates that account in step two.

## Identify the caller and the target

In `rbac.admin.createUser('admin-1', input)`, the first argument identifies the administrator making the request. The `userId` in `input` identifies the new account. In a real route, obtain the administrator ID from a verified session. For [multi-tenant administration](/guide/tenants), prepend the parsed tenant ID.

Check `result.ok` before using `result.data`. A refusal contains a `code` such as `ALREADY_EXISTS`. In a script, stop so later steps cannot accidentally use partial data. In an HTTP handler, [convert the failure to a public response](/guide/http#let-an-administrator-change-roles).

## Create a role

Start with a role that can read invoices. The role name is for administrators. Propylon generates an ID for assignments, so save the returned role or look it up with `listRoles`.

<<< @/snippets/admin.ts#role{ts} [admin.ts]

The operation registry determines which actions are supported. If your app never checks `invoices:edit`, add an operation that uses it before granting that action.

## Add a user

The application has already verified the account through its identity provider. Register that same ID in Propylon and assign the role explicitly.

<<< @/snippets/admin.ts#user{ts} [admin.ts]

If the account exists, call `assignRole` instead. Pass the target `userId` and the returned `roleId`. Add a `period` for temporary membership. An active user can hold several roles at once.

## Give one extra permission

A reviewer may need to edit invoices for one week while covering a shift. A grant lets you change this account alone while preserving everyone else’s read-only role.

<<< @/snippets/admin.ts#grant{ts} [admin.ts]

The grant requires a reason. Save its returned ID if you may need to call `revokeGrant` early. Once the grant expires, check whether another role still supplies the same action before assuming access ended.

## When two people edit the same thing

If the whole team needs edit access, change the role instead. Load it when opening the editor and submit the version you actually showed. The `permissions` field replaces the supported permission set, so include every action you intend to keep.

<<< @/snippets/admin.ts#update{ts} [admin.ts]

On `VERSION_CONFLICT`, reload the role, show the intervening changes, and let the administrator review the new values. Automatically resubmitting with the newest version can overwrite another edit. In this example the role now grants edit access even after the one-week grant expires.

## Switch a feature on or off

Reports start as `internal` in the extended policy. To release them, read the stored feature version and change the status. Users still need their own report permissions.

<<< @/snippets/admin.ts#feature{ts} [admin.ts]

Changing `defaultStatus` in source affects new records. Use `setFeatureStatus` for a feature already in storage. Read [feature states](/guide/decisions#a-feature-has-three-states) before using `off` during maintenance.

## Take access away

Revoking a role removes one source of access. Suspending a user blocks the account across this scope. The example performs both steps to show the distinction.

<<< @/snippets/admin.ts#remove{ts} [admin.ts]

End the user’s sessions in your identity system too. Inspect `givenAccess` on the result for access the user previously gave to others. Those assignments remain until reviewed and revoked separately. Reactivation restores the use of any permissions still in effect.

## Give new users a role automatically

A default role applies when `createUser` receives no explicit `roleId`. Set a default only when the permissions are appropriate for every new account.

<<< @/snippets/admin.ts#default-role{ts} [admin.ts]

Only one role can be the default. To switch it, call `updateRole` on the replacement with `isDefault: true`, the current version and its full permissions. Existing assignments remain. Editing a role’s permissions changes access for its current holders.

For a previously registered user with a pending default assignment, run this after verifying sign-in. Repeated calls do not keep granting the same role.

<<< @/snippets/admin.ts#sign-in{ts} [admin.ts]

## See who did what

An administrator with `audit-log:view` can inspect changes by account, actor or operation. Follow the [audit log walkthrough](/guide/audit-logs) to read the suspension above and load older entries.

## Administrative limits

- You cannot change your own access or edit a role you hold.
- Delegated access cannot outlast the administrator’s own authority. Under the default removal policy, the administrator must also hold permissions they remove.
- The built-in system role cannot be rewritten or deleted. A permanent System Admin must remain.
- The first administrator is the owner under the default policy. To transfer ownership, the current owner starts a transfer and the intended recipient accepts it.

See [owner policies](/reference/configuration#owner-policies) and the [method reference](/reference/administration) for the exact inputs and required permissions.
