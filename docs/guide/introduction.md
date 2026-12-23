# The basic words

The examples use an invoicing app. An administrator manages access and a viewer reads invoices.

| Word | Meaning | Example |
|---|---|---|
| **Feature** | A part of your app that you can switch on or off | Invoices |
| **Action** | What people do with a feature | `view`, `create`, `edit`, `delete` |
| **Permission** | One action on one feature | View invoices |
| **Role** | A set of permissions with a name | "Viewer" may view invoices |
| **Grant** | One extra permission for one person | A viewer may also edit invoices until Friday |
| **Operation** | One thing that your server does | `deleteInvoice` |
| **System Admin** | The built-in administrator role | An administrator who manages roles |

You write **features** and **operations** in your code. You change **roles** and **people** while the app runs.

## Check operations instead of role names

```ts
if (user.role === 'admin' || user.role === 'clerk') { /* ... */ }
```

With this code, each new role means a change in many places. With Propylon, your code asks about the operation, and the roles can change freely:

```ts
const decision = await rbac.checkOperation(userId, 'deleteInvoice');
```

## What Propylon does not do

- It does not sign people in. Your own sign-in does that.
- It does not know who owns a record. A rule such as "only your own invoices" stays in your code.
- It has no screens.

**Next:** [How Propylon decides](/guide/decisions)
