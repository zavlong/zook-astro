import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { appQueryClient } from '../core/api/queryClient';
import '../index.css';
import { GameApp } from './GameApp';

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
