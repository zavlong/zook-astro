import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vitejs.dev/config/
export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
  ],
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    esbuildOptions: {
      target: 'esnext',
    },
  },
  build: {
    target: 'esnext',
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/three/') ||
            id.includes('node_modules\\three\\') ||
            id.includes('three/webgpu') ||
            id.includes('three/tsl')
          ) {
            return 'vendor-three';
          }
          if (id.includes('@react-three') || id.includes('three-stdlib')) {
            return 'vendor-r3f';
          }
          if (id.includes('lucide-react')) {
            return 'vendor-icons';
          }
          if (
            id.includes('surfaceGenMath') ||
            id.includes('goldbergTileGrid')
          ) {
            return 'surface-math';
          }
          if (
            id.includes('/core/generation/') ||
            id.includes('\\core\\generation\\')
          ) {
            return 'astro-core';
          }
        },
      },
    },
  },
  server: {
    port: 3000,
    host: true,
    open: false,
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
    },
    watch: {
      ignored: ['**/release/**'],
    },
  },
});
