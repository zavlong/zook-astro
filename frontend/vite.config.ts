import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const rootDir = dirname(fileURLToPath(import.meta.url));

function gameSubpathDevRewrite(): Plugin {
  return {
    name: 'game-subpath-dev-rewrite',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const rawUrl = req.url ?? '';
        const [pathname, search] = rawUrl.split('?');
        const isGameRoute =
          pathname === '/game' ||
          pathname === '/game/' ||
          (pathname.startsWith('/game/') &&
            !pathname.startsWith('/game/index.html') &&
            !/\.[a-zA-Z0-9]+$/.test(pathname));
        if (isGameRoute) {
          req.url = search ? `/game/index.html?${search}` : '/game/index.html';
        }
        next();
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  base: process.env.ELECTRON_BUILD ? './' : '/',
  plugins: [
    gameSubpathDevRewrite(),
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
      input: {
        main: resolve(rootDir, 'index.html'),
        game: resolve(rootDir, 'game/index.html'),
      },
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules\\react\\') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules\\react-dom\\') ||
            id.includes('node_modules/scheduler/') ||
            id.includes('node_modules\\scheduler\\')
          ) {
            return 'vendor-react';
          }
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
