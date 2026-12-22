# Your first check

In about ten minutes you will have a small program with two people, one role and one feature. You will ask whether Ben may do something, and then switch the feature off and ask again.

You need Node.js 20 or later. You do not need a database.

## Set up a project

Propylon is not on npm yet, so you first build the package yourself. Run this in the Propylon folder. It creates the file `propylon-0.1.0.tgz`:

```sh
npm pack
```

Now create an empty folder next to it for your project. Run these commands in the new folder:

```sh
npm init -y
npm pkg set type=module
npm install ../project-propylon/propylon-0.1.0.tgz
```

Create a file with the name `app.js`. You will add the code of each step below to the end of this file. (It also works as TypeScript. See [Use it with TypeScript](#use-it-with-typescript).)

## Step 1: Describe your app

First, say which features your app has and what your server can do with them.

<<< @/snippets/tutorial.ts#describe{ts}

- `defineCatalog` lists the **features**. This app has one: invoices.
- `defineOperations` lists what your **server can do**. Each operation names the permissions it needs. To edit an invoice, a person needs both `view` and `edit`.

`view` always comes first in the list, because nobody can work with something that they may not see.

## Step 2: Create the first administrator

Somebody has to give out the first role. That is Ada.

<<< @/snippets/tutorial.ts#setup{ts}

- `createMemoryAdapter` keeps all data in memory. It is gone when the program ends, which is fine for now.
- `seed` prepares the empty storage.
- `bootstrapAdmin` makes Ada the first System Admin.
- `createRbac` gives you `rbac`, the object that you use from now on.

## Step 3: Add Ben

Ada creates a role with the name "Clerk" and gives it to Ben.

<<< @/snippets/tutorial.ts#ben{ts}

The first argument, `'ada'`, is **the person who makes the change**. Propylon checks that Ada may do this. If you wrote `'ben'` there, the change would be refused.

These methods do not throw when a change is refused. They return `ok: false` and a `code` with the reason. That is why the example looks at `ok` each time.

## Step 4: Ask

<<< @/snippets/tutorial.ts#ask{ts}

Run the program:

```sh
node app.js
```

It prints:

<<< @/snippets/tutorial-ask.txt{txt}

Ben may edit, because the Clerk role says so. Ben may not delete, and the answer names the permission that is missing. `httpStatus` is the status that your server can send back.

## Step 5: Switch the feature off

Imagine that something is wrong with invoices, and you want to stop everybody from using them for now. You do not have to change any role. Ada switches the feature off:

<<< @/snippets/tutorial.ts#switch-off{ts}

Run the program again. At the end, it now also prints:

<<< @/snippets/tutorial-switch-off.txt{txt}

Ben is still a Clerk, but the role gives him nothing while the feature is off. When Ada switches it back on, everybody can work as before.

`expectedVersion` protects you when two people change the same thing at the same time. [Manage users and roles](/guide/administration#when-two-people-edit-the-same-thing) explains it.

::: details The complete file
<<< @/snippets/tutorial.ts{ts}
:::

## Use it with TypeScript

In a TypeScript project, a wrong name is an error in your editor. Try to change `'editInvoice'` to `'editInvoce'`.

You need TypeScript 5.4 or later. Switch on `strict` and `exactOptionalPropertyTypes` in your `tsconfig.json`.

## What next?

- [How Propylon decides](/guide/decisions) explains what happens behind `checkOperation`.
- [Protect your routes](/guide/http) puts the check in front of your web server.
- [Store data in PostgreSQL](/guide/postgres) replaces the memory storage.
