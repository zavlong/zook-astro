import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { appQueryClient } from './core/api/queryClient';
import { App } from './App';
import './index.css';

type DebugWindow = Window & {
  __runPlanetParamsGpuTest?: () => Promise<unknown>;
  __runTileAtlasGpuTest?: () => Promise<unknown>;
};

const dbgWin = window as DebugWindow;
dbgWin.__runPlanetParamsGpuTest = async () =>
  (await import('./core/rendering/webgpu/planetGen/planetParamsGpuTest')).runPlanetParamsGpuSelfTest();
dbgWin.__runTileAtlasGpuTest = async () =>
  (await import('./core/rendering/webgpu/planetGen/tileAtlasGpuTest')).runTileAtlasGpuSelfTest();

const isTileAtlasDebug =
  new URLSearchParams(window.location.search).get('tileAtlasDebug') === '1';

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);

if (isTileAtlasDebug) {
  import('./core/rendering/webgpu/planetGen/TileAtlasDebugView').then(({ TileAtlasDebugView }) => {
    root.render(<TileAtlasDebugView />);
  });
} else {
  root.render(
    <React.StrictMode>
      <QueryClientProvider client={appQueryClient}>
        <App />
      </QueryClientProvider>
    </React.StrictMode>
  );
}
