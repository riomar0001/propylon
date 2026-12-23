# How Propylon decides

Propylon asks three questions. The first "no" ends the check.

<ol class="path">
  <li><strong>Is the person signed in, and is the account active?</strong><span>If not: <code>UNAUTHENTICATED</code> or <code>ACCOUNT_SUSPENDED</code></span></li>
  <li><strong>Is the feature switched on?</strong><span>If not: <code>MISSING_PERMISSIONS</code></span></li>
  <li><strong>Does a role or a grant allow it?</strong><span>If not: <code>MISSING_PERMISSIONS</code></span></li>
  <li><strong>The person may do it.</strong><span><code>allowed: true</code></span></li>
</ol>

If something breaks, for example the database, the answer is also no. The code is then `INTERNAL_ERROR`.

## A feature has three states

| State | Who can use it |
|---|---|
| `on` | Everybody whose role allows it |
| `internal` | System Admins only. Good for a feature that you still test |
| `off` | Nobody |

Switching a feature off does not change any role. Switch it on again, and everybody has the same access as before.

## A person can have several roles

The permissions add up. A role never takes a permission away.

## Access can end by itself

Give a role or a grant a `period`:

```ts
period: {
  startsAt: '2030-07-01T00:00:00Z',
  endsAt: '2030-07-15T00:00:00Z',
}
```

- Without `startsAt`, access starts now. Without `endsAt`, it never ends.
- Access stops exactly at `endsAt`.
- Always write the time zone, such as `Z` or `+02:00`.

## Some operations need no permission

`access` says who may do an operation:

<<< @/snippets/start.ts#access{ts}

| `access` | Who may do it |
|---|---|
| `'public'` | Everybody, even without signing in |
| `'signed-in'` | Every person with an active account |
| `'permission'` | People who have all permissions in `require` |
| `'system-admin'` | System Admins only |

In `require`, `'view'` always comes first. Nobody can work with something that they may not see.

## Find out why

To investigate a denial, call `explain` with the affected user’s ID. In production, `requestedBy` must identify a System Admin.

<<< @/snippets/jobs.ts#explain{ts}

```txt
invoices:view { granted: false, featureState: 'on', sources: [] }
invoices:edit { granted: false, featureState: 'on', sources: [] }
```

The feature is on, but `sources` is empty. So no role or grant gives the user either permission.

Do not show this result to normal users.
