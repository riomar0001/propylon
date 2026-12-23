---
title: 'Feature-gated RBAC: features, permissions and roles'
description: 'Learn what feature-gated role-based access control means, and how features, permissions, roles and operations work together in Propylon.'
---

# Features, permissions and roles

Imagine a billing team that needs to read invoices every day. A smaller group can delete duplicates. You want to change who belongs to each group without editing every endpoint.

Propylon lets your server describe each task once. Administrators can then change which users have the permissions those tasks require.

## What feature-gated RBAC means

Role-based access control (RBAC) answers one question: does this user have the permission? **Feature-gated RBAC** asks another question first: is this feature available? Propylon allows an operation only when both answers are yes.

| Invoices feature | User has the permission | Result |
|---|---|---|
| `on` | Yes | Allowed |
| `on` | No | Denied |
| `internal` | Yes | Allowed only for System Admins |
| `off` | Yes | Denied for everyone, including System Admins |

The gate and the roles are stored separately. You can give a role its permissions before a feature launches, then open the gate for everyone at once. You can also close the gate during an incident without editing a single role. See [the three feature states](/guide/decisions#a-feature-has-three-states).

## Follow one request

A signed-in user selects **Delete invoice**. The server looks up the account ID in the session and calls `rbac.checkOperation(userId, 'deleteInvoice')`.

1. **The operation** is the task the server intends to perform. Its definition requires `invoices: view` and `invoices: delete`.
2. **The feature** is the area of the app called `invoices`. Its current status determines whether it is available.
3. **The permissions** describe individual actions on that feature. A user with only `view` can read invoices but cannot delete one.
4. **The decision** is the result the server enforces. If any required permission is missing, the handler stops before deleting data.

The invoice ID is deliberately absent from that call. Your app still checks which organization owns the invoice and whether the user may touch that particular record.

## Choose where to make a change

| Change you want | Where to make it | Effect |
|---|---|---|
| Add the ability to approve invoices | Catalog and operation definitions | Introduces an action that the server can check. |
| Let everyone in Billing edit invoices | Update the Billing role | Changes access for all holders of that role. |
| Give one person a week of edit access | Create a time-limited grant | Adds permission to one account until the end time. |
| Bring a new member into Billing | Assign the Billing role | Associates the role with that account. |
| Pause invoicing during maintenance | Set the feature to `off` | Blocks invoice operations without removing assignments. |

A **role** groups permissions. An **assignment** connects the role to a user. A **grant** gives an individual action directly. Active sources add together. Removing an assignment can leave access in place if another role or grant still supplies it.

## Separate setup from everyday requests

At deployment, `seed` creates missing records from the definitions. The first administrator is established by `bootstrapAdmin`. At application startup, `createRbac` connects the same definitions to storage. During a request, your handler uses that instance to check access.

The built-in **System Admin** can manage access and use supported actions on enabled or internal features. Switching a feature off also blocks System Admins. In a multi-tenant app, a platform administrator and a tenant administrator have different scopes.

## Responsibilities your app keeps

Your app authenticates users, expires sessions, validates inputs, scopes database queries and enforces record ownership. Propylon handles operation-level permissions, roles, feature availability and changes to access. Browser helpers can display the available actions, but every protected action still needs a server check.

Continue with [how decisions work](/guide/decisions) or [managing roles](/guide/administration).
