---
title: 'How access decisions work'
description: 'See how feature gates and role permissions decide an operation. Covers reusable policies, access that expires and explaining a denial.'
---

# How access decisions work

A route should ask one question that matches its purpose. For example, `listInvoices` checks whether the current account can read invoices. `editInvoice` also requires permission to change them. The server decides which operation applies before it loads or changes invoice data.

## Define a reusable policy

The guides after the quick start use a larger set of operations. Save the following as **`rules.ts`**. It defines the policy without connecting to a database or creating users. The JavaScript version is identical apart from the filename.

<<< @/snippets/rules.ts [rules.ts]

In this example, invoices are available immediately. Reports begin in an internal preview. The export operation always requires invoice viewing and can request an additional permission for reports. See [conditional permissions](/guide/http#ask-for-an-extra-permission) for the matching handler.

## Choose the access class

| `access` | When the request can continue | Example |
|---|---|---|
| `public` | No identity is needed. The guard skips identity resolution. | A health check |
| `signed-in` | The ID belongs to an active user in this scope. | Reading your own profile |
| `permission` | Every required action is available to this user. | Editing an invoice |
| `system-admin` | The active account holds the built-in administrator role in this scope. | Clearing an application cache |

The `createRole` route only asks for sign-in because `rbac.admin.createRole` performs a second, mandatory authorization check inside the write. A route that writes directly to your own database must declare the permissions it needs.

## Read the result

```ts [invoices.ts]
const result = await rbac.checkOperation(userId, 'editInvoice');
if (!result.allowed) {
  console.log(result.code, result.missing);
  return new Response(result.code, { status: result.httpStatus });
}
```

For a viewer who already has `view`, the missing set is `{ invoices: ['edit'] }`. Treat `missing` as optional. Propylon may omit details for unavailable tenant features. A missing identity produces `UNAUTHENTICATED`. A suspended account produces `ACCOUNT_SUSPENDED`. An unexpected storage failure produces `INTERNAL_ERROR` and the protected operation must stop.

Use `assertAllowed` when the surrounding handler already catches [typed denials](/reference/decisions). It resolves on success and throws `RbacDeniedError` on denial.

## A feature has three states

The state is the feature gate. Propylon checks it together with the user’s permissions, so a role alone never opens a closed feature.

| State | Result for a permission check |
|---|---|
| `on` | Active users can use the actions their roles or grants supply. |
| `internal` | Only System Admins can use supported actions. |
| `off` | Everyone is blocked, including System Admins. |

Switching a feature off preserves role assignments. Switching it on restores access from sources that are still active. With [multiple tenants](/guide/tenants), the platform release, entitlement and tenant setting also determine availability.

## A feature can require another feature

Some features make no sense alone. A report about invoices needs invoices. List what a feature needs in `requires`:

<<< @/snippets/prerequisites.ts#catalog{ts} [rules.ts]

Reports is now never more open than Invoices and Customers, whatever its own state says:

| Invoices | Customers | Reports | Who can use Reports |
|---|---|---|---|
| `on` | `on` | `on` | Everyone with the permission |
| `on` | `internal` | `on` | System Admins only |
| `off` | `on` | `on` | Nobody |

Closing Invoices closes Reports in the same moment. The saved state of Reports stays `on`, so Reports returns when Invoices opens again. Requirements can form a chain: if Exports requires Reports, closing Invoices closes Exports too.

An administrator cannot open a feature further than the features it requires. `setFeatureStatus` answers `PREREQUISITE_REQUIRED` with status 409, and `details.requires` lists what to open first:

<<< @/snippets/prerequisites.ts#open{ts} [admin.ts]

To show this in an admin page, read `requires` and `blockedBy` from [`listFeatures`](/reference/administration). `blockedBy` contains the required features that are not `on` now.

With [several customers](/guide/tenants), the required feature must be open for the same customer. Its release, its entitlement and its tenant setting all count.

You can add `requires` to a feature that is already in use. No migration is needed, and the next deployment applies it. Check the state of the required feature first, because closing it now also closes the feature that needs it.

`requires` connects features, not permissions. A user who can view Reports does not need permission to view Invoices. If an operation needs both, list both in its `require`.

## Access can end by itself

An assignment or grant can include a `period`. Supply an ISO timestamp with a time zone so every server interprets the boundary the same way.

```ts [grant.ts]
const period = {
  startsAt: '2030-07-01T00:00:00Z',
  endsAt: '2030-07-15T00:00:00Z',
};
```

Access starts at the first instant and stops exactly at the second. Omit the start for immediate access or the end for an ongoing assignment. Other active sources can still supply the same permission. A cached assignment is checked against the current time on each decision.

## Find out why

A 403 alone cannot tell you whether a feature is off or a role is missing. For an internal diagnostic, ask `explain`. In production, use the authenticated System Admin’s ID for `requestedBy`. The subject is the account whose denial you are investigating.

This example assumes the policy above and an active `user-1` with no assignments or grants. Use the [setup guide](/guide/setup) to create the store and administrator first.

<<< @/snippets/jobs.ts#explain{ts} [explain.ts]

```txt [Output]
invoices:view { granted: false, featureState: 'on', sources: [] }
invoices:edit { granted: false, featureState: 'on', sources: [] }
```

Both actions are available in the feature, but neither has a source. Check the user’s [role assignments](/guide/administration) before changing the feature. Keep explanations in operator tools because they can reveal other roles and access history.
