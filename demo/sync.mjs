// Each demo is a complete project that you can copy on its own. These files are the same in several
// of them: edit them in express/, then run this script. The demo tests fail when a copy differs.
import { cp, glob, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const ALL = ['server/{access,store}.ts', 'tsconfig.json', 'web/**/*.*'];
const COPIES = {
  fastify: ALL,
  hono: ALL,
  next: ALL,
  nest: ALL,
  // The other files of this demo know about organizations.
  'multi-tenant': [
    'tsconfig.json',
    'web/{index.html,vite.config.ts}',
    'web/public/*',
    'web/src/{main.tsx,api.ts,nav.ts,ui.tsx,style.css}',
    'web/src/pages/{SignIn,Records,Roles,UserAccounts}.tsx',
  ],
};
const root = fileURLToPath(new URL('.', import.meta.url));

async function filesIn(demo, patterns) {
  const files = new Map();
  for await (const file of glob(patterns, { cwd: root + demo })) {
    files.set(file, await readFile(`${root}${demo}/${file}`, 'base64'));
  }
  return files;
}

export async function findDifferences() {
  const differences = [];
  for (const [demo, patterns] of Object.entries(COPIES)) {
    const original = await filesIn('express', patterns);
    const copy = await filesIn(demo, patterns);
    for (const file of new Set([...original.keys(), ...copy.keys()])) {
      if (original.get(file) !== copy.get(file)) differences.push(`${demo}/${file}`);
    }
  }
  return differences;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const path of await findDifferences()) {
    const file = path.slice(path.indexOf('/') + 1).replaceAll('\\', '/');
    const isRemoved = !(await filesIn('express', [file])).size;
    if (isRemoved) await rm(root + path);
    else await cp(`${root}express/${file}`, root + path, { recursive: true });
  }
}
