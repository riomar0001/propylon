---
title: 'Feature-gated RBAC for Web Request handlers and Node.js'
description: 'Add feature-gated role permissions to Web Request and Response handlers or a plain Node.js HTTP server, without a framework.'
---

# Web Request handlers and Node.js

Choose the integration by the arguments your handler receives. If the framework gives you a standard `Request` and expects a `Response`, use the Web guard. If it uses its own request and response types, call the decision API from the handler.

## Prepare the example

In a Node.js ES module project, run `npm install propylon`. Create `access.js` using the [quick-start setup](/guide/getting-started#_2-create-the-access-rules). Both examples below import that same file.

## Standard Web handlers

Save this as `invoices.js`. The exported function receives a Web `Request`. Register it as your framework’s GET handler or call it from the framework’s route function, passing the underlying request.

<<< @/snippets/examples/web.js [invoices.js]

The guard looks up the account, checks `listInvoices`, then calls the handler with `(request, access, context)`. When your framework passes a route context, the third argument carries it through. A denial returns a JSON error response. Unexpected application errors still go to your framework’s error handler.

## Node.js HTTP server

The built-in Node HTTP server uses different request objects. This example calls `assertAllowed` inside each matching route. The outer error handler sends a public denial using `toErrorBody` and handles unexpected failures separately.

Create `server.js` alongside `access.js`.

<<< @/snippets/examples/node.js [server.js]

<!--@include: ../parts/sign-in.md-->

Run `node server.js`, then try the following requests against the running server.

<!--@include: ../parts/try.md-->
