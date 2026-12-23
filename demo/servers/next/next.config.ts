import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

export default {
  // Next.js would otherwise write an AGENTS.md file here on every start.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // The shared folder is outside this app, so the bundler has to start higher up.
  turbopack: { root: fileURLToPath(new URL('../..', import.meta.url)) },
} satisfies NextConfig;
