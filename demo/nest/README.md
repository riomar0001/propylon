# Propylon demo: NestJS

An admin dashboard that uses [Propylon](https://github.com/riomar0001/propylon) for feature-gated role-based access control. NestJS runs the API, and Vite with React runs the dashboard. This folder is a complete project, so you can copy it and run it alone.

## Run it

Use Node.js 22.12 or newer. In this folder, run:

```sh
npm install
npm run dev
```

Open [localhost:5185](http://localhost:5185) and choose an account. The API runs on port 4005. To change either port, edit `demo.ts`.

## Accounts

There are no passwords. Each account starts with one role.

| Account | What it can do |
|---|---|
| Administrator | Everything, as the System Admin |
| Editor | View, create and edit Invoices, Customers, Products and Orders |
| Viewer | View the same four features |
| Auditor | View accounts, roles, features and audit logs |

## Try this

1. Sign in as the **Editor**. Reports is missing from the menu, although the Editor role includes it. The feature is internal, so only a System Admin can use it.
2. Sign in as the **Administrator**. Open **Features** and set Reports to **On**.
3. Sign in as the **Editor** again. Reports is now in the menu, and no role has changed.
4. As the **Administrator**, open **Roles**, edit **Editor** and select **Delete** for Invoices. The Editor can now delete invoices.
5. Open **Audit Logs** to see both changes.

## How NestJS checks access

`AccessGuard` in `server/access.guard.ts` is registered with `APP_GUARD`, so it runs before every handler. The `@Operation` decorator tells it what to check.

```ts
@Delete(':id')
@Operation(`${feature}.delete`)
remove(@Param('id') id: string, @Res() res: Response) {
  send(res, this.store.deleteItem(feature, id));
}
```

A route without `@Operation` answers 500 instead of staying open by mistake. After the guard, `req.userId` is the verified account.

The constructors use `@Inject()` for every dependency, because `tsx` does not emit the type metadata that NestJS otherwise reads.

The dashboard also hides buttons that an account cannot use. That is only for convenience. The server checks every request.

## Add a protected route

This example adds an invoice export for everyone who can view invoices.

1. Declare the operation in `server/access.ts`, inside `defineOperations`:

   ```ts
   'invoices.export': { access: 'permission', require: { invoices: ['view'] } },
   ```

2. Add the method to `AccessController` in `server/access.controller.ts`:

   ```ts
   @Get('invoices/export')
   @Operation('invoices.export')
   exportInvoices(@Res() res: Response) {
     send(res, this.store.listItems('invoices'));
   }
   ```

`GET /api/invoices/export` now answers 401 without a session, 403 for the Auditor and 200 for the Viewer.

## Files

| Path | Contents |
|---|---|
| `demo.ts` | The framework name and the ports |
| `server/access.ts` | The features, operations, starting roles and accounts |
| `server/access.guard.ts` | The global guard and the `@Operation` decorator |
| `server/access.controller.ts` | Sign-in, accounts, roles, features and audit logs |
| `server/feature.controller.ts` | The routes of the five sample features |
| `server/main.ts` | The module that connects them |
| `server/store.ts` | The app behind the routes, which calls `rbac.admin` |
| `web/src` | The React dashboard |

## Before you use this in a real app

- **Replace the sign-in.** Anyone can sign in as any account here. Use [Better Auth](https://github.com/riomar0001/propylon/blob/main/docs/guide/better-auth.md), [Supabase](https://github.com/riomar0001/propylon/blob/main/docs/guide/supabase.md), [Firebase](https://github.com/riomar0001/propylon/blob/main/docs/guide/firebase.md) or your own sessions.
- **Replace the memory store.** A restart deletes every change. Use [PostgreSQL](https://github.com/riomar0001/propylon/blob/main/docs/guide/postgres.md) or [MongoDB](https://github.com/riomar0001/propylon/blob/main/docs/guide/mongodb.md), and run the [setup](https://github.com/riomar0001/propylon/blob/main/docs/guide/setup.md) separately from the server.
- **Read the [NestJS guide](https://github.com/riomar0001/propylon/blob/main/docs/frameworks/nestjs.md)** for the options of the guard.
