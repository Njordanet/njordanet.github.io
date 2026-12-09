import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  root: 'admin-app',
  base: '/assets/admin/',
  build: {
    outDir: '../public/assets/admin',
    emptyOutDir: true,
    manifest: true,
    rollupOptions: {
      input: fileURLToPath(new URL('./admin-app/src/main.tsx', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
      '/media': 'http://127.0.0.1:8787',
      '/njorda.css': 'http://127.0.0.1:8787',
      '/blog.css': 'http://127.0.0.1:8787',
      '/blog': 'http://127.0.0.1:8787',
    },
  },
});
