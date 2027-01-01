/**
 * Zook Astro — Procedural 2D/3D Gaussian Splatting Configuration & Budgets
 *
 * Portions of procedural biome splat budget scaling adapted from
 * Gaussian-Splat-Lite (`storm-meadow`, `infinite-meadow`, `wind-maple`, Apache-2.0).
 *
 * Centralizes multi-million-splat (`100k`..`4.0M`) adaptive budgets (WebGPU +
 * WebGL2 auto-caps) for unified SoA 3DGS (`splatPosShape` 16B + `splatAttrs` 32B
 * + EWA projected 32B + radix sort keys/vals 16B = 96B/splat, every single
 * storage buffer strictly `<= 128 MiB` at `4M`), deterministic Fibonacci shell
 * attribute generators for orbital globes, and a pub/sub telemetry store.
 */

import { useSyncExternalStore } from 'react';
import type { GraphicsSettings, TerrainDetailTierName } from '../../graphicsSettings';
import type { GpuBackendKind } from '../createWebGPURenderer';

export const SPLAT_COUNT_STEPS = [
  100_000,
  250_000,
  500_000,
  1_000_000,
  2_000_000,
  3_000_000,
  4_000_000,
] as const;

export const GROUND_SURFACE_MAX_CAPACITY = 4_000_000;
export const GROUND_CLOUD_SORT_MAX_CAPACITY = 32_768;
export const GROUND_SORT_MAX_CAPACITY = GROUND_SURFACE_MAX_CAPACITY;
export const GLOBE_CLOUD_MAX_CAPACITY = 120_000;
export const GLOBE_SURFACE_MAX_CAPACITY = 450_000;

/** Per-splat SoA VRAM bytes: 16B posShape + 32B attrs + 32B EWA projected + 16B radix sort. */
export const SOA_BYTES_PER_SPLAT = 96;
/** Largest individual storage buffer binding per splat (32B `SplatAttr` / `ProjectedSplat`). */
export const SOA_MAX_SINGLE_BUFFER_BYTES_PER_SPLAT = 32;
/** WebGPU default `maxStorageBufferBindingSize` invariant (128 MiB). */
export const WEBGPU_MAX_SINGLE_BUFFER_MIB = 128;

export function formatSplatCount(count: number): string {
  if (count >= 1_000_000) {
    const m = count / 1_000_000;
    return `${m % 1 === 0 ? m.toFixed(1) : m.toFixed(2).replace(/0$/, '')}M`;
  }
  return `${Math.round(count / 1000)}k`;
}

