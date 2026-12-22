# Show and hide buttons

If Ben may not delete invoices, a "Delete" button only leads to an error. `propylon/client` helps your web page to show the right controls. It is small and runs in the browser.

::: warning Hiding a button protects nothing
Anybody can change a page in their own browser. The [guard on your server](/guide/http) protects your data. This page is only about a better screen.
:::

## Hide a button

First, your server sends the page what the signed-in person may do. Return the `data` of this call from one of your routes:

```ts
const result = await rbac.admin.myAccess(userId);
```

Then ask in the browser before you show a button:

<<< @/snippets/client.ts#view{ts}

Load the access again when the server refuses something, because the person's role may have changed in the meantime.

## Build a page to edit roles

A page like this usually has one checkbox for each permission. `describeRole` gives you the list:

<<< @/snippets/client.ts#editor{ts}

- `features` is the result of `rbac.admin.listFeatures`, and `role` is the result of `rbac.admin.getRole`.
- `canGive` is `false` for a permission that the person does not have and so cannot give. Disable that checkbox.
- `describeRole` also returns `unused`: saved permissions that your app no longer uses. Show them separately, so that somebody can clean them up.

When somebody clicks a checkbox, `togglePermission` gives you the new permissions:

<<< @/snippets/client.ts#toggle{ts}

It keeps the set valid. Selecting `edit` also selects `view`, and clearing `view` clears everything else of that feature.

If you use [your own actions](/reference/configuration#features), pass them as the last argument: `{ actions, baseAction }`.
