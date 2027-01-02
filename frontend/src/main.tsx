import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { appQueryClient } from './core/api/queryClient';
import { App } from './App';
import './index.css';

type DebugWindow = Window & {
  __runPlanetParamsGpuTest?: () => Promise<unknown>;
  __runTileAtlasGpuTest?: () => Promise<unknown>;
  __runStage3PointQueryTest?: () => Promise<unknown>;
  __runStage5TerrainParityTest?: () => Promise<unknown>;
};

const dbgWin = window as DebugWindow;
dbgWin.__runPlanetParamsGpuTest = async () =>
  (await import('./core/rendering/webgpu/planetGen/planetParamsGpuTest')).runPlanetParamsGpuSelfTest();
dbgWin.__runTileAtlasGpuTest = async () =>
  (await import('./core/rendering/webgpu/planetGen/tileAtlasGpuTest')).runTileAtlasGpuSelfTest();
dbgWin.__runStage3PointQueryTest = async () => {
  const mod = await import('./core/rendering/webgpu/planetGen');
  const p = mod.EARTH_LIKE_PLANET_PARAMS;
  const pal = {
    oceanDeepHex: '#072452', oceanShallowHex: '#1d7db8', landLowHex: '#8a7154',
    landHighHex: '#5a504d', floraHex: '#2f6e3c', iceHex: '#dce9f7', cloudHex: '#f1f5f9',
    atmoHex: '#60a5fa', starColorHex: '#fff4e6', defaultCloudCoverage: 0.45,
    atmosphereOpacity: 0.55, freezingPointK: 273.15, hasBiosphere: true,
    biosphereTier: 'terrestrial-complex' as const, hasTerrestrialFlora: true, hasMarineFlora: true,
    hasLiquid: true,
    isMolten: false, isNoSurface: false, isIcy: false, solventKey: 'H2O',
  };
  return mod.queryPlanetPointGpu(12.5, 42.0, p, pal, { pressureBar: 1.0, gravityG: 1.0 } as never, null);
};
dbgWin.__runStage5TerrainParityTest = async () =>
  (await import('./core/rendering/webgpu/planetGen/stage5TerrainGpuTest')).runStage5TerrainParityTest();

const isTileAtlasDebug =
  new URLSearchParams(window.location.search).get('tileAtlasDebug') === '1';
const isSplatDebug =
  new URLSearchParams(window.location.search).get('splatDebug') === '1';

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);

if (isSplatDebug) {
  import('./core/rendering/webgpu/splats/SplatDebugView').then(({ SplatDebugView }) => {
    root.render(<SplatDebugView />);
  });
} else if (isTileAtlasDebug) {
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
