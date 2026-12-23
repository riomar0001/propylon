---
title: 'Check permissions in background jobs'
description: 'Check access again in queues, scheduled jobs and live connections, so work stops when a role expires or an account is suspended.'
---

# Background jobs and live connections

Permissions can change between a request and the work it starts. A queued export may run after a role expires. A socket may remain open after an account is suspended. Choose the point where data leaves your system and check access there.

## Background jobs

When queuing a job, store the authenticated requester’s ID and the intended tenant with the job. In the worker, load those trusted values and check the operation again immediately before starting work.

<<< @/snippets/jobs.ts#job{ts} [jobs.ts]

`actorId` identifies the worker in the audit log. `onBehalfOf` identifies the account whose access the worker uses. Pass `job.actor` to administration methods to preserve both identities. The example uses `exportInvoices` from the [extended policy](/guide/decisions#define-a-reusable-policy).

If the account has lost access, `assertAllowed` throws. Stop the export and record the denial. For long jobs, consider another check before releasing a generated download. Do not blindly retry a permission denial.

## WebSockets

Check `listInvoices` before accepting a subscription. After it succeeds, create a guard for that connection and close the socket from `onDenied`. The example logs the denial so it can run without a socket server.

<<< @/snippets/jobs.ts#connection{ts} [connections.ts]

In your application, move `guard.stop()` into the connection’s close handler. Calling it immediately cancels the timer. The interval follows `cacheTtlMs`, or 30 seconds when caching is disabled. Each scheduled check reads fresh access data.

A subscription check covers only the named operation. Authorize separate messages such as a deletion independently. In [multi-tenant apps](/guide/tenants), include `tenantId` in both job and connection options.
