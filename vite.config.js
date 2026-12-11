import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 5173, open: false },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 5000, // Rapier ships its WASM inlined (~4 MB)
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('rapier3d')) return 'rapier';
          if (id.includes('node_modules/three')) return 'three';
        },
      },
    },
  },
});
