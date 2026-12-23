import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

export default {
  // Next.js would otherwise write an AGENTS.md file here on every start.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // The packages are installed one folder up, next to the React app.
  turbopack: { root: fileURLToPath(new URL('..', import.meta.url)) },
} satisfies NextConfig;
