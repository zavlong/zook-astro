/**
 * Zook Astro — Procedural 2D/3D Gaussian Splatting Configuration & Budgets
 *
 * Portions of procedural biome splat budget scaling adapted from
 * Gaussian-Splat-Lite (`storm-meadow`, `infinite-meadow`, `wind-maple`, Apache-2.0).
 *
 * Centralizes multi-million-splat (`250k`..`20.0M`) adaptive budgets (WebGPU +
 * WebGL2 auto-caps) for unified SoA 3DGS (`splatPosShape` 16B + `splatAttrs` 32B
 * + EWA projected 32B + radix sort keys/vals 16B = 96B/splat), silky 5-deck
 * orbital clouds (up to `450k`), JWST/Hubble micro-splat nebulae (up to `1.2M`),
 * deterministic Fibonacci shell attribute generators, and a pub/sub telemetry store.
 */

import { useSyncExternalStore } from 'react';
import type { GraphicsSettings, TerrainDetailTierName } from '../../graphicsSettings';
import type { GpuBackendKind } from '../createWebGPURenderer';

export const SPLAT_COUNT_STEPS = [
  250_000,
  500_000,
  1_000_000,
  2_000_000,
  4_000_000,
  8_000_000,
  12_000_000,
  16_000_000,
  20_000_000,
] as const;

export const GROUND_SURFACE_MAX_CAPACITY = 20_000_000;
export const GROUND_CLOUD_SORT_MAX_CAPACITY = 32_768;
export const GROUND_SORT_MAX_CAPACITY = GROUND_SURFACE_MAX_CAPACITY;
export const GLOBE_CLOUD_MAX_CAPACITY = 450_000;
export const GLOBE_SURFACE_MAX_CAPACITY = 450_000;
export const NEBULA_MAX_CAPACITY = 1_200_000;

