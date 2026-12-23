# Propylon demo

One React app and five servers: Express, Fastify, Hono, Next.js and NestJS. All five import the same access rules, so you can switch servers and compare how each one enforces them.

## Run it

Use Node.js 22.12 or newer. From the repository root:

```sh
cd demo
npm install
npm run dev
```

Open [localhost:5180](http://localhost:5180). The command starts the React app on port 5180 and the servers on ports 4001 to 4005. If a port is in use, stop the other program first.

## Try this

1. Stay signed in as the **Editor** and select **Delete** on an invoice. The server answers 403, because the Editor role has no `delete` permission.
2. Sign in as the **System Admin** and delete the same invoice. The server answers 200.
3. Set the **Invoices feature gate** to **Off**. Now the System Admin is refused too, and no role has changed.
4. Set the gate to **Internal**. The System Admin gets through, and the Editor and the Viewer do not.
5. Select another server. You get the same decisions from different framework code.

## Where to look

| Path | Contents |
|---|---|
| `shared/access.ts` | The feature, operations, roles and demo sessions |
| `shared/app.ts` | The invoice app, which contains no access checks |
| `servers/` | One guard and one set of routes for each framework |
| `web/src/App.tsx` | The React app, which uses `createAccessView` to mark actions |
| `backends.test.ts` | The same requests against all five servers |

Run `npm test` to check the servers. Stop `npm run dev` first, because both use the same ports.

## What is simplified

- **Sign-in is fake.** The browser sends a fixed session name such as `editor-session`. In a real app, verify a session cookie or a token. See [Better Auth](../docs/guide/better-auth.md), [Supabase](../docs/guide/supabase.md) or [Firebase](../docs/guide/firebase.md).
- **The feature gate always changes as the System Admin**, so you don't have to switch accounts. The servers refuse the same request from any other account.
- **Data lives in memory.** Each server has its own invoices and its own gate, and a restart resets them. For persistent data, connect [PostgreSQL](../docs/guide/postgres.md) or [MongoDB](../docs/guide/mongodb.md).
