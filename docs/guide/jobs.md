# Jobs and live connections

A route checks access once, when the request arrives. Some work lives longer than that.

## Background jobs

A person can lose access between the moment they start a job and the moment it runs. Check again when the job runs:

<<< @/snippets/jobs.ts#job{ts}

- `actorId` is the worker. `onBehalfOf` is the person, and Propylon checks the access of that person.
- Pass `job.actor` to the methods of `rbac.admin`. The audit log then shows both identities.
- In a multi-tenant app, `asJob` also needs `tenantId`. Save it with the job.

## Live connections

A WebSocket or an event stream can stay open for hours. The guard checks the operation again at each cache period, which is 30 seconds by default.

<<< @/snippets/jobs.ts#connection{ts}

Check the operation once yourself before you open the connection. The guard calls `onDenied` one time at most, also when a check fails or takes too long.
