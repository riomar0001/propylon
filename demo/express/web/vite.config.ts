import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { API_PORT, WEB_PORT } from '../demo.ts';

export default defineConfig({
  plugins: [react()],
  server: {
    port: WEB_PORT,
    strictPort: true,
    proxy: { '/api': `http://127.0.0.1:${API_PORT}` },
  },
});
