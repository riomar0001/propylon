# Result codes

A denied check has a `code` and an `httpStatus`. A failed method of `rbac.admin` or `rbac.platform` has the same two fields, and sometimes `details`.

A check gives only four of these codes: `UNAUTHENTICATED`, `ACCOUNT_SUSPENDED`, `MISSING_PERMISSIONS` and `INTERNAL_ERROR`.

| Code | Status | Meaning |
|---|---|---|
| `UNAUTHENTICATED` | 401 | No user ID |
| `ACCOUNT_SUSPENDED` | 403 | The account is suspended |
| `MISSING_PERMISSIONS` | 403 | A permission is missing, or the person does not belong to the tenant |
| `OUTLASTS_GIVER` | 403 | The new access would last longer than the access of the giver |
| `SYSTEM_ROLE_RESTRICTED` | 403 | Only a System Admin can do this |
| `SELF_MODIFICATION` | 403 | People cannot change their own access |
| `OWN_ROLE` | 403 | People cannot edit a role that they hold |
| `NOT_FOUND` | 404 | The record does not exist, or this person may not know about it |
| `LAST_ADMIN` | 409 | The last permanent System Admin must stay |
| `OWNER_PROTECTED` | 409 | The `ownerPolicy` protects the owner |
| `CORE_FEATURE_LOCKED` | 409 | A core feature must stay on |
| `SYSTEM_ROLE_READ_ONLY` | 409 | Nobody can edit or delete the system role |
| `ROLE_IN_USE` | 409 | People still hold the role |
| `DEFAULT_ROLE` | 409 | You cannot delete the default role |
| `VERSION_CONFLICT` | 409 | Somebody saved first. Load the record again |
| `CONFLICT` | 409 | Too many changes at the same moment. Try again |
| `ALREADY_EXISTS` | 409 | The record exists, for example the same sign-in name |
| `INVALID_PERMISSIONS` | 422 | The permission set has an unknown feature or action |
| `INVALID_PERIOD` | 422 | An instant is wrong, or the end is not after the start |
| `INVALID_INPUT` | 422 | A field is missing, wrong or unknown |
| `INTERNAL_ERROR` | 500 | The store or the library failed. The cause is in `onError` |

`details` is for your server. Before you send a failure to a client, pass it through `toErrorBody`. It keeps the code, a safe message and the missing permissions.
