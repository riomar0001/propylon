# Propylon demos

Five separate demo apps, one for each framework. Every folder is a complete project with its own server, React dashboard and dependencies. You can copy one folder out of this repository and run it alone.

| Folder | Server | Dashboard | API |
|---|---|---|---|
| [express](express) | Express | [localhost:5181](http://localhost:5181) | 4001 |
| [fastify](fastify) | Fastify | [localhost:5182](http://localhost:5182) | 4002 |
| [hono](hono) | Hono | [localhost:5183](http://localhost:5183) | 4003 |
| [next](next) | Next.js Route Handlers | [localhost:5184](http://localhost:5184) | 4004 |
| [nest](nest) | NestJS | [localhost:5185](http://localhost:5185) | 4005 |

## Run one

Use Node.js 22.12 or newer. This example runs Express. For another framework, change the folder name.

```sh
cd demo/express
npm install
npm run dev
```

Open the dashboard address from the table and choose an account. Each demo has its own ports, so several can run at the same time.

## What the dashboard contains

- **Dashboard** shows what the signed-in account can do, and the latest access changes.
- **Invoices, Customers, Products, Orders and Reports** are five sample features. Each has view, create, edit and delete actions.
- **User Accounts** creates accounts, gives and removes roles, and suspends accounts. A role can end by itself.
- **Roles** edits the permissions of each role.
- **Features** sets each sample feature to on, internal or off.
- **Audit Logs** lists every access change.

## Try this

1. Sign in as the **Editor**. Reports is missing from the menu, although the Editor role includes it. The feature is internal, so only a System Admin can use it.
2. Sign in as the **Administrator**. Open **Features** and set Reports to **On**.
3. Sign in as the **Editor** again. Reports is now in the menu, and no role has changed.
4. As the **Administrator**, open **Roles**, edit **Editor** and select **Delete** for Invoices. The Editor can now delete invoices.
5. Open **Audit Logs** to see both changes.

## Where to look

| Path in each demo | Contents |
|---|---|
| `server/access.ts` | The features, operations and starting roles |
| `server/main.ts`, or `server/routes.ts` for Next.js | The guard of that framework on every route |
| `server/store.ts` | The app behind the routes, which calls `rbac.admin` |
| `web/src` | The React dashboard |

## What is simplified

- **Anyone can sign in as any account without a password.** Never deploy that part. In a real app, use [Better Auth](../docs/guide/better-auth.md), [Supabase](../docs/guide/supabase.md), [Firebase](../docs/guide/firebase.md) or your own sign-in.
- **Data lives in memory**, and a restart resets it. To keep it, connect [PostgreSQL](../docs/guide/postgres.md) or [MongoDB](../docs/guide/mongodb.md).

## Change the demos

The dashboard, `access.ts` and `store.ts` are the same in all five folders. Edit them in `express/`, then copy them to the others with `node demo/sync.mjs`.

After you install the packages of all five demos, stop any running demo and test every server with `node --test demo/demos.test.mjs`.
