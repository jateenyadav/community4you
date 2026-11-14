import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The web app lives in client/ and builds to client/dist. /api goes to the local API (server/dev.js).
export default defineConfig({
  root: 'client',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5173, proxy: { '/api': 'http://localhost:8888' } },
  preview: { port: 4173, proxy: { '/api': 'http://localhost:8888' } },
});
