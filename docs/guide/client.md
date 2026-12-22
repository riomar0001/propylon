# Show and hide buttons

Show the "Delete" button only to people who may delete.

::: warning Hiding a button protects nothing
Anybody can change a page in their own browser. Your server must still check every request.
:::

## 1. Send the access to the page

On your server, return the `data` of this call from a route:

```ts
const result = await rbac.admin.myAccess(userId);
```

## 2. Ask in the browser

<<< @/snippets/client.ts#view{ts}

Load the access again when the server refuses something. The person's role may have changed.

## Build a page to edit roles

`describeRole` gives you one checkbox for each permission:

<<< @/snippets/client.ts#editor{ts}

You get `role` from `rbac.admin.getRole` and `features` from `rbac.admin.listFeatures`.

When somebody clicks a checkbox, `togglePermission` gives you the new permissions:

<<< @/snippets/client.ts#toggle{ts}

It also selects `view` when you select another action.

::: details Two details
- `describeRole` also returns `unused`: saved permissions that your app no longer uses. Show them separately.
- If you use [your own actions](/reference/configuration#features), pass `{ actions, baseAction }` as the last argument of `togglePermission`.
:::
