# Store data in MongoDB

The memory storage forgets everything when your app stops. For a real app, use MongoDB or [PostgreSQL](/guide/postgres).

## Step 1: Check your server

Propylon needs a **replica set**. A single MongoDB server without one cannot save several records together, so Propylon stops with an error there.

- **MongoDB Atlas** always gives you a replica set. You have nothing to do.
- **On your computer**, one server is enough. Start it as a replica set:

```sh
docker run -d --name my-mongo -p 127.0.0.1:27017:27017 mongo:8.0 --replSet rs0
docker exec my-mongo mongosh --eval "rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'localhost:27017' }] })"
```

This server has no password. It accepts connections only from your own computer, so use it only for development. Your connection string is `mongodb://localhost:27017/my_app`.

## Step 2: Connect

Install the MongoDB driver:

```sh
npm install mongodb
```

Then use this storage in place of `createMemoryAdapter`:

<<< @/snippets/mongodb.ts#adapter{ts}

This example is for several customers. For one organization, leave out `tenancy`.

Propylon uses the database that is named in your connection string. To use another one, add `databaseName`. You can share the client with the rest of your app.

Keep all time limits. Without them, a slow or lost server can block a request for a long time.

## Step 3: Prepare the data

There is no migration to run. `seed` creates the collections and their indexes. All names start with `propylon_`.

`seed` and `bootstrapAdmin` belong in scripts that you start yourself, not in your app. They do not check who calls them, so no route may ever reach them.

- Run **`seed` at each deployment**. It adds what is missing, such as a new feature, and does not change your roles.
- Run **`bootstrapAdmin` once**, to create the first administrator. Later, it refuses to run when somebody else is a System Admin.

::: warning Do not delete the indexes
The indexes make sure that two people cannot have the same sign-in name. Without them, MongoDB accepts both.
:::

## Step 4: Limit what the app can do

Give your app its own database user with a role of its own. Then nobody can use the app to change the audit log.

| Collections | Actions for the app |
|---|---|
| `propylon_audit_log` | `find`, `insert` |
| All other `propylon_` collections | `find`, `insert`, `update`, `remove` |

Run `seed` and `bootstrapAdmin` with another user that has the role `readWrite`, because they create the indexes.

## Good to know

- **More than one server:** a removed role can work for up to 30 seconds on your other servers. [You can change that](/guide/postgres#if-you-run-more-than-one-server).
- **`CONFLICT`:** too many people changed something at the same moment. Nothing was saved. Try again.
- **Transactions are separate.** If you change an invoice and a role together, one of them can fail while the other is saved.
- **Tested versions:** MongoDB 8.0 as a replica set, with the driver `mongodb` 6.22, 7.10 and 8.0. Sharded clusters are not tested.
