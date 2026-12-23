import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { BACKENDS } from '../shared/backends.ts';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5180,
    strictPort: true,
    // The page shows the source of the servers next to it.
    fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] },
    proxy: Object.fromEntries(
      BACKENDS.map(({ key, port }) => [
        `/api/${key}/`,
        { target: `http://127.0.0.1:${port}`, rewrite: (path: string) => path.slice(`/api/${key}`.length) },
      ]),
    ),
  },
});
