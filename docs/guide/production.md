# Before production

Propylon decides who may do an operation. The points on this page stay with your app.

## Decide and record

| Decision | Setting | Default |
|---|---|---|
| Who may take access away | `removalPolicy` | Only people who hold that access |
| How strong the owner is protected | `ownerPolicy` | The owner keeps the system role |
| The role of new users | A role with `isDefault: true` | None |
| How long removed access can still work | `cacheTtlMs` | 30 seconds |
| Support access to a tenant | `supportAccess` | A Tenant Admin approves |
| How long you keep the audit log | Your legal duties | You decide |

## Your app must do this

- **Sign-in, sessions and rate limits.** End the sessions of a person after you suspend them.
- **Rules for single records.** An example is "authors edit only their own drafts". Check them after Propylon allows the operation.
- **Logs of denied requests and of reading.** The audit log holds changes only.
- **Protection of the audit log against the database owner.** Propylon has no method to change an entry, but it does not sign the entries.
- **Lists of users.** The library has no method that lists them.
- **Data of a closed tenant.** `closed` is final and stops all access, but it deletes nothing.

## Check before you go live

- `seed` runs at each deployment, and no route can reach `propylon/setup`.
- One test calls `assertAllRoutesDeclared`, and one test pins the catalog.
- The database role of the app cannot change `propylon_audit_log`.
- `onError` sends errors to your log.
- You know how to use `recoverAdmin` when no administrator can sign in.
