/**
 * Zook Astro — Hybrid Procedural Volumetric Gaussian Splatting Configuration
 *
 * Centralizes adaptive quality-tier budgets (WebGPU + WebGL2 auto-cap),
 * deterministic Fibonacci shell attribute generation for orbital cloud splats,
 * and a lightweight pub/sub telemetry store for the HUD & `?splatDebug=1` sandbox.
 */

import { useSyncExternalStore } from 'react';
import type { GraphicsSettings, TerrainDetailTierName } from '../../graphicsSettings';
import type { GpuBackendKind } from '../createWebGPURenderer';

export interface SplatTierBudget {
  tier: TerrainDetailTierName;
  backend: GpuBackendKind;
  /** Power-of-2 capacity for GPU bitonic-sorted ground canopy + sky cloud splats. */
  groundSortCapacity: number;
  /** Canopy puffs emitted per live LOD0/LOD1 tree instance. */
  canopySplatsPerTree: number;
  /** Sky-dome cumulus & cirrus Gaussian puffs (0 when `cloudsQuality === 'off'`). */
  groundSkyCloudSplats: number;
  /** Orbital Hero Globe volumetric cloud splats (auto-capped on WebGL2). */
  globeCloudSplats: number;
  /** Orrery mini-planet WBOIT cloud splats (Phase 2 ready). */
  orreryCloudSplats: number;
}

export interface SplatTelemetrySnapshot {
  groundCanopySplats: number;
  groundSkySplats: number;
  groundSortCapacity: number;
  globeCloudSplats: number;
  lastEmitMs: number;
  lastSortMs: number;
  updatedAt: number;
}

export interface GlobeCloudSplatAttributes {
  /** Normalized 3D unit sphere direction per splat (`count * 3`). */
  centerDir: Float32Array;
  /** `(altRadius, width, height, shellIdx)` per splat (`count * 4`). */
  altScale: Float32Array;
  /** `(phase, densityBias, curl, puffType)` per splat (`count * 4`). */
  splatSeed: Float32Array;
}

const GROUND_BY_TIER: Readonly<
  Record<
    TerrainDetailTierName,
    { sortCap: number; perTree: number; skyClouds: number; globeGpu: number; globeGl2: number; orreryGpu: number; orreryGl2: number }
  >
> = {
  low: { sortCap: 16384, perTree: 8, skyClouds: 2048, globeGpu: 6000, globeGl2: 3000, orreryGpu: 2000, orreryGl2: 1000 },
  medium: { sortCap: 32768, perTree: 12, skyClouds: 4096, globeGpu: 14000, globeGl2: 6000, orreryGpu: 4000, orreryGl2: 1500 },
  high: { sortCap: 65536, perTree: 16, skyClouds: 8192, globeGpu: 28000, globeGl2: 10000, orreryGpu: 6000, orreryGl2: 2000 },
  ultra: { sortCap: 131072, perTree: 24, skyClouds: 12288, globeGpu: 56000, globeGl2: 14000, orreryGpu: 8000, orreryGl2: 3000 },
};

export const GLOBE_CLOUD_MAX_CAPACITY = 56000;
export const GROUND_SORT_MAX_CAPACITY = 131072;

export function resolveSplatBudget(
  settings: Pick<GraphicsSettings, 'terrainDetail' | 'cloudsQuality' | 'volumetricSplats'>,
  backend: GpuBackendKind = 'webgpu'
): SplatTierBudget {
  const spec = GROUND_BY_TIER[settings.terrainDetail] ?? GROUND_BY_TIER.high;
  const isWebGL2 = backend === 'webgl2';
  const cloudsOff = settings.cloudsQuality === 'off';
  const skyMul = settings.cloudsQuality === 'low' ? 0.5 : 1.0;

  return {
    tier: settings.terrainDetail,
    backend,
    groundSortCapacity: spec.sortCap,
    canopySplatsPerTree: spec.perTree,
    groundSkyCloudSplats: cloudsOff ? 0 : Math.floor(spec.skyClouds * skyMul),
    globeCloudSplats: cloudsOff ? 0 : isWebGL2 ? spec.globeGl2 : spec.globeGpu,
    orreryCloudSplats: cloudsOff ? 0 : isWebGL2 ? spec.orreryGl2 : spec.orreryGpu,
  };
}

