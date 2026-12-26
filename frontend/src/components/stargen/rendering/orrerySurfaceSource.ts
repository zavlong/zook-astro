/**
 * Zook Astro — Stage 3 Unified Orrery Surface Source
 *
 * Flips `getOrrerySurfaceSource()` onto the shared `RGBA16F` `texture_2d_array`
 * tile atlas (`PlanetTileAtlas`) via `packPlanetParams()`, breaking the legacy
 * `orrery → modal → orrery` CPU worker baking loop.
 */

import { useEffect, useState } from 'react';
import { useThree } from '@react-three/fiber';
import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
} from '../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import {
  getOrCreateRendererPlanetAtlas,
  type EnsuredBodyAtlasResult,
  type RendererPlanetAtlas,
} from '../../../core/rendering/webgpu/planetGen';

export type OrrerySurfaceSourceResult =
  | {
      kind: 'tile-atlas';
      atlas: RendererPlanetAtlas;
      ensured: EnsuredBodyAtlasResult;
    }
  | {
      kind: 'fallback';
      atlas: null;
      ensured: null;
    };

/**
 * Resolves the authoritative surface source for an Orrery planet or moon.
 * When a WebGPU backend is active, ensures all 6 root cube-sphere tiles exist
 * in the shared `RGBA16F` tile atlas via `packPlanetParams()`.
 */
export async function getOrrerySurfaceSource(
  renderer: unknown,
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  zone?: RealisticPlanetaryZone | null,
  stars?: RealisticStarNode[] | null
): Promise<OrrerySurfaceSourceResult> {
  const atlas = await getOrCreateRendererPlanetAtlas(renderer);
  if (!atlas) {
    return { kind: 'fallback', atlas: null, ensured: null };
  }
  const ensured = atlas.ensureBodyRootTiles(planet, moon, zone, stars, { pin: false });
  return { kind: 'tile-atlas', atlas, ensured };
}

/**
 * React Three Fiber hook returning the shared `RendererPlanetAtlas` attached
 * to the current `<WebGPUCanvas>` renderer (or `null` on WebGL2 fallback).
 */
export function useRendererPlanetAtlas(capacity?: number): RendererPlanetAtlas | null {
  const gl = useThree((state) => state.gl);
  const [atlas, setAtlas] = useState<RendererPlanetAtlas | null>(null);

  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    let retryTimer: number | null = null;

    const tryAcquire = () => {
      getOrCreateRendererPlanetAtlas(gl, capacity ? { capacity } : undefined).then((resolved) => {
        if (cancelled) return;
        if (resolved) {
          setAtlas(resolved);
          return;
        }
        const backend = (gl as { backend?: { isWebGPUBackend?: boolean } })?.backend;
        if (backend?.isWebGPUBackend && attempts < 4) {
          attempts += 1;
          retryTimer = window.setTimeout(tryAcquire, 150);
        }
      });
    };

    tryAcquire();
    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
    };
  }, [gl, capacity]);

  return atlas;
}
