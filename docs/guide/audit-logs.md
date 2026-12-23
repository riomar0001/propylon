---
title: 'Read access audit logs'
description: 'Find who changed access, when and why. Query the Propylon audit log, page through entries and show them to administrators.'
---

# Read audit logs

Use the audit log to trace role assignments, permission grants and account suspensions. Each entry identifies the actor, the affected record and the time of the change.

This guide shows how to find the reason for an account suspension. Propylon records successful access changes. Your application handles logging denied requests and events such as invoice deletion.

## Record a reason

This example continues [the administration guide](/guide/administration). The administrator (`admin-1`) suspends an account (`user-1`). Both values are user IDs. Pass a request ID from your server so you can find the corresponding request later.

```ts [admin.ts]
const result = await rbac.admin.suspendUser(
  { actorId: 'admin-1', requestId: 'req-42' },
  { userId: 'user-1', reason: 'Left the company' },
);
if (!result.ok) throw new Error(result.code);
```

Keep tokens, passwords and sensitive personal details out of reasons.

## Find changes to an account

The first argument identifies the reader. The filter’s `targetId` identifies the account you are investigating. The returned `actorId` tells you who made each change. The reader needs `audit-log:view`. In a real route, replace `'admin-1'` with the authenticated user ID.

<<< @/snippets/admin.ts#audit{ts} [audit.ts]

The newest entry comes first. For the example above, look for `admin-1 suspend_user Left the company` after the timestamp.

| Information | Field or filter |
|---|---|
| Actor | Filter by `actorId`. Check `actorKind` and `onBehalfOf` for jobs. |
| Affected record | Filter by `targetId`. Inspect `target.type`, `target.id`, `before` and `after`. |
| Operation | Filter by the stored `operation`, such as `suspend_user` or `update_role`. |
| Time and reason | Read `at`, `reason` and `requestId`. The last two may be null. |

Filters combine. For example, `{ actorId: 'admin-1', targetId: 'user-1', operation: 'suspend_user' }` finds suspensions of `user-1` performed by `admin-1`. A role edit targets the role ID, so search that ID to investigate permission changes that affect all role holders.

## Load older entries

The default page size is 50. Choose a `limit` from 1 to 200. Continue with the previous page's `nextBeforeSequence` until it is `null`. The cursor excludes the last entry already shown.

<<< @/snippets/admin.ts#audit-next{ts} [audit.ts]

## Choose the right scope

In a [multi-tenant app](/guide/tenants), use the tenant context resolved by your server. Each call checks the reader in that scope.

```ts [audit.ts]
// Changes inside Acme
const tenantPage = await rbac.admin.readAuditLog(acme.data, 'admin-1', {
  limit: 20,
});

// Changes on the platform
const platformPage = await rbac.platform.admin.readAuditLog(
  'platform-1',
  { limit: 20 },
);
```

For persistent logs, use [PostgreSQL](/guide/postgres#step-4-limit-what-the-app-can-do) or [MongoDB](/guide/mongodb). The memory adapter loses entries on restart.
