---
title: 'Next.js feature-gated role-based access control'
description: 'Protect Next.js App Router Route Handlers and Server Actions with feature-gated role permissions checked on the server.'
---

# Next.js App Router

Protect three different entry points to the same invoice feature. A Route Handler serves HTTP requests, a Server Component controls what appears on the page, and a Server Action can change data. A user can call the write endpoint independently of the page, so each entry point needs its own check.

## 1. Prepare the project

In an existing App Router project, run `npm install propylon`. For a new TypeScript project, start with the following commands.

```sh [Terminal]
npx create-next-app@latest invoice-demo --ts --app --yes
cd invoice-demo
npm install propylon
```

The paths below assume `@/` points to the project root. If it points to `src/`, put both `app/` and `lib/` there. Keep access and session modules on the server.

## 2. Configure access

Create `lib/access.ts`. The code is valid TypeScript and uses the same two accounts as the quick start.

<<< @/snippets/examples/access.js{ts} [lib/access.ts]

## 3. Resolve the signed-in account

Create `lib/sign-in.ts`. The cookie is read during each request because two visitors can have different roles. Avoid caching one visitor’s identity or personalized response for another.

<<< @/snippets/examples/next/sign-in.ts [lib/sign-in.ts]

<!--@include: ../parts/sign-in.md-->

## 4. Guard the API routes

Create `app/invoices/route.ts`. A request to `GET /invoices` needs the `view` permission. The guard returns a denial before calling the handler when the session is missing or the permission check fails.

<<< @/snippets/examples/next/list-route.ts [app/invoices/route.ts]

Create `app/invoices/[id]/route.ts`. The dynamic route passes `params` through the third argument. The example returns the ID to show the handler ran. In your application, verify ownership before deleting the record.

<<< @/snippets/examples/next/delete-route.ts [app/invoices/[id]/route.ts]

## 5. Verify the responses

Run `npm run dev`. In a second terminal, send the demo cookie with `curl -b`. The other framework examples use a header, so their commands are different.

```sh [Terminal]
curl -i http://localhost:3000/invoices
curl -b "session=view-demo" http://localhost:3000/invoices
curl -X DELETE -b "session=view-demo" http://localhost:3000/invoices/1
curl -X DELETE -b "session=admin-demo" http://localhost:3000/invoices/1
```

Expect an anonymous 401, an invoice list, a viewer denial with `MISSING_PERMISSIONS`, and finally a successful response containing `deleted: "1"`. Use `curl.exe` in Windows PowerShell 5.

## Render a page for the current user

Create `app/overview/page.tsx`. The first decision controls access to the list. The second controls the visibility of the delete button. This example only renders the button. It does not submit a deletion.

<<< @/snippets/examples/next/page.tsx [app/overview/page.tsx]

The curl requests above do not set cookies in your browser. A browser without a demo session will see the denial. Test the page with your application’s sign-in flow or a local `session` cookie containing `view-demo` or `admin-demo`.

## Authorize a Server Action

Create `app/actions.ts`. Import `guard` from `propylon/http/next/action` because a Server Action receives function arguments and returns a result object. Read the identity on the server on every invocation.

<<< @/snippets/examples/next/actions.ts [app/actions.ts]

Check `result.ok` in the caller. A success exposes `result.data` and a denial exposes `result.error`. Keep client-supplied invoice IDs separate from the authenticated identity. Before deployment, replace the in-memory setup with [persistent storage](/guide/setup).
