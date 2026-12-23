---
title: 'Quick start: feature-gated RBAC for Node.js'
description: 'Install Propylon, define access rules and compare allowed and denied decisions in a small Node.js app. No database or sign-in provider needed.'
---

# Quick start

Build a small invoice app that lets a viewer read invoices and refuses a deletion. You’ll make the same deletion request as an administrator, then change one permission and run the checks again.

Propylon is **feature-gated role-based access control (RBAC)**. It handles authorization: an operation is allowed only when its feature is available and the user has the permission. Your sign-in system identifies the user. Propylon tells your server whether that user can perform a named operation. The example uses two fixed user IDs so you can see the result without setting up sign-in, a web server or a database.

Already have users and roles? [Migrate an existing app](/guide/migration) to keep your current sign-in and roll out checks one route at a time.

## 1. Install Propylon

Use Node.js 20 or newer. In a terminal, create a folder for the example. The module setting lets Node run the `import` statements and top-level `await` in the next two files.

```sh [Terminal]
mkdir invoice-demo
cd invoice-demo
npm init -y
npm pkg set type=module
npm install propylon
```

In an existing ES module project, run only `npm install propylon`. See [Installation](/guide/installation) for CommonJS, TypeScript and driver options.

## 2. Create the access rules

Save the following as **`access.js`** in the folder containing `package.json`. It prepares a fresh in-memory store each time you run the program.

<<< @/snippets/examples/access.js [access.js]

### How the pieces fit together

| Part | Job in this example |
|---|---|
| Catalog | Registers `invoices` as a feature and enables it initially. |
| Operations | Defines the two questions your server can ask. Deletion requires both `view` and `delete`. |
| Viewer role | Gives new users `view` when no role is specified. |
| `seed` | Adds the feature, built-in role and starter role to storage. |
| `bootstrapAdmin` | Makes `admin-1` the first administrator and owner. |
| `createRbac` | Connects those definitions to storage. The returned `rbac` object runs checks and manages access. |
| `createUser` | Records `user-1` as a user. The first argument, `admin-1`, identifies the administrator authorizing the change. |

The strings `admin-1` and `user-1` are account IDs. A real application supplies the stable ID from its verified session. The role name `Viewer` is never passed as the user ID.

## 3. Compare three decisions

Create **`check.js`** next to `access.js`. Importing `rbac` runs the setup above before the checks begin.

<<< @/snippets/examples/check.js [check.js]

Run the program from the project folder.

```sh [Terminal]
node check.js
```

The terminal should show the following results.

<<< @/snippets/examples/check.txt [Output]

The first two checks succeed. The last one returns `403` because the viewer already has `view` but lacks `delete`. That is why `missing` contains just one action. No invoice was deleted. A decision only tells your server whether to continue.

## 4. Change a permission and rerun

In the `viewer` object in `access.js`, replace its `permissions` line with the following. Leave the operation definition unchanged.

```js [access.js]
permissions: { invoices: ['view', 'delete'] },
```

Run `node check.js` again. All three decisions should now show `allowed: true`. Restore the original Viewer permissions before following a framework guide.

::: tip Changing the default after deployment
This experiment works because the memory store starts empty. In a persistent database, `seed` keeps roles that already exist by name. Use [`updateRole`](/guide/administration#when-two-people-edit-the-same-thing) to edit a saved role. Changing Viewer affects its current holders. Choosing another default affects future assignments.
:::

## 5. Enforce the result on the server

Inside a signed-in route, check the operation before changing data. The following fragment assumes your application has verified `session` and already established which invoice the user can access.

```js [invoices.js]
const decision = await rbac.checkOperation(
  session.userId,
  'deleteInvoice',
);

if (!decision.allowed) {
  return new Response(decision.code, { status: decision.httpStatus });
}

await deleteInvoice(invoiceId);
return new Response(null, { status: 204 });
```

An early return matters. Calling `checkOperation` and ignoring its result lets the deletion run even after a denial. A [route guard](/guide/http) handles that early return for you.

## Choose your next step

- **Understand the model** — [Features, permissions and roles](/guide/introduction) explains which rules live in code and which an administrator can edit.
- **Connect sign-in** — Verify users with [Better Auth](/guide/better-auth), [Supabase](/guide/supabase), [Firebase](/guide/firebase) or your existing session.
- **Keep changes between restarts** — Connect [PostgreSQL](/guide/postgres) or [MongoDB](/guide/mongodb) and run setup separately from your server.
- **Build an endpoint** — Choose a complete example below.

<!--@include: ../parts/frameworks.md-->
