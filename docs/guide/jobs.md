# Background jobs and WebSockets

A person can lose access while something is still running. So check again.

## Background jobs

Check when the job **starts to run**, not only when somebody asks for it:

<<< @/snippets/jobs.ts#job{ts}

- `onBehalfOf` is the person who started the job. Propylon checks this person.
- `actorId` is a name for your worker.

If the job changes roles, pass `job.actor` as the first argument of the `rbac.admin` methods. The audit log then shows both names.

## WebSockets

Check once with `checkOperation` before you open the connection. Then let Propylon check again every 30 seconds:

<<< @/snippets/jobs.ts#connection{ts}

Close the connection in `onDenied`. Call `guard.stop()` when the connection closes.

With [several customers](/guide/tenants), both also need a `tenantId`.
