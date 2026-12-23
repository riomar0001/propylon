# Next.js

You will protect two API routes, a page and a server action. A viewer can read invoices. Only the administrator can delete them in this example.

## 1. Create a project

Run this in the folder that contains the Propylon folder. Skip it if you have a project.

```sh
npx create-next-app@latest my-app --yes
```

[Install Propylon](/guide/installation#_2-install-one-copy) in the project folder.

## 2. Create `lib/access.ts`

<!--@include: ../parts/access.md-->

<<< @/snippets/examples/access.js{ts}

## 3. Create `lib/sign-in.ts`

This tells Propylon who is asking.

<<< @/snippets/examples/next/sign-in.ts

<!--@include: ../parts/sign-in.md-->

## 4. Protect the API routes

Create `app/invoices/route.ts`:

<<< @/snippets/examples/next/list-route.ts

Create `app/invoices/[id]/route.ts`:

<<< @/snippets/examples/next/delete-route.ts

`guard` runs before your code. If the person may not do it, it sends the error and your code does not run.

## 5. Try it

Start the app:

```sh
npm run dev
```

Open a second terminal. The cookie `session` says who is asking.

**The viewer lists invoices.** This works:

```sh
curl -b "session=view-demo" http://localhost:3000/invoices
```

**Viewer requests deletion.** This is refused with status 403:

```sh
curl -X DELETE -b "session=view-demo" http://localhost:3000/invoices/1
```

**Administrator requests deletion.** This works:

```sh
curl -X DELETE -b "session=admin-demo" http://localhost:3000/invoices/1
```

In Windows PowerShell 5, write `curl.exe` in place of `curl`.

## Protect a page

Create `app/overview/page.tsx`. The page shows the "Delete" button only to people who may delete.

<<< @/snippets/examples/next/page.tsx

## Protect a server action

Import `guard` from `propylon/http/next/action` for Server Actions. A Server Action takes function arguments and returns a result object. Route handlers use `propylon/http/next` and return a web `Response`.

Create `app/actions.ts`. Anybody can call a server action, so each one needs its own check.

<<< @/snippets/examples/next/actions.ts

It returns `{ ok: true, data }` or `{ ok: false, error }`.

::: info A message during `next build`
With Cache Components, `next build` can print `propylon: a guard failed` with "`connection()` rejects". You can ignore it. Next.js tries to run the route in advance, and stops when it sees that the answer depends on the visitor.
:::
