import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { appQueryClient } from './core/api/queryClient';
import { App } from './App';
import './index.css';

(window as Window & { __runPlanetParamsGpuTest?: () => Promise<unknown> }).__runPlanetParamsGpuTest =
  async () =>
    (await import('./core/rendering/webgpu/planetGen/planetParamsGpuTest')).runPlanetParamsGpuSelfTest();

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <QueryClientProvider client={appQueryClient}>
      <App />
    </QueryClientProvider>
  </React.StrictMode>
);
