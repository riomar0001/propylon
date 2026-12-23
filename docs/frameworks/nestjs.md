# NestJS

You will build a small server with two routes. A viewer can read invoices. Only the administrator can delete them in this example.

## 1. Create a project

Run this in the folder that contains the Propylon folder. Skip it if you have a project.

```sh
npx @nestjs/cli@latest new my-app --package-manager npm
```

[Install Propylon](/guide/installation#_2-install-one-copy) in the project folder.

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

Open a second terminal. Each request sends a demo session so the server can identify the viewer or administrator.

### Viewer lists invoices (200 OK)

```sh
curl -H "session: view-demo" http://localhost:3000/invoices
```

### Viewer tries to delete invoice #1 (403 Forbidden)

The Viewer role allows reading invoices but lacks the delete permission, so the invoice stays in the database.

```sh
curl -X DELETE -H "session: view-demo" http://localhost:3000/invoices/1
```

```json
{
  "code": "MISSING_PERMISSIONS"
}
```

### Administrator deletes invoice #1 (200 OK)

Send the same request with the administrator’s session.

```sh
curl -X DELETE -H "session: admin-demo" http://localhost:3000/invoices/1
```

In Windows PowerShell 5, write `curl.exe` in place of `curl`.
