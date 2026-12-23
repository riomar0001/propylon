# Propylon demos

Six separate demo apps: one for each framework, and one for apps with several customer organizations. Every folder is a complete project with its own server, React dashboard and dependencies. You can copy one folder out of this repository and run it alone.

| Folder | Server | Dashboard | API |
|---|---|---|---|
| [express](express/README.md) | Express | [localhost:5181](http://localhost:5181) | 4001 |
| [fastify](fastify/README.md) | Fastify | [localhost:5182](http://localhost:5182) | 4002 |
| [hono](hono/README.md) | Hono | [localhost:5183](http://localhost:5183) | 4003 |
| [next](next/README.md) | Next.js Route Handlers | [localhost:5184](http://localhost:5184) | 4004 |
| [nest](nest/README.md) | NestJS | [localhost:5185](http://localhost:5185) | 4005 |
| [multi-tenant](multi-tenant/README.md) | Express, with several organizations | [localhost:5186](http://localhost:5186) | 4006 |

## Run one

Use Node.js 22.12 or newer. This example runs Express. For another framework, change the folder name.

```sh
cd demo/express
npm install
npm run dev
```

Open the dashboard address from the table and choose an account. Each demo has its own ports, so several can run at the same time.

Each folder has its own README with a walkthrough, an explanation of its guard and what to replace in a real app. The multi-tenant demo adds an organization menu, plans, feature previews and support access. The tenant code is the same with every framework, so that demo exists only for Express.

## What every demo contains

- **Dashboard** shows what the signed-in account can do, and the latest access changes.
- **Invoices, Customers, Products, Orders and Reports** are five sample features. Each has view, create, edit and delete actions.
- **User Accounts** creates accounts, gives and removes roles, and suspends accounts. A role can end by itself.
- **Roles** edits the permissions of each role.
- **Features** sets each sample feature to on, internal or off.
- **Audit Logs** lists every access change.

Sign-in has no passwords and data lives in memory, so do not deploy a demo as it is.

## Change the demos

The dashboard, `access.ts` and `store.ts` are the same in the five framework folders, and the multi-tenant demo shares part of the dashboard. Edit those files in `express/`, then copy them to the others with `node demo/sync.mjs`.

After you install the packages of all six demos, stop any running demo and test every server with `node --test demo/demos.test.mjs`.
