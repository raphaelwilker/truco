import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5173 },
  // The engine is consumed as TS source through the workspace symlink; vite transpiles it.
  optimizeDeps: { exclude: ['@truco/engine'] },
  build: { chunkSizeWarningLimit: 2000 },
});
