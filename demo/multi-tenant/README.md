# Propylon demo: multi-tenant

One app that serves several customer organizations, called tenants. It uses [Propylon](https://github.com/riomar0001/propylon) for feature-gated role-based access control. Express runs the API, and Vite with React runs the dashboard. This folder is a complete project, so you can copy it and run it alone.

If your app serves one organization, use one of the [single-tenant demos](https://github.com/riomar0001/propylon/blob/main/demo/README.md).

## Run it

Use Node.js 22.12 or newer. In this folder, run:

```sh
npm install
npm run dev
```

Open [localhost:5186](http://localhost:5186) and choose an account. The API runs on port 4006. To change either port, edit `demo.ts`.

## Accounts

There are no passwords.

| Account | What it can open |
|---|---|
| Acme administrator | Acme. Its Business plan includes all five features |
| Globex administrator | Globex. Its Starter plan includes Invoices and Customers |
| Consultant | Both: an Editor in Acme and a Viewer in Globex |
| Platform administrator | The platform, where your own team manages organizations, plans and releases |
| Platform support agent | The platform, and an organization that approves a request |

## Try this

**One person, two roles.** Sign in as the **Consultant** and open Invoices in Acme. Change the organization in the menu to Globex. The records are different, and the New invoice button is gone.

**Sell a feature.** Sign in as the **Platform administrator**, choose **Manage** for Globex and add Orders. The Globex administrator now has Orders in the menu. **Try 2 minutes** adds a trial that ends by itself.

**Preview a feature.** Under **Releases**, Reports is a preview for Acme only. Globex needs both the preview and a plan that includes Reports.

**Ask for support access.** Sign in as the **support agent** and ask for access to Acme. Sign in as the **Acme administrator** and approve it under **Support Access**. The support agent can now open Acme for one hour, with only the role in the request.

**Suspend an organization.** As the **Platform administrator**, suspend Acme. Nobody in Acme can open its records. Globex does not change.

## When a feature is open

Four things decide whether a person can use a feature. All must be true.

| Question | Who decides | Where |
|---|---|---|
| Is it released? | Your team | Releases |
| Does the plan include it? | Your team | Organizations, Manage |
| Does the organization have it on? | The organization | Features |
| Does the role have the permission? | The organization | Roles |

## How the server keeps organizations apart

**1. The guard reads the organization from the address.** `server/main.ts` puts the tenant in every path, such as `/api/t/acme/invoices`. The guard checks that the person may use that tenant before the handler runs.

```ts
const allow = (operation: OperationName) =>
  guard(store.rbac, operation, {
    getUserId: signedInUser,
    getTenantId: (req: Request<any>) => req.params.tenantId,
  });
```

A person who changes `acme` to `globex` in the address gets 403.

**2. Every query uses the checked tenant.** Handlers take the tenant from `accessOf(req).tenantId`, never from the request body. In `server/store.ts`, records are only reachable through `rowsOf(tenantId, feature)`. An invoice ID from Acme returns 404 in Globex. With a SQL database, put the tenant ID in the `WHERE` clause of every query.

Propylon protects its own data and answers whether a person may act. Your app has to do the second part for its own tables.

## Files

| Path | Contents |
|---|---|
| `server/access.ts` | The features, operations, platform roles and the two starting organizations |
| `server/main.ts` | The routes of an organization, then the routes of the platform |
| `server/store.ts` | The app behind the routes, which calls `rbac.admin` and `rbac.platform` |
| `web/src/pages` | The dashboard. `Organizations`, `Releases` and `SupportAccess` exist only in this demo |

## Before you use this in a real app

- **Replace the sign-in.** Anyone can sign in as any account here. Use [Better Auth](https://github.com/riomar0001/propylon/blob/main/docs/guide/better-auth.md), [Supabase](https://github.com/riomar0001/propylon/blob/main/docs/guide/supabase.md), [Firebase](https://github.com/riomar0001/propylon/blob/main/docs/guide/firebase.md) or your own sessions.
- **Replace the memory store.** A restart deletes every change. Use [PostgreSQL](https://github.com/riomar0001/propylon/blob/main/docs/guide/postgres.md) or [MongoDB](https://github.com/riomar0001/propylon/blob/main/docs/guide/mongodb.md).
- **Invite people instead of adding them.** The demo creates accounts directly, so an administrator cannot add somebody who already has an account elsewhere. [Invitations](https://github.com/riomar0001/propylon/blob/main/docs/guide/tenants.md#invite-people) solve this, because the person accepts with their own account.
