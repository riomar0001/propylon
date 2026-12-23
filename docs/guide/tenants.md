---
title: 'Multi-tenant access control in Node.js'
description: 'Give each customer separate users, roles and features in one Node.js app. Covers tenant isolation, invitations and support sessions.'
---

# Several customers in one app

A **tenant** is a customer organization with its own users, roles and access rules. In a multi-tenant app, each request runs in the context of one tenant.

If your app is for one organization, skip this page.

## Who is who

| Group | Who they are | In the example |
|---|---|---|
| **The platform** | Your own team, which runs the app | A platform administrator and a support agent |
| **A tenant** | One customer, with its own users, roles, features and audit log | A customer organization and its tenant administrator |

The two are separate. A platform administrator can create a tenant without gaining access to its invoices.

## Step 1: Set up the platform

Set `tenancy: 'multi'`. This creates the first platform administrator.

<<< @/snippets/tenants.ts#setup{ts} [tenants.ts]

## Step 2: Create a customer

<<< @/snippets/tenants.ts#create{ts} [tenants.ts]

This creates the tenant, its administrator and a default Clerk role for new users.

## Step 3: Let the customer use a feature

Acme can use invoices only when three switches are on:

| Switch | Who sets it | What it means |
|---|---|---|
| 1. Release | Your team | The feature is ready for customers |
| 2. Entitlement | Your team | This customer has paid for it, or has a trial |
| 3. Tenant setting | The customer | The customer wants to use it |

**1. Release.** This is already done: the catalog says `defaultStatus: 'on'`.

**2. Entitlement.** The platform administrator enables the feature for this tenant. `origin` is your own note. For a trial, add a `period`.

<<< @/snippets/tenants.ts#entitle{ts} [tenants.ts]

**3. Tenant setting.** The tenant administrator switches on the feature. The tenant ID now comes first in every method:

<<< @/snippets/tenants.ts#parse{ts} [tenants.ts]

<<< @/snippets/tenants.ts#switch-on{ts} [tenants.ts]

::: tip You can skip the third switch
Set `defaultTenantStatus: 'on'` for a feature in the catalog.
:::

::: details Try a feature with a few customers first
Call `rbac.platform.updatePlatformFeature` with the status `internal`, and name the customers in `previewTenants`.
:::

## Step 4: Check

It is the same question, with the tenant in front:

<<< @/snippets/tenants.ts#check{ts} [tenants.ts]

In a web app, a [guard](/guide/http#if-you-have-several-customers) does this for you.

## Invite people

The tenant administrator invites a new member.

<<< @/snippets/tenants.ts#invite{ts} [tenants.ts]

Send the `secret` to the invitee, for example in an email link. You see it only this once. Do not write it to a log. It is valid for 7 days.

After the invitee opens the link and signs in, accept the invitation.

<<< @/snippets/tenants.ts#accept{ts} [tenants.ts]

::: warning Use a name that your sign-in has proven
`verifiedSignInName` must come from your sign-in, not from the request. Otherwise somebody who finds the link could impersonate the invitee.
:::

## Let your support team help

Your team can look into a customer's account only when the customer agrees.

**1.** The platform administrator adds a support agent, with the role "Support" from step 1:

<<< @/snippets/tenants.ts#support-staff{ts} [tenants.ts]

**2.** The support agent asks for one hour of access, with the permissions of Acme's role "Clerk":

<<< @/snippets/tenants.ts#support-request{ts} [tenants.ts]

**3.** The tenant administrator approves the request.

<<< @/snippets/tenants.ts#support-approve{ts} [tenants.ts]

The support agent now has the tenant’s Clerk permissions for one hour.

- A session lasts 8 hours at most, and it can never have the System Admin role.
- The support agent can look at users and roles if the role allows it, but cannot change them.
- The tenant administrator can end the session at any time with `supportSessions.end`.
- With `supportAccess: 'notify'`, a session starts without an approval. You must then tell the people that the result lists in `notify`.

## Stop a customer or a person

- `rbac.platform.setTenantStatus` stops all access of a customer. You can undo `suspended`, but not `closed`. Neither deletes data.
- `rbac.platform.suspendAccount` blocks one person in every tenant.

If a customer has no administrator left who can sign in, `rbac.platform.recoverTenantAdmin` appoints a new one. Two different members of your team must agree to it. Take the ID of the second person from their own signed-in request.
