# Next.js

You will protect two API routes, a page and a server action. Ben may view invoices, but not delete them.

## 1. Create a project

Run this in the folder that contains the Propylon folder. Skip it if you have a project.

```sh
npx create-next-app@latest my-app --yes
```

Then install Propylon in it: do steps [2](/guide/installation#_2-build-the-propylon-package) and [3](/guide/installation#_3-install-it) of the Installation.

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

`protect` runs before your code. If the person may not do it, it sends the error and your code does not run.

## 5. Try it

Start the app:

```sh
npm run dev
```

Open a second terminal. The cookie `session` says who is asking.

**Ben views the invoices.** This works:

```sh
curl -b "session=ben-session" http://localhost:3000/invoices
```

**Ben deletes an invoice.** This is refused with status 403:

```sh
curl -X DELETE -b "session=ben-session" http://localhost:3000/invoices/1
```

**Ada deletes an invoice.** This works:

```sh
curl -X DELETE -b "session=ada-session" http://localhost:3000/invoices/1
```

In Windows PowerShell 5, write `curl.exe` in place of `curl`.

## Protect a page

Create `app/overview/page.tsx`. The page shows the "Delete" button only to people who may delete.

<<< @/snippets/examples/next/page.tsx

## Protect a server action

Create `app/actions.ts`. Anybody can call a server action, so each one needs its own check.

<<< @/snippets/examples/next/actions.ts

It returns `{ ok: true, data }` or `{ ok: false, error }`.

::: info A message during `next build`
With Cache Components, `next build` can print `propylon: a guard failed` with "`connection()` rejects". You can ignore it. Next.js tries to run the route in advance, and stops when it sees that the answer depends on the visitor.
:::
