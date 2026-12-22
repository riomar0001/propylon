# Administration methods

The column "Needs" shows the permission of the actor. Every action also needs `view` of the same feature. The [rules that always apply](/guide/administration#the-rules-that-always-apply) come on top.

In your editor, each method shows the types of its input and its result.

## `rbac.admin`

The first argument is the actor. In a multi-tenant app, the tenant ID comes before it.

| Method | Purpose | Needs |
|---|---|---|
| `myAccess` | The access of the actor, for the user interface | Signed in |
| `ensureDefaultRole` | Gives the default role when it is pending | Signed in |
| `listFeatures` | Lists features and their state | `features`: view |
| `setFeatureStatus` | Opens or closes a feature | `features`: edit |
| `listRoles` | Lists all roles | `roles`: view |
| `getRole` | Reads one role | `roles`: view |
| `createRole` | Creates a role | `roles`: create |
| `updateRole` | Changes a role | `roles`: edit |
| `deleteRole` | Deletes a role that nobody holds | `roles`: delete |
| `assignRole` | Gives a role to a user | `user-roles`: create |
| `changeAssignmentPeriod` | Changes when a role starts or ends | `user-roles`: edit |
| `revokeRole` | Takes a role away | `user-roles`: delete |
| `grantPermission` | Gives one permission to a user | `user-grants`: create |
| `revokeGrant` | Takes one permission away | `user-grants`: delete |
| `createUser` | Adds a user | `users`: create |
| `suspendUser` | Stops all access of a user | `users`: edit |
| `reactivateUser` | Gives a user their access back | `users`: edit |
| `startOwnerTransfer` | Offers the ownership to a user | The owner |
| `acceptOwnerTransfer` | Accepts the ownership | The named person |
| `readAuditLog` | Reads the audit log | `audit-log`: view |

An actor is a user ID, or the `actor` of a [job](/guide/jobs).

## `rbac.platform`

Only with `tenancy: 'multi'`. The actor is a member of the platform team.

| Method | Purpose | Needs |
|---|---|---|
| `createTenant` | Creates a tenant with its first administrator | `tenants`: create |
| `setTenantStatus` | Suspends, closes or reopens a tenant | `tenants`: edit |
| `recoverTenantAdmin` | Gives a tenant a new administrator | `tenants`: edit, two people |
| `listEntitlements` | Lists the entitlements of a tenant | `entitlements`: view |
| `grantEntitlement` | Gives a feature to a tenant | `entitlements`: create |
| `revokeEntitlement` | Takes a feature from a tenant | `entitlements`: delete |
| `listPlatformFeatures` | Lists the platform state of each feature | `platform-features`: view |
| `updatePlatformFeature` | Changes the state or the preview tenants | `platform-features`: edit |
| `requestSupportSession` | Asks for access to a tenant | `support-access`: create |
| `endSupportSession` | Ends a support session | `support-access`: create |
| `suspendAccount` | Suspends a person in all tenants | `users`: edit |
| `reactivateAccount` | Ends that suspension | `users`: edit |

A closed tenant cannot open again.

`rbac.platform.admin` has the methods of the first table for the platform team itself. `rbac.platform.checkOperation` checks one of the operations above.

## Members of a tenant

Only with `tenancy: 'multi'`. The first argument is the tenant ID.

| Method | Purpose | Needs |
|---|---|---|
| `invitations.create` | Invites a person | `users`: create, and `user-roles`: create with a role |
| `invitations.revoke` | Takes an invitation back | `users`: create |
| `invitations.accept` | Joins the tenant | The secret and a proven sign-in name |
| `supportSessions.list` | Lists support sessions | Tenant Admin |
| `supportSessions.approve` | Starts a session that waits | Tenant Admin |
| `supportSessions.end` | Ends or refuses a session | Tenant Admin |
| `leaveTenant` | Leaves the tenant | Signed in |

## `propylon/setup`

These functions skip the guards. Call them only from scripts that operators start.

| Function | Purpose |
|---|---|
| `seed` | Creates the missing features and starter roles. Safe at each deployment |
| `bootstrapAdmin` | Makes the first System Admin and the owner |
| `recoverAdmin` | Restores an administrator when none can sign in |

They throw `RbacSetupError` when they cannot finish.
