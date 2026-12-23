// Each demo is a complete project that you can copy on its own. These files are the same in all of
// them: edit them in express/, then run this script. The demo tests fail when a copy differs.
import { cp, glob, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const SHARED = ['server/access.ts', 'server/store.ts', 'tsconfig.json', 'web'];
const COPIES = ['fastify', 'hono', 'next', 'nest'];
const root = fileURLToPath(new URL('.', import.meta.url));

async function filesIn(demo) {
  const files = new Map();
  for await (const file of glob(['server/{access,store}.ts', 'tsconfig.json', 'web/**/*.*'], { cwd: root + demo })) {
    files.set(file, await readFile(`${root}${demo}/${file}`, 'base64'));
  }
  return files;
}

export async function findDifferences() {
  const original = await filesIn('express');
  const differences = [];
  for (const demo of COPIES) {
    const copy = await filesIn(demo);
    for (const file of new Set([...original.keys(), ...copy.keys()])) {
      if (original.get(file) !== copy.get(file)) differences.push(`${demo}/${file}`);
    }
  }
  return differences;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const demo of COPIES) {
    await rm(`${root}${demo}/web`, { recursive: true, force: true });
    for (const path of SHARED) await cp(`${root}express/${path}`, `${root}${demo}/${path}`, { recursive: true });
  }
}
