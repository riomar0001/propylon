# User interface

`propylon/client` runs in the browser and has no dependencies. It hides controls that a person cannot use.

::: warning This never protects anything
A user can change every value in the browser. The server must check every operation, whatever the page shows.
:::

## Show or hide a control

Send the result of `rbac.admin.myAccess(userId)` to the page. Then ask the view.

<<< @/snippets/client.ts#view{ts}

Load the access again after a denied request. In a multi-tenant app, load it again when the person switches to another tenant.

## Build a role editor

`describeRole` turns a role into the content of a form. `togglePermission` switches one option and returns a new set.

<<< @/snippets/client.ts#editor{ts}

- When you select an action, `togglePermission` also selects `view`. When you clear `view`, it clears the feature.
- `canGive` is `false` for an option that the person cannot give. Disable that option.
- `unused` lists saved permissions that the app no longer checks. Show them apart from the options.

If your catalog has its own actions, pass them: `togglePermission(set, feature, action, { actions, baseAction })`.
