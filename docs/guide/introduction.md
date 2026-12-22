# What is Propylon?

Propylon is a TypeScript library that decides who may do what on your server. You describe the parts of your app and the roles people can have. Then you ask Propylon before you do anything on somebody's behalf.

## The problem

Most apps start with a check like this:

```ts
if (user.role === 'admin' || user.role === 'clerk') {
  await saveInvoice(invoice);
}
```

It works until the app grows. Then questions like these come up:

- A new role may also edit invoices. In how many places do you have to add it?
- Ben needs access for one week while Carla is away. Who remembers to take it away?
- The reports page is not ready. How do you hide it from everybody except your own team?
- Who gave Ben this access, and when?

## The idea

Your code stops asking **which role** a person has. It asks whether they may do **one named thing**:

```ts
const decision = await rbac.checkOperation('ben', 'editInvoice');
if (!decision.allowed) return; // do not save
await saveInvoice(invoice);
```

Roles, time limits and features that are switched off all live behind that one question. You can change them while the app runs, and the code above stays the same.

## The words you will meet

These docs use one example: an app for invoices. **Ada** is its administrator, and **Ben** works with invoices.

| Word | Meaning | In the example |
|---|---|---|
| **Feature** | A part of your app that you can switch on or off | Invoices |
| **Action** | What people do with a feature: `view`, `create`, `edit` or `delete` | `edit` |
| **Permission** | One action on one feature | Edit invoices |
| **Role** | A named set of permissions that you give to people | "Clerk" can view and edit invoices |
| **Grant** | One permission given directly to one person, as an exception | Ben may delete invoices until Friday |
| **Operation** | One thing your server does, with the permissions it needs | `editInvoice` needs `view` and `edit` on invoices |
| **System Admin** | The built-in role that can do everything | Ada |

You define the features and the operations in your code. Roles, grants and people are data, so Ada can change them in the running app.

## What it does not do

- **It does not sign people in.** Your own sign-in finds out who somebody is. Propylon takes over from there.
- **It does not know your records.** It can say "Ben may edit invoices". A rule such as "only the invoices that Ben created" stays in your code.
- **It has no screens.** You get the functions to build an admin page, but not the page.

## Do you need it?

Propylon is a good fit when different people may do different things, and an administrator must be able to change that without a new release.

If your app has only "signed in" and "not signed in", you do not need it.

**Next:** [run your first check](/guide/getting-started).
