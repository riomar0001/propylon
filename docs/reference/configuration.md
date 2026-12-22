# Configuration

`createRbac` checks every setting and throws at once when one is wrong or unknown.

<<< @/snippets/config.ts#config{ts}

## Settings

| Setting | Values | Default |
|---|---|---|
| `tenancy` | `'single'`, `'multi'` | Required |
| `catalog` | The result of `defineCatalog` | Required |
| `operations` | The result of `defineOperations`, for the same catalog | Required |
| `storage` | An adapter for the same tenancy | Required |
| `removalPolicy` | `'strict'`: people take away only what they hold. `'open'`: the permission for the method is enough | `'strict'` |
| `ownerPolicy` | `'none'`, `'protected'`, `'sole'` | `'protected'` |
| `cacheTtlMs` | 0 to 86 400 000. `0` turns the cache off | 30 000 |
| `cache.mode` | `'local'`, `'shared'` | `'local'` |
| `cache.maxEntries` | 1 to 10 000 000 for each process | 10 000 |
| `cache.store` | An external cache, only with `'shared'` | None |
| `supportAccess` | `'consent'`, `'notify'`. Only with `'multi'` | `'consent'` |
| `clock` | An object with `now()` and `monotonicMs()` | The system clock |
| `onError` | Receives the cause of each internal failure | `console.error` |

## Owner policies

| Policy | Meaning |
|---|---|
| `none` | The owner has no special protection |
| `protected` | Nobody can suspend the owner or take the system role from them |
| `sole` | As `protected`, and nobody else can get the system role |

## Cache modes

`local` answers from the memory of the process. Removed access can work in another process until `cacheTtlMs` ends.

`shared` asks the store for the current revision at each check, so a change in any process counts at once. With `cache.store` you can keep the entries in an external cache such as Redis. It needs `get`, `set` and `delete`, and it must respect the lifetime that `set` receives.

## Catalog options

`defineCatalog(features, options)` accepts these fields for each feature:

| Field | Meaning | Default |
|---|---|---|
| `name` | The name for people | Required |
| `description` | A longer text | Empty |
| `defaultStatus` | The state when `seed` first creates the feature | `'off'` |
| `defaultTenantStatus` | Many tenants only: the state until a tenant chooses | `'off'` |

A feature key uses lowercase letters, digits and hyphens, and starts with a letter.

`options.actions` replaces the list of actions. It must contain `create`, `edit`, `delete` and the base action. `options.baseAction` names the base action, which is `'view'` by default.
