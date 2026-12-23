# Installation

Use Node.js 20 or newer for your app. To run the example directly from the repository, skip installation and go to [Quick start](/guide/getting-started).

## 1. Choose your app folder

For an existing project, open the folder containing its `package.json`. For a new project, run these commands from the parent folder of the Propylon checkout.

```sh
mkdir my-app
cd my-app
npm init -y
npm pkg set type=module
```

The examples use ES modules. If your existing project uses CommonJS, use `.mjs` for the two example files and change the import to `./access.mjs`.

## 2. Install one copy

### From npm

Once a release is published, run this in your app folder.

```sh
npm install propylon
```

### From a local checkout

Before the first release, or to test local changes, open a second terminal in the Propylon repository and run

```sh
npm ci
npm pack --pack-destination ../my-app
```

Replace `../my-app` with your app folder if it lives elsewhere. The pack command builds the library. Back in the app terminal, install the filename npm printed.

```sh
npm install ./propylon-0.1.0.tgz
```

## 3. Verify the import

Run this in your app folder. It should print `function`.

```sh
node -e "import('propylon').then(m => console.log(typeof m.createRbac))"
```

| Problem | What to check |
|---|---|
| npm reports E404 | Use the local checkout until the package is available |
| npm reports ENOENT | Confirm the archive name and folder match the output of `npm pack` |
| Cannot find package | Run `npm ls propylon` in the app folder and repeat the install there if missing |

TypeScript declarations are included. Use TypeScript 5.4 or newer with strict mode enabled.

[Create your first access rules](/guide/getting-started#set-up-your-own-app)
