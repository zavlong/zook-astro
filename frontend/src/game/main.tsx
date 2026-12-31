import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { appQueryClient } from '../core/api/queryClient';
import { preloadCustomSurfaceMaps } from '../core/rendering/webgpu/planetGen/customSurfaceMapCache';
import '../index.css';
import { GameApp } from './GameApp';

// Eagerly decode Earth's pre-programmed heightmap so the 3D/2D surface opens instantly.
void preloadCustomSurfaceMaps({
  heightmapUrl: '/assets/planets/earth_heightmap.jpg',
  seaLevel: 0.556,
});

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <QueryClientProvider client={appQueryClient}>
        <GameApp />
      </QueryClientProvider>
    </StrictMode>
  );
}
