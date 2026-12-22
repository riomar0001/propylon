# Installation

You need **Node.js 20 or later**. Check your version:

```sh
node --version
```

## 1. Create a project

Skip this step if you have one. Create the folder `my-app` **next to** the Propylon folder:

```sh
mkdir my-app
cd my-app
npm init -y
npm pkg set type=module
```

## 2. Build the Propylon package

Propylon is not on npm yet, so you build the package yourself. Run this **in the Propylon folder**:

```sh
npm install
npm pack --pack-destination ../my-app
```

This puts the file `propylon-0.1.0.tgz` into `my-app`.

## 3. Install it

Run this **in `my-app`**:

```sh
npm install ./propylon-0.1.0.tgz
```

## 4. Check that it works

```sh
node -e "import('propylon').then(() => console.log('Propylon is installed'))"
```

You should see `Propylon is installed`.

**Next:** [Quick start](/guide/getting-started)

## If something goes wrong

| Message | What to do |
|---|---|
| `Cannot find package 'propylon'` | You are in the wrong folder, or step 3 is missing |
| `ENOENT ... propylon-0.1.0.tgz` | The file is not in this folder. Repeat step 2 |
| `Cannot use import statement outside a module` | Run `npm pkg set type=module` |

## With TypeScript

Use TypeScript 5.4 or later, with `"strict": true` in your `tsconfig.json`. The types are included.
