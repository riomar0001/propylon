# Background jobs and WebSockets

A route checks access at the moment of the request. Some work goes on for longer. In the meantime, the person may lose their access.

## Background jobs

Ada starts a large export. It waits in a queue for ten minutes, and in that time Ada is suspended. The export should not run.

So check again **when the job starts to run**:

<<< @/snippets/jobs.ts#job{ts}

- `onBehalfOf` is the person who started the job. Propylon checks the access of this person.
- `actorId` is a name for your worker.

`assertAllowed` throws an error if the answer is no.

If the job changes access itself, pass `job.actor` as the first argument of the `rbac.admin` methods. The audit log then shows both the worker and the person.

## WebSockets and event streams

A connection can stay open for hours. Check once with `checkOperation` before you open it. After that, let Propylon check again in the background:

<<< @/snippets/jobs.ts#connection{ts}

Propylon checks every 30 seconds. When the person loses access, it calls `onDenied` once, and there you close the connection. It also does so when a check fails.

Always call `guard.stop()` when the connection closes. You can change the time between two checks with [`cacheTtlMs`](/reference/configuration).

In an app with [several customers](/guide/tenants), `asJob` and `createConnectionGuard` also need the `tenantId`. Save it with the job.
