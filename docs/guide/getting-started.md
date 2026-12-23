# Quick start

Run a working example that lets a viewer read invoices and blocks deletion. Then update the role and check the result again.

## Run the demo

With Node.js 24, open a terminal in the cloned Propylon repository and run

```sh
npm ci
npm run demo
```

This builds Propylon and runs `docs/snippets/examples/check.js` in memory. Each run starts fresh. You need no database or server.

<<< @/snippets/examples/check.txt

The Viewer role grants `view`. The delete operation needs both `view` and `delete`, so the last result lists only the missing action. The administrator can delete invoices because the built-in System Admin role grants both permissions. These checks never modify an invoice.

## Set up your own app

[Install Propylon](/guide/installation) and put both files below in the same folder. If you ran the demo, you can edit the existing files in `docs/snippets/examples/` instead.

### 1. Define access in `access.js`

- **Catalog** lists the features your app can switch on and off.
- **Operations** map server actions to required permissions.
- **Roles** group permissions. New users receive the default Viewer role here.

<<< @/snippets/examples/access.js

`seed` initializes the store. The first administrator (`admin-1`) creates a user (`user-1`). These are example user IDs. Your app should use the IDs from its sign-in system. In a persistent app, run setup separately and reuse the configured `rbac` instance across requests.

### Change the default role later

[Update the saved role](/guide/administration#give-new-users-a-role-automatically) with `rbac.admin.updateRole()`. Editing Viewer changes permissions for everyone who holds it. Setting `isDefault: true` on a different role changes future assignments and leaves existing ones alone.

With persistent storage, `seed` skips roles that already exist by name. Editing the example below works because the demo starts with an empty store.

### 2. Ask for a decision in `check.js`

<<< @/snippets/examples/check.js

Run `node check.js` from the folder containing both files. Compare the output with the demo above.

### 3. Change the result

In the Viewer role, change the `permissions` line to

```js
permissions: { invoices: ['view', 'delete'] },
```

Run `node check.js` again. All three checks should now return `allowed: true`. Undo the change before trying the framework guides so the viewer gets the expected 403.

## Protect a real request

Take the user ID from your authenticated session. See [Supabase Auth](/guide/supabase) or [Firebase Authentication](/guide/firebase) for bearer token examples. Check access before touching the invoice. Your app still needs to check which invoices belong to this user or tenant.

```js
// Use the identity your server authenticated.
const decision = await rbac.checkOperation(
  session.userId,
  'deleteInvoice',
);
// Stop here on denial, including storage failures.
if (!decision.allowed) {
  return new Response(decision.code, { status: decision.httpStatus });
}
await deleteInvoice(invoiceId);
return new Response(null, { status: 204 });
```

<!--@include: ../parts/frameworks.md-->

To keep users and roles between restarts, choose [PostgreSQL](/guide/postgres) or [MongoDB](/guide/mongodb). See [how decisions work](/guide/decisions) for feature switches and temporary grants.