export function splatCountToStepIndex(count: number): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < SPLAT_COUNT_STEPS.length; i++) {
    const d = Math.abs(SPLAT_COUNT_STEPS[i] - count);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export interface SplatTierBudget {
  tier: TerrainDetailTierName;
  backend: GpuBackendKind;
  /** Unified SoA 3DGS ground + grass + canopy + mist + cloud splat capacity (`100k..4M`). */
  surfaceSplatBudget: number;
  /** Sub-cell subdivision per clipmap grid cell (`3..18`) for Rings 0..5 super-Gaussian surfels. */
  terrainSubDiv: number;
  /** Camera-centered importance-sampled curved grass blade thread count (exact multiple of 64). */
  grassBladeBudget: number;
  /** Windward mist wisps + sparkling backlit pollen/seed/ash motes (exact multiple of 64). */
  atmoDustSplats: number;
  /** Folded anisotropic leaf/frond/needle splats emitted per live LOD0 tree instance (`48..200`). */
  lod0PuffsPerTree: number;
  /** Canopy leaf cluster splats emitted per live LOD1 tree instance (`18..64`). */
  lod1PuffsPerTree: number;
  /** Backwards-compatible grass density metric (`2..16`). */
  grassTuftsPerCell: number;
  /** Backwards-compatible alias for `lod0PuffsPerTree`. */
  canopySplatsPerTree: number;
  /** Backwards-compatible sort capacity (reflects unified SoA sort capacity). */
  groundSortCapacity: number;
  /** Multi-deck cumulus & cirrus anisotropic sky cloud splats (`0` when `cloudsQuality === 'off'`). */
  groundSkyCloudSplats: number;
  /** Orbital Hero Globe volumetric cloud splats (auto-capped on WebGL2). */
  globeCloudSplats: number;
  /** Orbital Hero Globe 2DGS relief-displaced surface surfels for `'full'` mode. */
  globeSurfaceSplats: number;
  /** Orrery mini-planet WBOIT cloud splats. */
  orreryCloudSplats: number;
  /** Estimated total SoA VRAM footprint (posShape + attrs + EWA projected + radix sort, MiB). */
  vramEstimateMb: number;
}

export interface SplatTelemetrySnapshot {
  groundSurfaceSplats: number;
  groundCanopySplats: number;
  groundSkySplats: number;
  groundSortCapacity: number;
  globeCloudSplats: number;
  globeSurfaceSplats: number;
  vramEstimateMb: number;
  lastEmitMs: number;
  lastSortMs: number;
  updatedAt: number;
}

export interface GlobeCloudSplatAttributes {
  centerDir: Float32Array;
  altScale: Float32Array;
  splatSeed: Float32Array;
}

export interface GlobeSurfaceSplatAttributes {
  /** Normalized 3D unit sphere direction per surfel (`count * 3`). */
  centerDir: Float32Array;
  /** `(radius, aspect, angle, jitter)` per surfel (`count * 4`). */
  surfelMeta: Float32Array;
}

const SKY_CLOUDS_BY_TIER: Readonly<Record<TerrainDetailTierName, number>> = {
  low: 4096,
  medium: 8192,
  high: 16384,
  ultra: 32768,
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function nextPow2Below(n: number, maxPow2: number): number {
  let p = 512;
  while ((p << 1) <= n && (p << 1) <= maxPow2) p <<= 1;
  return p;
}

function floorMultiple64(n: number): number {
  return Math.max(64, Math.floor(n / 64) * 64);
}

export function resolveSplatBudget(
  settings: Pick<GraphicsSettings, 'terrainDetail' | 'cloudsQuality' | 'volumetricSplats'> &
    Partial<Pick<GraphicsSettings, 'splatCountTarget' | 'splatSizeScale'>>,
  backend: GpuBackendKind = 'webgpu'
): SplatTierBudget {
  const isWebGL2 = backend === 'webgl2';
  const cloudsOff = settings.cloudsQuality === 'off';
  const rawTarget = settings.splatCountTarget ?? 500_000;
  const maxSurface = isWebGL2 ? 500_000 : GROUND_SURFACE_MAX_CAPACITY;
  const surfaceSplatBudget = Math.round(clamp(rawTarget, 100_000, maxSurface));

  // Scale smoothly from 100k (t=0) through 4M (t=1) so 20,076 active Ring 0..5 cells always fit comfortably.
  const tLog = clamp(Math.log10(surfaceSplatBudget / 100_000) / Math.log10(40), 0, 1);
  const terrainSubDiv = Math.round(clamp(Math.sqrt(surfaceSplatBudget / 36_000), 2, 10));
  const lod0PuffsPerTree = Math.round(clamp(128 + Math.sqrt(surfaceSplatBudget / 100_000) * 34, 128, 288));
  const lod1PuffsPerTree = Math.round(clamp(40 + tLog * 64, 40, 104));
  const grassTuftsPerCell = Math.round(clamp(2 + tLog * 14, 2, 16));

  // Camera-centered importance-sampled grass blades (exact multiple of 64; leaves ample headroom for terrain + canopy + sky).
  const grassShare = 0.28 - tLog * 0.13;
  const grassBladeBudget = floorMultiple64(clamp(surfaceSplatBudget * grassShare, 24_576, 600_000));

  // Atmospheric ground mist wisps + backlit pollen/seed/ash motes (exact multiple of 64).
  const maxDust = isWebGL2 ? 8_192 : 24_576;
  const atmoDustSplats = floorMultiple64(clamp(2_048 + tLog * 22_528, 2_048, maxDust));

  const tierSky = SKY_CLOUDS_BY_TIER[settings.terrainDetail] ?? 16384;
  const scaledSky = Math.round(clamp(tierSky * (0.5 + tLog * 0.75), 4096, GROUND_CLOUD_SORT_MAX_CAPACITY));
  const skyMul = settings.cloudsQuality === 'low' ? 0.5 : 1.0;
  const groundSkyCloudSplats = cloudsOff
    ? 0
    : nextPow2Below(Math.floor(scaledSky * skyMul), GROUND_CLOUD_SORT_MAX_CAPACITY);

  const globeCloudTarget = isWebGL2
    ? Math.round(3_000 + tLog * 17_000)
    : Math.round(10_000 + tLog * 110_000);
  const globeSurfaceTarget = isWebGL2
    ? Math.round(25_000 + tLog * 95_000)
    : Math.round(60_000 + tLog * 390_000);

  return {
    tier: settings.terrainDetail,
    backend,
    surfaceSplatBudget,
    terrainSubDiv,
    grassBladeBudget,
    atmoDustSplats,
    lod0PuffsPerTree,
    lod1PuffsPerTree,
    grassTuftsPerCell,
    canopySplatsPerTree: lod0PuffsPerTree,
    groundSortCapacity: Math.max(4096, surfaceSplatBudget),
    groundSkyCloudSplats,
    globeCloudSplats: cloudsOff ? 0 : Math.min(isWebGL2 ? 20_000 : GLOBE_CLOUD_MAX_CAPACITY, globeCloudTarget),
    globeSurfaceSplats: Math.min(isWebGL2 ? 120_000 : GLOBE_SURFACE_MAX_CAPACITY, globeSurfaceTarget),
    orreryCloudSplats: cloudsOff ? 0 : isWebGL2 ? 2000 : 6000,
    vramEstimateMb: Math.max(1, Math.round((surfaceSplatBudget * SOA_BYTES_PER_SPLAT) / (1024 * 1024))),
  };
}

/** Deterministic Mulberry32 PRNG for reproducible Fibonacci distributions. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SHELL_ALTITUDES = [1.010, 1.017, 1.026] as const;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function generateGlobeCloudSplatAttributes(
  count: number,
  seed: number = 42
): GlobeCloudSplatAttributes {
  const safeCount = Math.max(0, Math.floor(count));
  const centerDir = new Float32Array(safeCount * 3);
  const altScale = new Float32Array(safeCount * 4);
  const splatSeed = new Float32Array(safeCount * 4);
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const densityScale = Math.sqrt(28_000 / Math.max(2000, safeCount));

  for (let i = 0; i < safeCount; i++) {
    const shellIdx = i % 3;
    const shellBase = SHELL_ALTITUDES[shellIdx];
    const t = (i + 0.5) / Math.max(1, safeCount);
    const y = 1 - 2 * t;
    const radXZ = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = GOLDEN_ANGLE * i + shellIdx * 2.0943951;

    const jx = (rng() - 0.5) * 0.04 * densityScale;
    const jy = (rng() - 0.5) * 0.028 * densityScale;
    const jz = (rng() - 0.5) * 0.04 * densityScale;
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

    const isCirrus = shellIdx === 2;
    const baseRadius = (isCirrus ? 0.030 : shellIdx === 1 ? 0.023 : 0.018) * densityScale;
    const latBand = Math.abs(dy);
    const stretch = (isCirrus ? 1.62 : 1.18 + (1 - latBand) * 0.28) * (0.86 + rng() * 0.34);
    const width = Math.min(0.068, Math.max(0.006, baseRadius * stretch));
    const height = Math.min(0.048, Math.max(0.005, baseRadius * (0.68 + rng() * 0.28)));
    const alt = shellBase + (rng() - 0.5) * 0.0035;

    const i4 = i * 4;
    altScale[i4] = alt;
    altScale[i4 + 1] = width;
    altScale[i4 + 2] = height;
    altScale[i4 + 3] = shellIdx;

    splatSeed[i4] = rng() * Math.PI * 2;
    splatSeed[i4 + 1] = 0.72 + rng() * 0.45;
    splatSeed[i4 + 2] = (rng() - 0.5) * 2.0;
    splatSeed[i4 + 3] = isCirrus ? 1.0 : 0.0;
  }

  return { centerDir, altScale, splatSeed };
}

/**
 * Generates deterministic Fibonacci unit-sphere 2DGS surfel attributes sized tightly
 * to `1.42 * sqrt(4 * pi / count)` so planetary surfels tile seamlessly with zero gaps.
 */
export function generateGlobeSurfaceSplatAttributes(
  count: number,
  seed: number = 1337
): GlobeSurfaceSplatAttributes {
  const safeCount = Math.max(0, Math.floor(count));
  const centerDir = new Float32Array(safeCount * 3);
  const surfelMeta = new Float32Array(safeCount * 4);
  const rng = mulberry32(seed ^ 0x517cc1b7);
  const cellRadius = Math.sqrt((4 * Math.PI) / Math.max(1000, safeCount));
  const baseRad = 1.62 * cellRadius;

  for (let i = 0; i < safeCount; i++) {
    const t = (i + 0.5) / Math.max(1, safeCount);
    const y = 1 - 2 * t;
    const radXZ = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = GOLDEN_ANGLE * i;

    const jitterAmp = cellRadius * 0.22;
    let dx = Math.cos(theta) * radXZ + (rng() - 0.5) * jitterAmp;
    let dy = y + (rng() - 0.5) * jitterAmp;
    let dz = Math.sin(theta) * radXZ + (rng() - 0.5) * jitterAmp;
    const invLen = 1 / (Math.hypot(dx, dy, dz) || 1);
    dx *= invLen;
    dy *= invLen;
    dz *= invLen;

    const i3 = i * 3;
    centerDir[i3] = dx;
    centerDir[i3 + 1] = dy;
    centerDir[i3 + 2] = dz;

    const i4 = i * 4;
    surfelMeta[i4] = baseRad * (0.94 + rng() * 0.16);
    surfelMeta[i4 + 1] = 0.88 + rng() * 0.24; // aspect
    surfelMeta[i4 + 2] = rng() * Math.PI * 2; // tangent roll angle
    surfelMeta[i4 + 3] = rng(); // color/micro jitter
  }

  return { centerDir, surfelMeta };
}

const EMPTY_TELEMETRY: SplatTelemetrySnapshot = {
  groundSurfaceSplats: 0,
  groundCanopySplats: 0,
  groundSkySplats: 0,
  groundSortCapacity: 0,
  globeCloudSplats: 0,
  globeSurfaceSplats: 0,
  vramEstimateMb: 0,
  lastEmitMs: 0,
  lastSortMs: 0,
  updatedAt: 0,
};

let telemetry: SplatTelemetrySnapshot = EMPTY_TELEMETRY;
const telemetryListeners = new Set<() => void>();

export function reportSplatTelemetry(patch: Partial<SplatTelemetrySnapshot>): void {
  telemetry = { ...telemetry, ...patch, updatedAt: performance.now() };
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
