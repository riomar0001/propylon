# Many tenants

With `tenancy: 'multi'`, one app serves many customers. Each tenant has its own users, roles, features and audit log. Above them is the **platform**: the team that runs the service.

A platform role gives nothing inside a tenant, and a tenant role gives nothing on the platform.

## Set up the platform

`seed` and `bootstrapAdmin` now set up the platform team.

<<< @/snippets/tenants.ts#setup{ts}

## Create a tenant

<<< @/snippets/tenants.ts#create{ts}

`createTenant` makes the tenant, its starter roles and its first Tenant Admin in one change.

## When a feature is open

A product feature is open in a tenant only when all three parts say so:

1. **The platform** has released it. `on` means every tenant, and `internal` means only the preview tenants.
2. **The tenant is entitled to it**, through a plan, a trial or a contract. An entitlement can have an end.
3. **The tenant** has turned it on. Here, `internal` means only Tenant Admins.

Until the tenant chooses, its state is the `defaultTenantStatus` of the feature, which is `off` unless you set it.

<<< @/snippets/tenants.ts#tenant-gate{ts}

Core features are always open and need no entitlement. Every feature is closed while the tenant is suspended or closed.

## Check inside a tenant

The tenant ID is the first argument of every method. It has its own type, so you cannot pass a raw string.

<<< @/snippets/tenants.ts#check{ts}

Take the tenant from the address, a header or the session, and parse it once for each request with `parseTenantId`. A [guard](/guide/http#many-tenants) does this for you.

## Support access

Staff cannot look into a tenant by default. They ask for a support session, and a Tenant Admin approves it.

<<< @/snippets/tenants.ts#support{ts}

- A session gives the permissions of one tenant role. It cannot use the system role.
- It lasts 8 hours at most.
- For access control itself, such as users and roles, a session gives only `view`.
- It ends at once when the staff member is suspended.
- With `supportAccess: 'notify'`, the session starts without an approval. Then you must tell the people in `notify`.

## Invitations

<<< @/snippets/tenants.ts#invite{ts}

`create` returns the secret one time, and the store keeps only its hash. Send it to the invited person and do not log it. `verifiedSignInName` must be a name that your sign-in has proven.

## When a tenant loses its administrators

`platform.suspendAccount` can suspend the last administrator of a tenant. `platform.recoverTenantAdmin` gives a tenant a new one. It needs two different staff members: take the second one from their own signed-in request.
