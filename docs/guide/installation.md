---
title: 'Install Propylon'
description: 'Install Propylon in a Node.js or TypeScript project. Covers ES modules, CommonJS, compiler settings and the PostgreSQL and MongoDB drivers.'
---

# Installation

Propylon runs on the server. Install it in the package that handles requests or executes jobs. If your project has separate frontend and backend workspaces, start in the backend workspace.

## Check the runtime

The library requires Node.js 20 or newer. These commands show which versions your terminal will use.

```sh [Terminal]
node --version
npm --version
```

## Install from npm {#_2-install-one-copy}

Run this in the directory containing your server’s `package.json`.

```sh [Terminal]
npm install propylon
```

The package includes the access engine, framework guards, browser helpers, setup utilities, test tools and database adapters. Import each part by its [package path](/reference/entry-points). You never need to install `propylon/http` or `propylon/memory` separately.

## Choose the dependencies you need

The [quick start](/guide/getting-started) uses memory and needs only Propylon. For an existing application, add the relevant drivers or provider SDKs if they are missing.

| Integration | Install | Next step |
|---|---|---|
| PostgreSQL | `npm install pg` | [Reuse your connection pool](/guide/postgres) |
| MongoDB | `npm install mongodb` | [Reuse your client](/guide/mongodb) |
| Better Auth | `npm install better-auth` | [Verify a session](/guide/better-auth) |
| Supabase Auth | `npm install @supabase/supabase-js` | [Verify an access token](/guide/supabase) |
| Firebase Authentication | `npm install firebase-admin` | [Verify an ID token](/guide/firebase) |

Propylon’s peer ranges start at `pg` 8.11 and `mongodb` 6.22. Check the runtime requirements of the specific SDK and framework versions you choose.

## Match your module system

### JavaScript

The examples use ES modules. For a new project, run `npm init -y` and `npm pkg set type=module` before installing. If your existing app uses CommonJS, keep its module setting. Save the quick-start files as `access.mjs` and `check.mjs`, change the import to `./access.mjs` and run `node check.mjs`.

### TypeScript

Propylon includes its own declarations. Use TypeScript 5.4 or newer and enable `strict` so the compiler can narrow success and failure results. In a Node project that emits JavaScript directly, pair `module: "NodeNext"` with `moduleResolution: "NodeNext"`. Framework-managed projects can keep their existing module settings.

If TypeScript cannot find declarations for `pg`, add `npm install -D @types/pg`.

## Verify the installation

This command checks package resolution without connecting to storage.

```sh [Terminal]
node -e "import('propylon').then(m => console.log(typeof m.createRbac))"
```

Expect `function`. If it fails, run `npm ls propylon` in the same directory. An empty tree usually means you installed in a different workspace. For an unknown subpath, compare your import with the [entry point list](/reference/entry-points) and check the installed version.

Continue with [a first decision](/guide/getting-started#_2-create-the-access-rules) or [an existing application](/guide/migration).
