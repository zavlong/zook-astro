import { QueryClient } from '@tanstack/react-query';
import { isApiError } from './client';

/** Deterministic seed generation endpoints never change for identical inputs. */
export const DETERMINISTIC_STALE_TIME_MS = 30 * 60_000;

export const queryKeys = {
  galaxy: (key: string) => ['galaxies', 'generate', key] as const,
  galaxyNeighbors: (key: string) => ['galaxies', 'neighbors', key] as const,
  compactGalaxy: (key: string) => ['galaxies', 'compact', key] as const,
  sector: (key: string) => ['sectors', 'generate', key] as const,
  sectorFast: (key: string) => ['sectors', 'generate-fast', key] as const,
  sector3D: (key: string) => ['sectors', 'generate3d', key] as const,
  colonyStats: (key: string) => ['sectors', 'colony-stats', key] as const,
  stargen: (key: string) => ['stargen', 'generate', key] as const,
  stargenPresets: () => ['stargen', 'presets'] as const,
  surfaceModel: (key: string) => ['surface', 'model', key] as const,
  surfaceSample: (key: string) => ['surface', 'sample', key] as const,
  xenobiology: (key: string) => ['surface', 'xenobiology', key] as const,
};

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 15 * 60_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (isApiError(error)) {
            if (
              error.status === 400 ||
              error.status === 401 ||
              error.status === 403 ||
              error.status === 404 ||
              error.status === 409
            ) {
              return false;
            }
          }
          return failureCount < 2;
        },
      },
      mutations: {
        retry: false,
      },
    },
  });
}

export const appQueryClient = createAppQueryClient();