/** Per-splat SoA VRAM bytes: 16B posShape + 32B attrs + 32B EWA projected + 16B radix sort. */
export const SOA_BYTES_PER_SPLAT = 96;
/** Largest individual storage buffer binding per splat (32B `SplatAttr` / `ProjectedSplat`). */
export const SOA_MAX_SINGLE_BUFFER_BYTES_PER_SPLAT = 32;
/** WebGPU baseline default `maxStorageBufferBindingSize` (128 MiB -> 4M; elevated up to 1024 MiB -> 20M+). */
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
  /** Unified SoA 3DGS ground + grass + canopy + wood + shrub + dust + cloud splat capacity (`250k..20M`). */
  surfaceSplatBudget: number;
  /** Sub-cell subdivision per clipmap grid cell (`2..10`) for Rings 0..5 super-Gaussian surfels. */
  terrainSubDiv: number;
  /** Front-frustum curved grass blade / bare-world micro-pebble budget (up to `12M`, exact multiple of 64). */
  grassBladeBudget: number;
  /** Hero tree trunk & branch wood 3DGS budget (`10%` of `surfaceSplatBudget`, exact multiple of 64). */
  heroWoodCap: number;
  /** Understory shrub, fern & bush 3DGS budget (`10%` of `surfaceSplatBudget`, exact multiple of 64). */
  shrubSplatCap: number;
  /** Depth-sorted volumetric 3DGS nebula splat budget (`250k..1.2M` WebGPU, `30k..80k` WebGL2). */
  nebulaSplats: number;
  /** Sweeping ground dust streamers + sunlit backlit pollen/seed flecks (`8_192..65_536`, exact multiple of 64). */
  atmoDustSplats: number;
  /** Crisp micro-leaf / needle / leaflet splats emitted per closest LOD0 hero tree (`900..6,000`). */
  lod0PuffsPerTree: number;
  /** Canopy leaf cluster splats emitted per mid-range LOD1 tree instance (`180..480`). */
  lod1PuffsPerTree: number;
  /** Backwards-compatible grass density metric (`2..16`). */
  grassTuftsPerCell: number;
  /** Backwards-compatible alias for `lod0PuffsPerTree`. */
  canopySplatsPerTree: number;
  /** Backwards-compatible sort capacity (reflects unified SoA sort capacity). */
  groundSortCapacity: number;
  /** Ultra-soft wispy cloud-edge fringe splats over raymarched clouds (`8_192..32_768`; `0` when `'off'`). */
  groundSkyCloudSplats: number;
  /** Orbital Hero Globe silky 5-deck volumetric cloud splats (`80k..450k` WebGPU, `12k..48k` WebGL2). */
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
  deviceMaxSplats?: number;
  deviceMaxStorageBindingMiB?: number;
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
  low: 12_288,
  medium: 16_384,
  high: 24_576,
  ultra: 32_768,
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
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
  const isFullMode = settings.volumetricSplats === 'full';
  const rawTarget = settings.splatCountTarget ?? 500_000;
  const maxSurface = isWebGL2 ? 500_000 : GROUND_SURFACE_MAX_CAPACITY;
  const surfaceSplatBudget = Math.round(clamp(rawTarget, 250_000, maxSurface));

  // Smooth log-scale factor across [250k..20M] (WebGPU) and [250k..500k] (WebGL2).
  const tLog = clamp(Math.log10(surfaceSplatBudget / 250_000) / Math.log10(80), 0, 1);
  const tLogGl2 = clamp(Math.log10(surfaceSplatBudget / 250_000) / Math.log10(2), 0, 1);

  // Rings 0..5 terrain subdivision (`2..10`) leaves generous headroom for grass, micro-leaves, wood & shrubs.
  const terrainSubDiv = Math.round(clamp(Math.sqrt(surfaceSplatBudget / 60_000), 2, 10));
  const lod0PuffsPerTree = Math.round(clamp(900 + tLog * 5_100, 900, 6_000));
  const lod1PuffsPerTree = Math.round(clamp(180 + tLog * 300, 180, 480));
  const grassTuftsPerCell = Math.round(clamp(2 + tLog * 14, 2, 16));

  // Front-frustum grass blades / bare-world micro-pebbles: scales up to 12M ('hybrid') / 10M ('full') at 20M.
  const grassShare = isFullMode ? 0.50 : 0.60;
  const grassCap = isFullMode ? 10_000_000 : 12_000_000;
  const grassBladeBudget = floorMultiple64(clamp(surfaceSplatBudget * grassShare, 122_880, grassCap));

  // Hero tree wood (10%) & understory shrubs (10%), exact multiples of 64.
  const heroWoodCap = floorMultiple64(surfaceSplatBudget * 0.10);
  const shrubSplatCap = floorMultiple64(surfaceSplatBudget * 0.10);

  // JWST / Hubble micro-splat volumetric nebulae (`250k..1.2M` WebGPU, `30k..80k` WebGL2).
  const nebulaSplats = isWebGL2
    ? Math.round(30_000 + tLogGl2 * 50_000)
    : Math.round(250_000 + tLog * (NEBULA_MAX_CAPACITY - 250_000));

  // Sweeping ground dust streamers + sunlit backlit pollen flecks (`8_192..65_536` WebGPU, `8_192..16_384` WebGL2).
  const maxDust = isWebGL2 ? 16_384 : 65_536;
  const atmoDustSplats = floorMultiple64(
    clamp(8_192 + (isWebGL2 ? tLogGl2 * 8_192 : tLog * (65_536 - 8_192)), 8_192, maxDust)
  );

  // Subtle wispy cloud-edge fringes over raymarched volumetric clouds (`8_192..32_768`).
  const tierSky = SKY_CLOUDS_BY_TIER[settings.terrainDetail] ?? 24_576;
  const skyScale = 0.65 + tLog * 0.45;
  const skyQualMul = settings.cloudsQuality === 'low' ? 0.70 : 1.0;
  const skyMax = Math.min(isWebGL2 ? 16_384 : 32_768, GROUND_CLOUD_SORT_MAX_CAPACITY);
  const groundSkyCloudSplats = cloudsOff
    ? 0
    : floorMultiple64(clamp(tierSky * skyScale * skyQualMul, 8_192, skyMax));

  // Silky 5-deck orbital volumetric clouds (`80k..450k` WebGPU, `12k..48k` WebGL2).
  const globeCloudTarget = isWebGL2
    ? Math.round(12_000 + tLogGl2 * 36_000)
    : Math.round(80_000 + tLog * (GLOBE_CLOUD_MAX_CAPACITY - 80_000));
  const globeSurfaceTarget = isWebGL2
    ? Math.round(30_000 + tLogGl2 * 90_000)
    : Math.round(80_000 + tLog * (GLOBE_SURFACE_MAX_CAPACITY - 80_000));

  return {
    tier: settings.terrainDetail,
    backend,
    surfaceSplatBudget,
    terrainSubDiv,
    grassBladeBudget,
    heroWoodCap,
    shrubSplatCap,
    nebulaSplats,
    atmoDustSplats,
    lod0PuffsPerTree,
    lod1PuffsPerTree,
    grassTuftsPerCell,
    canopySplatsPerTree: lod0PuffsPerTree,
    groundSortCapacity: Math.max(4096, surfaceSplatBudget),
    groundSkyCloudSplats,
    globeCloudSplats: cloudsOff ? 0 : Math.min(isWebGL2 ? 48_000 : GLOBE_CLOUD_MAX_CAPACITY, globeCloudTarget),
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

const SHELL_ALTITUDES = [1.009, 1.014, 1.019, 1.025, 1.032] as const;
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
  const shellCount = SHELL_ALTITUDES.length;
  const densityScale = Math.sqrt(90_000 / Math.max(4_000, safeCount));

  for (let i = 0; i < safeCount; i++) {
    const shellIdx = i % shellCount;
    const shellBase = SHELL_ALTITUDES[shellIdx];
    const t = (i + 0.5) / Math.max(1, safeCount);
    const y = 1 - 2 * t;
    const radXZ = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = GOLDEN_ANGLE * i + shellIdx * 1.2566371;

    const jx = (rng() - 0.5) * 0.026 * densityScale;
    const jy = (rng() - 0.5) * 0.018 * densityScale;
    const jz = (rng() - 0.5) * 0.026 * densityScale;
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

    const isCirrus = shellIdx === shellCount - 1;
    const baseRadius = (0.012 + shellIdx * 0.0028) * densityScale;
    const latBand = Math.abs(dy);
    const stretch = (isCirrus ? 2.65 : 1.42 + shellIdx * 0.22 + (1 - latBand) * 0.34) * (0.86 + rng() * 0.28);
    const width = Math.min(0.064, Math.max(0.003, baseRadius * stretch));
    const height = Math.min(0.036, Math.max(0.002, baseRadius * (0.56 + rng() * 0.28)));
    const alt = shellBase + (rng() - 0.5) * 0.0016;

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
 * to `1.62 * sqrt(4 * pi / count)` so planetary surfels tile seamlessly with zero gaps.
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
    surfelMeta[i4 + 1] = 0.88 + rng() * 0.24;
    surfelMeta[i4 + 2] = rng() * Math.PI * 2;
    surfelMeta[i4 + 3] = rng();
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
  deviceMaxSplats: 0,
  deviceMaxStorageBindingMiB: 0,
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
