import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// Emscripten's glue for the prebuilt Wiregasm engine contains guarded Node
// code paths that `require()` fs/ws/child_process. Aliasing them to a tiny
// browser stub keeps the worker bundle free of unresolvable bare imports.
const nodeStub = fileURLToPath(new URL('./src/shims/node-stub.ts', import.meta.url));

// Relative base keeps the static build relocatable: it works at the domain
// root and under a sub-path such as GitHub Pages / AiWebPorts branch proxying.
export default defineConfig({
  base: './',
  plugins: [vue()],
  resolve: {
    alias: {
      fs: nodeStub,
      'node:fs': nodeStub,
      'node:child_process': nodeStub,
      ws: nodeStub,
    },
  },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 3000,
  },
  server: { host: '0.0.0.0', port: 3000, strictPort: true },
  preview: { host: '0.0.0.0', port: 4173, strictPort: true },
});
