# Several customers in one app

Does your app serve many companies? Then each one needs its own users and roles, and must not see the others. Propylon calls such a customer a **tenant**.

If your app is for one organization, skip this page.

## Who is who

| Group | Who they are | In the example |
|---|---|---|
| **The platform** | Your own team, which runs the app | Olga, the administrator, and Sam from support |
| **A tenant** | One customer, with its own users, roles, features and audit log | The company Acme, where Ada is the administrator |

The two are separate. Olga can create Acme, but cannot read Acme's invoices.

## Step 1: Set up the platform

Set `tenancy: 'multi'`. This makes Olga the first administrator of your own team:

<<< @/snippets/tenants.ts#setup{ts}

## Step 2: Create a customer

<<< @/snippets/tenants.ts#create{ts}

This creates Acme, its administrator Ada, and a role "Clerk" for new users.

## Step 3: Let the customer use a feature

Acme can use invoices only when three switches are on:

| Switch | Who sets it | What it means |
|---|---|---|
| 1. Release | Your team | The feature is ready for customers |
| 2. Entitlement | Your team | This customer has paid for it, or has a trial |
| 3. Tenant setting | The customer | The customer wants to use it |

**1. Release.** This is already done: the catalog says `defaultStatus: 'on'`.

**2. Entitlement.** Olga gives the feature to Acme. `origin` is your own note. For a trial, add a `period`.

<<< @/snippets/tenants.ts#entitle{ts}

**3. Tenant setting.** Ada switches the feature on for Acme. The tenant ID now comes first in every method:

<<< @/snippets/tenants.ts#parse{ts}

<<< @/snippets/tenants.ts#switch-on{ts}

::: tip You can skip the third switch
Set `defaultTenantStatus: 'on'` for a feature in the catalog.
:::

::: details Try a feature with a few customers first
Call `rbac.platform.updatePlatformFeature` with the status `internal`, and name the customers in `previewTenants`.
:::

## Step 4: Check

It is the same question, with the tenant in front:

<<< @/snippets/tenants.ts#check{ts}

In a web app, a [guard](/guide/http#if-you-have-several-customers) does this for you.

## Invite people

Ada invites Ben to Acme:

<<< @/snippets/tenants.ts#invite{ts}

Send the `secret` to Ben, for example in an email link. You see it only this once. Do not write it to a log. It is valid for 7 days.

When Ben has opened the link and signed in, call this:

<<< @/snippets/tenants.ts#accept{ts}

::: warning Use a name that your sign-in has proven
`verifiedSignInName` must come from your sign-in, not from the request. Otherwise somebody who finds the link could say that they are Ben.
:::

## Let your support team help

Your team can look into a customer's account only when the customer agrees.

**1.** Olga adds Sam to your team, with the role "Support" from step 1:

<<< @/snippets/tenants.ts#support-staff{ts}

**2.** Sam asks for one hour of access, with the permissions of Acme's role "Clerk":

<<< @/snippets/tenants.ts#support-request{ts}

**3.** Ada approves it:

<<< @/snippets/tenants.ts#support-approve{ts}

Now Sam can do what a Clerk of Acme can do, for one hour.

- A session lasts 8 hours at most, and it can never have the System Admin role.
- Sam can look at users and roles if the role allows it, but cannot change them.
- Ada can end the session at any time with `supportSessions.end`.
- With `supportAccess: 'notify'`, a session starts without an approval. You must then tell the people that the result lists in `notify`.

## Stop a customer or a person

- `rbac.platform.setTenantStatus` stops all access of a customer. You can undo `suspended`, but not `closed`. Neither deletes data.
- `rbac.platform.suspendAccount` blocks one person in every tenant.

If a customer has no administrator left who can sign in, `rbac.platform.recoverTenantAdmin` appoints a new one. Two different members of your team must agree to it. Take the ID of the second person from their own signed-in request.
