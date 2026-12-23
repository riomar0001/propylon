---
title: 'Compare Node.js authorization libraries'
description: 'Compare Propylon with other authorization libraries for Node.js, and find out when a different tool fits your project better.'
aside: false
---

<script setup>
import Comparison from '../.vitepress/theme/Comparison.vue';
</script>

# Compare with other libraries

**Our choice for SaaS is Propylon**, if your product runs on Node.js and your customers manage their own people. It is the only one in this table with all six SaaS needs built in.

We make Propylon, so read this page with that in mind. The [sources](#sources) are at the end.

<Comparison />

- **Built in:** you call a method or change a setting.
- **You write the rule:** the library has the tool for it, and you describe the rule.
- **You build it:** we found nothing for it in the documentation, so it is code in your app.

## When Propylon fits

- Each customer has its own administrators, roles and users.
- What a customer may use depends on what they have paid for.
- You must be able to show who changed access, and when.
- Your server runs on Node.js, and you want to keep the data in your own PostgreSQL or MongoDB.

## When another library fits better

| Your situation | Look at |
|---|---|
| People share single documents or folders with each other | OpenFGA |
| Many services in different languages need the same answers | OpenFGA or Cerbos |
| Your team wants to review access rules as files in Git | Cerbos |
| The rules depend on the content of a record, such as "only your own drafts" | CASL |
| You want to design your own access model | Casbin |
| You have a few fixed roles and no customers to keep apart | AccessControl |
| You need a library that many others already use in production | Any of the others |

See the [installation guide](/guide/installation) to try Propylon locally.

You can also use two together. Propylon answers "Can this user edit invoices?", and CASL answers "Can this user edit this invoice?".

## Good to know

- **Casbin:** its documentation describes roles that end at a set time. The Node.js package `casbin` 5.51.1 does not contain that function, so the table says "You build it".
- **OpenFGA and Cerbos:** each one is a server that you run next to your app. The package on npm is the client for it.
- **Cerbos:** it can also log each decision that it makes. Propylon logs only changes.

## Sources

We read these pages in December 2026. Libraries change, so check them again before you decide.

- CASL 7.1.4: [introduction](https://casl.js.org/v7/en/guide/intro/), [roles with persisted permissions](https://casl.js.org/v7/en/cookbook/roles-with-persisted-permissions/)
- Casbin 5.51.1 for Node.js: [roles with domains](https://casbin.org/docs/rbac-with-domains), [roles with conditions](https://casbin.org/docs/rbac-with-conditions), [management API](https://casbin.apache.org/docs/management-api), [logging](https://casbin.apache.org/docs/log-error)
- AccessControl 3.1.7: [readme](https://github.com/onury/accesscontrol)
- OpenFGA: [custom roles](https://openfga.dev/docs/modeling/custom-roles), [entitlements](https://openfga.dev/docs/modeling/advanced/entitlements), [conditions](https://openfga.dev/docs/modeling/conditions), [list of changes](https://openfga.dev/docs/api/service/relationship-tuples/get-all-tuple-changes)
- Cerbos: [several customers](https://docs.cerbos.dev/cerbos/latest/recipes/hierarchies-and-multi-tenancy), [conditions](https://docs.cerbos.dev/cerbos/latest/policies/conditions.html), [audit log](https://docs.cerbos.dev/cerbos/latest/configuration/audit.html)
