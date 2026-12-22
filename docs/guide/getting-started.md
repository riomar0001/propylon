# Get started

This page takes you from an empty file to a first access check. It uses the memory store, so you need no database.

## Requirements

- Node.js 20 or later
- ES modules
- TypeScript 5.4 or later, with `strict` and `exactOptionalPropertyTypes`

## Install

Propylon is not in the npm registry yet. Build a package from the repository:

```powershell
npm pack
```

Then install the file that this command creates in your app:

```powershell
npm install ../project-propylon/propylon-0.1.0.tgz
```

## 1. Declare features and operations

A **feature** is a part of your product that can be on or off. An **operation** is something that your server does, such as one route.

<<< @/snippets/start.ts#declare{ts}

Every operation has one access class:

| Access | Who may do it |
|---|---|
| `public` | Everybody, also without sign-in |
| `signed-in` | Every active user |
| `permission` | Users who hold all permissions in `require` |
| `system-admin` | System Admins only |

The default actions are `view`, `create`, `edit` and `delete`. `view` is the base action: every other action needs it too, so `require` always starts with `'view'`.

## 2. Choose a store

<<< @/snippets/start.ts#store{ts}

The memory store loses its content when the process ends. Use it for tests and for this page. For a real app, see [PostgreSQL](/guide/postgres).

## 3. Set up the first administrator

Run these two functions in a deployment script, not in the app. They skip the guards, so no route may reach them.

<<< @/snippets/start.ts#setup{ts}

`seed` creates the feature records, the System Admin role and the starter roles that are missing. You can run it at every deployment: it never changes a role that exists. `bootstrapAdmin` makes one person the first System Admin and the owner.

## 4. Create the service and check

<<< @/snippets/start.ts#create{ts}

<<< @/snippets/start.ts#check{ts}

`checkOperation` never throws. When you prefer an exception, use `assertAllowed`: it throws `RbacDeniedError`.

::: warning The user ID must come from your sign-in
Propylon starts after your app has proven who the user is. Never pass an ID that the client can choose, such as a header or a form field.
:::

## Next steps

- [How a decision is made](/guide/decisions) explains gates, roles, grants and periods.
- [Guard routes](/guide/http) replaces the manual check with one line for each route.
