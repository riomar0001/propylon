---
title: 'Administration API reference'
description: 'Every rbac.admin and rbac.platform method, with the arguments it takes and the permission the caller needs.'
---

# Administration methods

This page lists every method that reads or changes access. For examples, see [Manage users and roles](/guide/administration).

**How to read the tables**

- The first argument is always the person who acts. The column "You pass" shows the second argument.
- A `?` marks a field that you can leave out. Most methods that change something also accept a `reason`, which goes to the audit log.
- "Permission" is what the person who acts must have. `roles:create` means: `create` on the feature `roles`. They always need `view` on it too.

With [several customers](/guide/tenants), the tenant ID comes first: `rbac.admin.createRole(tenantId, userId, input)`.

## Roles

| `rbac.admin` | What it does | You pass | Permission |
|---|---|---|---|
| `listRoles` | Lists all roles | | `roles:view` |
| `getRole` | Reads one role | `roleId` | `roles:view` |
| `createRole` | Creates a role | `name`, `permissions`, `description?`, `isDefault?` | `roles:create` |
| `updateRole` | Changes a role. `permissions` replaces the whole set | `roleId`, `expectedVersion`, `permissions`, `name?`, `description?`, `isDefault?`, `removeUnused?` | `roles:edit` |
| `deleteRole` | Deletes a role that nobody has | `roleId` | `roles:delete` |

## Who has which role

| `rbac.admin` | What it does | You pass | Permission |
|---|---|---|---|
| `assignRole` | Gives a role to a user | `userId`, `roleId`, `period?` | `user-roles:create` |
| `changeAssignmentPeriod` | Changes when it starts or ends | `userId`, `roleId`, `period` | `user-roles:edit` |
| `revokeRole` | Takes the role away | `userId`, `roleId` | `user-roles:delete` |
| `grantPermission` | Gives one permission to one user | `userId`, `feature`, `action`, `reason`, `period?` | `user-grants:create` |
| `revokeGrant` | Takes that permission away | `grantId` | `user-grants:delete` |

A `period` is `{ startsAt?, endsAt? }`. See [Access that ends](/guide/decisions#access-can-end-by-itself).

## Users

| `rbac.admin` | What it does | You pass | Permission |
|---|---|---|---|
| `createUser` | Adds a user | `userId`, `signInName`, `roleId?`, `period?` | `users:create` |
| `suspendUser` | Blocks a user | `userId` | `users:edit` |
| `reactivateUser` | Ends the block | `userId` | `users:edit` |
| `startOwnerTransfer` | Offers the ownership to somebody | `userId` | Only the owner |
| `acceptOwnerTransfer` | Accepts it | | Only that person |

## Features and audit log

| `rbac.admin` | What it does | You pass | Permission |
|---|---|---|---|
| `listFeatures` | Lists all features, their state, and what they require or wait for | | `features:view` |
| `setFeatureStatus` | Sets a feature to `on`, `internal` or `off` | `key`, `status`, `expectedVersion` | `features:edit` |
| `readAuditLog` | [Reads the audit log](/guide/audit-logs), newest first. At most 200 at once | `actorId?`, `operation?`, `targetId?`, `limit?`, `beforeSequence?` | `audit-log:view` |

## For every signed-in user

These need no permission, because they are only about the person who asks.

| `rbac.admin` | What it does |
|---|---|
| `myAccess` | Returns the permissions and roles of this person, for [your web page](/guide/client) |
| `ensureDefaultRole` | Gives the default role if the person should have it but does not yet |

## Your platform team

These exist only with several customers. The person who acts is a member of your own team.

| `rbac.platform` | What it does | You pass | Permission |
|---|---|---|---|
| `createTenant` | Creates a customer and its first administrator | `tenantId`, `name`, `admin`, `starterRoles?` | `tenants:create` |
| `setTenantStatus` | Suspends, reopens or closes a customer. Closing is final | `tenantId`, `status` | `tenants:edit` |
| `recoverTenantAdmin` | Appoints a new administrator. The third argument is a second member of your team | `tenantId`, `userId`, `reason`, `signInName?` | `tenants:edit`, both people |
| `listEntitlements` | Lists which features a customer may use | `tenantId` | `entitlements:view` |
| `grantEntitlement` | Lets a customer use a feature | `tenantId`, `feature`, `origin`, `period?` | `entitlements:create` |
| `revokeEntitlement` | Ends that | `tenantId`, `entitlementId` | `entitlements:delete` |
| `listPlatformFeatures` | Lists the release state of each feature | | `platform-features:view` |
| `updatePlatformFeature` | Releases or stops a feature for all customers | `key`, `expectedVersion`, `status?`, `previewTenants?`, `defaultTenantStatus?` | `platform-features:edit` |
| `requestSupportSession` | Asks for access to a customer | `tenantId`, `roleName`, `reason`, `endsAt` | `support-access:create` |
| `endSupportSession` | Ends that access | `tenantId`, `sessionId` | `support-access:create` |
| `suspendAccount` | Blocks a person in every tenant | `userId` | `users:edit` |
| `reactivateAccount` | Ends that block | `userId` | `users:edit` |

`rbac.platform.admin` has the same methods as `rbac.admin`, but for your own team. Its methods for users need permissions on `platform-staff`, because `users` here means the people of all customers. `rbac.platform.checkOperation` checks a member of your team, for one of the methods in this table.

## Members of a customer

These also exist only with several customers. The tenant ID comes first.

| `rbac` | What it does | You pass | Who may do it |
|---|---|---|---|
| `invitations.create` | Invites a person | `signInName`, `roleId?`, `period?`, `expiresAt?` | `users:create`. With a `roleId`, also `user-roles:create` |
| `invitations.revoke` | Takes the invitation back | `invitationId` | `users:create` |
| `invitations.accept` | Lets the invited person join. It has no person who acts | `secret`, `userId`, `verifiedSignInName` | Whoever has the secret |
| `supportSessions.list` | Lists support sessions | | Administrator of the customer |
| `supportSessions.approve` | Allows a session | `sessionId` | Administrator of the customer |
| `supportSessions.end` | Refuses or ends a session | `sessionId` | Administrator of the customer |
| `leaveTenant` | Removes the person who calls it | | Every member |

## Setup scripts

The functions of `propylon/setup` do not check who calls them. Use them only in scripts that you start yourself. They throw `RbacSetupError` if they cannot finish.

| Function | What it does | When to run it |
|---|---|---|
| `seed` | Creates missing features and starter roles | At each deployment |
| `bootstrapAdmin` | Creates the first System Admin, who is also the owner | Once |
| `recoverAdmin` | Restores a System Admin | [When none can sign in](/guide/production#when-no-administrator-can-sign-in) |
