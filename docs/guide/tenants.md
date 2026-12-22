# Several customers in one app

Your app may serve many companies at once. Each one has its own users and roles, and must never see anything of another company. Propylon calls such a customer a **tenant**.

If you have only one organization, you do not need this page.

## Who is who

There are two groups of people, and they are completely separate:

| Group | Who they are | In the example |
|---|---|---|
| **The platform** | Your own team, which runs the app | Olga, the administrator, and Sam from support |
| **A tenant** | One customer, with its own users, roles, features and audit log | The company Acme, where Ada is the administrator |

A role on the platform gives no access inside a tenant. Olga can create Acme, but cannot read Acme's invoices.

## Step 1: Set up the platform

Set `tenancy: 'multi'`. `seed` and `bootstrapAdmin` now prepare your own team, so Olga becomes the first platform administrator.

<<< @/snippets/tenants.ts#setup{ts}

The role "Support" is for Sam. You will need it [further down](#let-your-support-team-help).

## Step 2: Create a customer

<<< @/snippets/tenants.ts#create{ts}

This creates Acme, its first administrator Ada, and a role "Clerk" that new users of Acme get automatically.

## Step 3: Let the customer use a feature

You sell plans, so not every customer may use every feature. For Acme to use invoices, three switches must be on:

| Switch | Who sets it | What it means |
|---|---|---|
| 1. Release | Your team | The feature is ready for customers |
| 2. Entitlement | Your team | This customer has paid for it, or has a trial |
| 3. Tenant setting | The customer | The customer wants to use it |

**Release.** `defaultStatus: 'on'` in the catalog has already released invoices. Later, you change it with `rbac.platform.updatePlatformFeature`. To test a feature with a few customers first, set it to `internal` and name them in `previewTenants`.

**Entitlement.** Olga gives Acme the feature. `origin` is your own note on where it comes from. With a `period`, a trial ends by itself.

<<< @/snippets/tenants.ts#entitle{ts}

**Tenant setting.** Ada switches the feature on for Acme. Each method now needs to know the tenant, so its ID comes first:

<<< @/snippets/tenants.ts#parse{ts}

<<< @/snippets/tenants.ts#switch-on{ts}

`parseTenantId` checks the text and gives you a tenant ID. TypeScript does not accept a plain string in its place, so you cannot mix up a tenant ID and a user ID.

::: tip You can skip the third switch
Set `defaultTenantStatus: 'on'` for a feature in the catalog. Then it works for each customer as soon as they are entitled to it.
:::

## Step 4: Check

It is the same question as before, with the tenant in front:

<<< @/snippets/tenants.ts#check{ts}

In a web app, a [guard](/guide/http#if-you-have-several-customers) does this for you. It takes the tenant from the address of the request.

Somebody who asks about a tenant that they do not belong to gets the same answer as for a tenant that does not exist. So nobody can find out who your customers are.

## Invite people

Ada invites Ben to Acme:

<<< @/snippets/tenants.ts#invite{ts}

Send the `secret` to Ben, for example as a link in an email. Propylon shows it only this once and stores just a hash, so do not write it to a log. An invitation is valid for 7 days unless you set `expiresAt`.

When Ben opens the link and has signed in, accept the invitation:

<<< @/snippets/tenants.ts#accept{ts}

::: warning Use a name that your sign-in has proven
`verifiedSignInName` must come from your sign-in, not from the request. Otherwise somebody who finds the link could say that they are Ben.
:::

## Let your support team help

Sometimes your team must look into a customer's account. They cannot do that in secret: they ask, and the customer agrees.

First, Olga adds Sam to the platform team with the role "Support":

<<< @/snippets/tenants.ts#support-staff{ts}

Sam asks for one hour of access to Acme, with the permissions of Acme's role "Clerk":

<<< @/snippets/tenants.ts#support-request{ts}

Ada approves it:

<<< @/snippets/tenants.ts#support-approve{ts}

Now Sam can do what a Clerk of Acme can do, for one hour.

- A session lasts 8 hours at most, and it can never have the System Admin role.
- Sam can look at users and roles if the role allows it, but cannot change them.
- Ada can end the session at any time with `supportSessions.end`.
- With `supportAccess: 'notify'`, a session starts without an approval. You must then tell the people that the result lists in `notify`.

## Stop a customer or a person

- `rbac.platform.setTenantStatus` suspends a customer. All access stops, and you can undo it. The status `closed` cannot be undone. It stops access, but it does not delete any data.
- `rbac.platform.suspendAccount` blocks one person in every tenant.

If a customer has no administrator left who can sign in, `rbac.platform.recoverTenantAdmin` appoints a new one. Two different members of your team must agree to it. Take the ID of the second person from their own signed-in request.
