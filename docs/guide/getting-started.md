# Quick start

You will write two small files and ask Propylon three questions. [Install Propylon](/guide/installation) first.

## 1. Create `access.js`

This file describes your app and who may do what.

<<< @/snippets/examples/access.js

## 2. Create `check.js`

This file asks the questions.

<<< @/snippets/examples/check.js

## 3. Run it

```sh
node check.js
```

You should see:

<<< @/snippets/examples/check.txt

Ben is a Viewer, so Ben may view invoices but not delete them. Ada is the administrator and may do both.

## That is the whole idea

You ask `checkOperation(person, what)`. You get `allowed: true` or `allowed: false`.

**Next:** use it in your web server.

<!--@include: ../parts/frameworks.md-->

::: info The data is gone when the program stops
`createMemoryAdapter` is for trying things out. For a real app, store the data in [PostgreSQL](/guide/postgres) or [MongoDB](/guide/mongodb).
:::
