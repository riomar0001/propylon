# NestJS

You will build a small server with two routes. Ben may view invoices, but not delete them.

## 1. Create a project

Run this in the folder that contains the Propylon folder. Skip it if you have a project.

```sh
npx @nestjs/cli@latest new my-app --package-manager npm
```

Then install Propylon in it: do steps [2](/guide/installation#_2-build-the-propylon-package) and [3](/guide/installation#_3-install-it) of the Installation.

Propylon needs a project with ES modules. New projects of NestJS 12 use them already.

## 2. Create `src/access.ts`

<!--@include: ../parts/access.md-->

<<< @/snippets/examples/access.js{ts}

## 3. Create `src/access.guard.ts`

<<< @/snippets/examples/nest/access.guard.ts

This guard checks **every** route. `@Operation('listInvoices')` says what a route does. A route without it gives an error, so you cannot forget one.

<!--@include: ../parts/sign-in.md-->

## 4. Replace three files

`src/app.controller.ts`:

<<< @/snippets/examples/nest/app.controller.ts

`src/app.module.ts`:

<<< @/snippets/examples/nest/app.module.ts

`src/main.ts`:

<<< @/snippets/examples/nest/main.ts

Delete `src/app.service.ts` and `src/app.controller.spec.ts`. The example does not use them.

## 5. Start it

```sh
npm run start
```

## 6. Try it

Open a second terminal. The header `session` says who is asking.

**Ben views the invoices.** This works:

```sh
curl -H "session: ben-session" http://localhost:3000/invoices
```

**Ben deletes an invoice.** This is refused with status 403:

```sh
curl -X DELETE -H "session: ben-session" http://localhost:3000/invoices/1
```

```json
{"code":"MISSING_PERMISSIONS"}
```

**Ada deletes an invoice.** This works:

```sh
curl -X DELETE -H "session: ada-session" http://localhost:3000/invoices/1
```

In Windows PowerShell 5, write `curl.exe` in place of `curl`.
