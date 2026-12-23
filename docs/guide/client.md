---
title: 'Show or hide UI by permission'
description: 'Send the current user’s permissions to the browser, then show, hide or disable controls while the server keeps enforcing access.'
---

# Display access in the browser

A viewer should see an invoice without a delete button. An administrator should see the control and still have the server check the operation when it is clicked. The browser view is a snapshot for presentation. A user can modify it, and access can change while the page is open.

## Return the current account’s access

In an authenticated server route, call `myAccess` with the verified user ID. For a tenant route, pass the parsed tenant ID first. Return the successful data and handle a denial before serializing anything.

```ts [access-route.ts]
import { toErrorBody } from 'propylon/http';

const result = await rbac.admin.myAccess(userId);
if (!result.ok) {
  const error = toErrorBody(result);
  if (!error) return new Response(null, { status: 500 });
  return Response.json(error.body, { status: error.status });
}
return Response.json(result.data, {
  headers: { 'Cache-Control': 'private, no-store' },
});
```

## Choose which controls to render

The browser imports only `propylon/client`. The functions below use these types from that entry point.

```ts [controls.ts]
import type { FeatureView, MyAccess, RoleView } from 'propylon/client';
```

<<< @/snippets/client.ts#view{ts} [controls.ts]

Pass the data returned by your route to `invoiceButtons`. A view-only role produces two false flags. Refresh the data after a refusal or role update. Clear the previous view immediately on sign-out or a tenant switch.

## Build a role editor

Load the saved role with `getRole`, the feature list with `listFeatures` and the editor’s own access with `myAccess`. Check each result before passing its `data` into the form.

<<< @/snippets/client.ts#editor{ts} [controls.ts]

`isSelected` reflects the saved role. `canGive` helps disable choices the editor cannot grant. The server also checks time limits and restrictions when you save. Show `describeRole(...).unused` separately so users understand permissions left behind by a catalog change.

## Change a checkbox and save

<<< @/snippets/client.ts#toggle{ts} [controls.ts]

The helper returns a new permission set. Selecting edit also selects the base action. Clearing the base action removes the other selected actions for that feature. With a [custom catalog](/reference/configuration#features), pass `{ actions, baseAction }` as the fourth argument.

Submit the full permission set and the role version you loaded. On [a version conflict](/guide/administration#when-two-people-edit-the-same-thing), reload the role and let the administrator reconcile the changes.
