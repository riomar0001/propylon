---
title: 'Result codes and HTTP statuses'
description: 'Every Propylon result code with its HTTP status, what caused it and what to do next.'
---

# Result codes

When Propylon says no, it gives you a `code` with the reason and an `httpStatus` that your server can send.

## When you check access

`checkOperation` and the guards use only these four codes:

| Code | Status | What it means | What to do |
|---|---|---|---|
| `UNAUTHENTICATED` | 401 | Nobody is signed in | Send the person to the sign-in page |
| `ACCOUNT_SUSPENDED` | 403 | The account is blocked | An administrator can reactivate it |
| `MISSING_PERMISSIONS` | 403 | A permission is missing, the feature is closed, or the person is not a member | Use [`explain`](/guide/decisions#find-out-why) to find the reason |
| `INTERNAL_ERROR` | 500 | Something broke, for example the database | Look at the error in [`onError`](/reference/configuration) |

## When you change access

The methods of `rbac.admin` and `rbac.platform` can also return the codes below. Some results have `details` with more information.

**Not allowed**

| Code | Status | What it means |
|---|---|---|
| `SELF_MODIFICATION` | 403 | You cannot change your own access |
| `OWN_ROLE` | 403 | You cannot edit a role that you have yourself |
| `OUTLASTS_GIVER` | 403 | You cannot give access that lasts longer than your own |
| `SYSTEM_ROLE_RESTRICTED` | 403 | Only a System Admin can do this |
| `OWNER_PROTECTED` | 409 | The owner is protected. See [Owner policies](/reference/configuration#owner-policies) |
| `LAST_ADMIN` | 409 | This would remove the last System Admin without an end date |
| `SYSTEM_ROLE_READ_ONLY` | 409 | Nobody can edit or delete the System Admin role |
| `CORE_FEATURE_LOCKED` | 409 | The features for managing access must stay `on` |
| `PREREQUISITE_REQUIRED` | 409 | Open the [required features](/guide/decisions#a-feature-can-require-another-feature) first. `details.requires` lists them |

**Something is in the way**

| Code | Status | What it means | What to do |
|---|---|---|---|
| `VERSION_CONFLICT` | 409 | Somebody else saved first | [Load it again](/guide/administration#when-two-people-edit-the-same-thing) |
| `CONFLICT` | 409 | Too many changes at the same moment | Try again |
| `ALREADY_EXISTS` | 409 | There is one already, such as a user with this sign-in name | Use another name, or change the existing one |
| `ROLE_IN_USE` | 409 | People still have this role | Take it away from them first |
| `DEFAULT_ROLE` | 409 | The default role cannot be deleted | Make another role the default first |
| `NOT_FOUND` | 404 | It does not exist, or the person may not know about it | Check the ID |

**The input is wrong**

| Code | Status | What it means |
|---|---|---|
| `INVALID_INPUT` | 422 | A field is missing, wrong or unknown |
| `INVALID_PERMISSIONS` | 422 | The permissions contain an unknown feature or action |
| `INVALID_PERIOD` | 422 | A time is wrong or has no time zone, or the end is not after the start |

::: warning Do not send `details` to the browser
They are for your server only. Pass the result through [`toErrorBody`](/guide/http#let-an-administrator-change-roles) first. It keeps what is safe to show.
:::