/** Deterministic Mulberry32 PRNG for reproducible Fibonacci cloud distributions. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SHELL_ALTITUDES = [1.011, 1.019, 1.029] as const;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/**
 * Generates deterministic stratified spherical Gaussian cloud puff attributes
 * using a golden-angle Fibonacci lattice across 3 altitude shells with subtle
 * tangential jitter and wind-aligned anisotropic stretch.
 */
export function generateGlobeCloudSplatAttributes(
  count: number,
  seed: number = 42
): GlobeCloudSplatAttributes {
  const safeCount = Math.max(0, Math.floor(count));
  const centerDir = new Float32Array(safeCount * 3);
  const altScale = new Float32Array(safeCount * 4);
  const splatSeed = new Float32Array(safeCount * 4);
  const rng = mulberry32(seed ^ 0x9e3779b9);

  // Scale puff footprint inversely with sqrt(count) so density stays balanced across tiers.
  const densityScale = Math.sqrt(28000 / Math.max(2000, safeCount));

  for (let i = 0; i < safeCount; i++) {
    const shellIdx = i % 3;
    const shellBase = SHELL_ALTITUDES[shellIdx];
    const t = (i + 0.5) / Math.max(1, safeCount);
    const y = 1 - 2 * t;
    const radXZ = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = GOLDEN_ANGLE * i + shellIdx * 2.0943951;

    // Subtle tangent jitter to break up regular spiral harmonics.
    const jx = (rng() - 0.5) * 0.045 * densityScale;
    const jy = (rng() - 0.5) * 0.03 * densityScale;
    const jz = (rng() - 0.5) * 0.045 * densityScale;
    let dx = Math.cos(theta) * radXZ + jx;
    let dy = y + jy;
    let dz = Math.sin(theta) * radXZ + jz;
    const invLen = 1 / (Math.hypot(dx, dy, dz) || 1);
    dx *= invLen;
    dy *= invLen;
    dz *= invLen;

    const i3 = i * 3;
    centerDir[i3] = dx;
    centerDir[i3 + 1] = dy;
    centerDir[i3 + 2] = dz;

    // High cirrus shell (shell 2) is wider & more stretched along zonal winds.
    // Sized tightly to golden-angle spacing (~0.021 at 28k puffs) so clouds hug the planet
    // silhouette with crisp gaps revealing continents & oceans beneath.
    const isCirrus = shellIdx === 2;
    const baseRadius = (isCirrus ? 0.032 : shellIdx === 1 ? 0.025 : 0.020) * densityScale;
    const latBand = Math.abs(dy);
    const stretch = (isCirrus ? 1.65 : 1.2 + (1 - latBand) * 0.28) * (0.85 + rng() * 0.35);
    const width = Math.min(0.072, baseRadius * stretch);
    const height = Math.min(0.052, baseRadius * (0.66 + rng() * 0.28));
    const alt = shellBase + (rng() - 0.5) * 0.004;

    const i4 = i * 4;
    altScale[i4] = alt;
    altScale[i4 + 1] = width;
    altScale[i4 + 2] = height;
    altScale[i4 + 3] = shellIdx;

    splatSeed[i4] = rng() * Math.PI * 2; // phase
    splatSeed[i4 + 1] = 0.72 + rng() * 0.45; // densityBias
    splatSeed[i4 + 2] = (rng() - 0.5) * 2.0; // curl
    splatSeed[i4 + 3] = isCirrus ? 1.0 : 0.0; // puffType (0 = cumulus, 1 = cirrus)
  }

  return { centerDir, altScale, splatSeed };
}

const EMPTY_TELEMETRY: SplatTelemetrySnapshot = {
  groundCanopySplats: 0,
  groundSkySplats: 0,
  groundSortCapacity: 0,
  globeCloudSplats: 0,
  lastEmitMs: 0,
  lastSortMs: 0,
  updatedAt: 0,
};

let telemetry: SplatTelemetrySnapshot = EMPTY_TELEMETRY;
const telemetryListeners = new Set<() => void>();

export function reportSplatTelemetry(patch: Partial<SplatTelemetrySnapshot>): void {
  telemetry = {
    ...telemetry,
    ...patch,
    updatedAt: performance.now(),
  };
  telemetryListeners.forEach((fn) => fn());
}

export function getSplatTelemetry(): SplatTelemetrySnapshot {
  return telemetry;
}

export function useSplatTelemetry(): SplatTelemetrySnapshot {
  return useSyncExternalStore(
    (cb) => {
      telemetryListeners.add(cb);
      return () => {
        telemetryListeners.delete(cb);
      };
    },
    getSplatTelemetry,
    () => EMPTY_TELEMETRY
  );
}
