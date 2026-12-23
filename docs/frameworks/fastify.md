# Fastify

You will build a small server with two routes. A viewer can read invoices. Only the administrator can delete them in this example.

## 1. Install

Do the [Installation](/guide/installation) first. Then run this in `my-app`:

```sh
npm install fastify
```

## 2. Create `access.js`

<!--@include: ../parts/access.md-->

<<< @/snippets/examples/access.js

## 3. Create `server.js`

<<< @/snippets/examples/fastify.js

`guard(rbac, 'listInvoices', { getUserId })` runs before your route. If the person may not list invoices, it sends the error and your code does not run.

<!--@include: ../parts/sign-in.md-->

## 4. Start it

```sh
node server.js
```

## 5. Try it

<!--@include: ../parts/try.md-->

## Next steps

- [Add users and roles](/guide/administration)
- [More about guards](/guide/http)
- Store the data in [PostgreSQL](/guide/postgres) or [MongoDB](/guide/mongodb)
