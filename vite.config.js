import { defineConfig } from 'vite';
export default defineConfig({
  worker: { format: 'es' },
  build: { target: 'es2020', chunkSizeWarningLimit: 900 },
});
