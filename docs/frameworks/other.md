# Another framework

There are two ways. Both use the `access.js` from the [Quick start](/guide/getting-started).

## Frameworks with a web `Request`

SvelteKit, Astro, React Router, Bun and Deno give you a web `Request`. Use `protect`. Create `invoices.js`:

<<< @/snippets/examples/web.js

Then call it from your route:

| Framework | File | Code |
|---|---|---|
| SvelteKit | `src/routes/invoices/+server.js` | `export const GET = ({ request }) => listInvoices(request);` |
| Astro | `src/pages/invoices.js` | `export const GET = ({ request }) => listInvoices(request);` |
| React Router | A resource route | `export const loader = ({ request }) => listInvoices(request);` |
| Bun | `server.js` | `Bun.serve({ routes: { '/invoices': { GET: listInvoices } } });` |
| Deno | `server.js` | `Deno.serve(listInvoices);` |

In Astro, the route must be rendered on demand. Add `export const prerender = false;` to the file.

## Every other framework

Two steps are enough:

1. Call `rbac.assertAllowed(userId, operation)` before you do the work. It throws an error if the answer is no.
2. Catch the error and send what `toErrorBody(error)` returns.

This complete example uses only Node.js. Create `server.js`:

<<< @/snippets/examples/node.js

<!--@include: ../parts/sign-in.md-->

Start it with `node server.js`. Then try it:

<!--@include: ../parts/try.md-->
