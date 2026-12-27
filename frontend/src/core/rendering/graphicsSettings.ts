/**
 * Zook Astro — Reactive Graphics & Display Settings Store
 *
 * Persisted in `localStorage` under `'zk:graphics-settings:v1'`.
 * Zero Three.js or DOM hard dependencies (SSR/jsdom safe) so pure rendering
 * helpers, Three.js WebGPU renderers, raw WGSL canvases, and React UI all
 * consume the exact same live settings snapshot.
 */

import { useSyncExternalStore } from 'react';

export type GraphicsPresetId = 'low' | 'medium' | 'high' | 'ultra';
export type GraphicsPresetOrCustom = GraphicsPresetId | 'custom';
export type TextureResolutionTierName = 'low' | 'medium' | 'high' | 'ultra';
export type TerrainDetailTierName = 'low' | 'medium' | 'high' | 'ultra';
export type CloudsQualityName = 'off' | 'low' | 'high' | 'ultra';
export type WaterQualityName = 'low' | 'high';

export interface SdfQualityConfig {
  maxSteps: number;
  resolutionScale: number;
  caveDetailDistM: number;
  enableAo: boolean;
  enableSoftShadows: boolean;
}

export interface CloudQualityConfig {
  enabled: boolean;
  resolutionScale: number;
  marchSteps: number;
  lightSteps: number;
  enableCirrus: boolean;
}

export interface GraphicsSettings {
  preset: GraphicsPresetOrCustom;
  /** DPR cap multiplier (`0.5`..`2.0`). */
  resolutionScale: number;
  /** Controls atlas mip bias & procedural terrain micro-detail reach/sharpness. */
  textureResolution: TextureResolutionTierName;
  /** Live multiplier for tree, city, rock, shrub & iceberg LOD distances (`0.4`..`2.0`). */
  lodDistanceScale: number;
  /** Live density multiplier for trees, shrubs, rocks, icebergs & marine flora (`0.0`..`1.5`). */
  propDensity: number;
  /** Controls SDF terrain raymarch steps, resolution scale, cave detail reach, AO & shadows. */
  terrainDetail: TerrainDetailTierName;
  /** Controls 3D volumetric cloud march resolution, steps, light steps & cirrus layer. */
  cloudsQuality: CloudsQualityName;
  /** Controls multi-octave animated wave normals on water surface. */
  waterQuality: WaterQualityName;
  /** Toggles the live rolling FPS overlay pill. */
  showFpsCounter: boolean;
  /** First-person WASD walking speed multiplier (`0.5`..`2.0`). */
  walkSpeedScale: number;
  /** First-person mouse-look sensitivity multiplier (`0.4`..`2.0`). */
  mouseSensitivity: number;
}

export type GraphicsQualityFields = Pick<
  GraphicsSettings,
  | 'resolutionScale'
  | 'textureResolution'
  | 'lodDistanceScale'
  | 'propDensity'
  | 'terrainDetail'
  | 'cloudsQuality'
  | 'waterQuality'
>;

export const GRAPHICS_SETTINGS_STORAGE_KEY = 'zk:graphics-settings:v1';

export const GRAPHICS_PRESETS: Readonly<Record<GraphicsPresetId, GraphicsQualityFields>> = {
  low: {
    resolutionScale: 0.75,
    textureResolution: 'low',
    lodDistanceScale: 0.5,
    propDensity: 0.35,
    terrainDetail: 'low',
    cloudsQuality: 'low',
    waterQuality: 'low',
  },
  medium: {
    resolutionScale: 1.0,
    textureResolution: 'medium',
    lodDistanceScale: 0.8,
    propDensity: 0.7,
    terrainDetail: 'medium',
    cloudsQuality: 'low',
    waterQuality: 'high',
  },
  high: {
    resolutionScale: 1.25,
    textureResolution: 'high',
    lodDistanceScale: 1.0,
    propDensity: 1.0,
    terrainDetail: 'high',
    cloudsQuality: 'high',
    waterQuality: 'high',
  },
  ultra: {
    resolutionScale: 1.75,
    textureResolution: 'ultra',
    lodDistanceScale: 1.6,
    propDensity: 1.35,
    terrainDetail: 'ultra',
    cloudsQuality: 'ultra',
    waterQuality: 'high',
  },
};

export const DEFAULT_GRAPHICS_SETTINGS: GraphicsSettings = {
  preset: 'high',
  ...GRAPHICS_PRESETS.high,
  showFpsCounter: false,
  walkSpeedScale: 1.0,
  mouseSensitivity: 1.0,
};

const TEXTURE_TIERS: readonly TextureResolutionTierName[] = ['low', 'medium', 'high', 'ultra'];
const TERRAIN_TIERS: readonly TerrainDetailTierName[] = ['low', 'medium', 'high', 'ultra'];
const CLOUD_TIERS: readonly CloudsQualityName[] = ['off', 'low', 'high', 'ultra'];
const WATER_TIERS: readonly WaterQualityName[] = ['low', 'high'];
const PRESET_IDS: readonly GraphicsPresetId[] = ['low', 'medium', 'high', 'ultra'];

function clampNum(v: unknown, lo: number, hi: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(lo, Math.min(hi, v));
}

function pickEnum<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

function matchesPreset(s: GraphicsQualityFields, p: GraphicsQualityFields): boolean {
  return (
    Math.abs(s.resolutionScale - p.resolutionScale) < 1e-4 &&
    s.textureResolution === p.textureResolution &&
    Math.abs(s.lodDistanceScale - p.lodDistanceScale) < 1e-4 &&
    Math.abs(s.propDensity - p.propDensity) < 1e-4 &&
    s.terrainDetail === p.terrainDetail &&
    s.cloudsQuality === p.cloudsQuality &&
    s.waterQuality === p.waterQuality
  );
}

function detectMatchingPreset(s: GraphicsQualityFields): GraphicsPresetOrCustom {
  for (const id of PRESET_IDS) {
    if (matchesPreset(s, GRAPHICS_PRESETS[id])) return id;
  }
  return 'custom';
}

function sanitizeSettings(raw: Partial<GraphicsSettings> | null | undefined): GraphicsSettings {
  const base = DEFAULT_GRAPHICS_SETTINGS;
  const r = raw ?? {};
  const quality: GraphicsQualityFields = {
    resolutionScale: Math.round(clampNum(r.resolutionScale, 0.5, 2.0, base.resolutionScale) * 100) / 100,
    textureResolution: pickEnum(r.textureResolution, TEXTURE_TIERS, base.textureResolution),
    lodDistanceScale: Math.round(clampNum(r.lodDistanceScale, 0.4, 2.0, base.lodDistanceScale) * 100) / 100,
    propDensity: Math.round(clampNum(r.propDensity, 0.0, 1.5, base.propDensity) * 100) / 100,
    terrainDetail: pickEnum(r.terrainDetail, TERRAIN_TIERS, base.terrainDetail),
    cloudsQuality: pickEnum(r.cloudsQuality, CLOUD_TIERS, base.cloudsQuality),
    waterQuality: pickEnum(r.waterQuality, WATER_TIERS, base.waterQuality),
  };
  return {
    preset: detectMatchingPreset(quality),
    ...quality,
    showFpsCounter: typeof r.showFpsCounter === 'boolean' ? r.showFpsCounter : base.showFpsCounter,
    walkSpeedScale: Math.round(clampNum(r.walkSpeedScale, 0.5, 2.0, base.walkSpeedScale) * 100) / 100,
    mouseSensitivity: Math.round(clampNum(r.mouseSensitivity, 0.4, 2.0, base.mouseSensitivity) * 100) / 100,
  };
}

function readPersistedSettings(): GraphicsSettings {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_GRAPHICS_SETTINGS;
    const raw = localStorage.getItem(GRAPHICS_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_GRAPHICS_SETTINGS;
    return sanitizeSettings(JSON.parse(raw) as Partial<GraphicsSettings>);
  } catch {
    return DEFAULT_GRAPHICS_SETTINGS;
  }
}

function persistSettings(s: GraphicsSettings): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(GRAPHICS_SETTINGS_STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* ignore storage quota / privacy mode errors */
  }
}

let currentSettings: GraphicsSettings = readPersistedSettings();
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((fn) => fn());
}

export function getGraphicsSettings(): GraphicsSettings {
  return currentSettings;
}

export function subscribeGraphicsSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function updateGraphicsSettings(patch: Partial<GraphicsSettings>): GraphicsSettings {
  const next = sanitizeSettings({ ...currentSettings, ...patch });
  currentSettings = next;
  persistSettings(next);
  emit();
  return next;
}

export function applyGraphicsPreset(preset: GraphicsPresetId): GraphicsSettings {
  const fields = GRAPHICS_PRESETS[preset];
  const next: GraphicsSettings = {
    ...currentSettings,
    preset,
    ...fields,
  };
  currentSettings = next;
  persistSettings(next);
  emit();
  return next;
}

export function resetGraphicsSettings(): GraphicsSettings {
  currentSettings = { ...DEFAULT_GRAPHICS_SETTINGS };
  persistSettings(currentSettings);
  emit();
  return currentSettings;
}

export function useGraphicsSettings(): GraphicsSettings {
  return useSyncExternalStore(
    subscribeGraphicsSettings,
    getGraphicsSettings,
    () => DEFAULT_GRAPHICS_SETTINGS
  );
}

export function textureResolutionToTier(res: TextureResolutionTierName): 0 | 1 | 2 | 3 {
  switch (res) {
    case 'low': return 0;
    case 'medium': return 1;
    case 'high': return 2;
    case 'ultra': return 3;
  }
}

export function terrainDetailToTier(d: TerrainDetailTierName): 0 | 1 | 2 | 3 {
  switch (d) {
    case 'low': return 0;
    case 'medium': return 1;
    case 'high': return 2;
    case 'ultra': return 3;
  }
}

export function cloudsQualityToInt(q: CloudsQualityName): 0 | 1 | 2 | 3 {
  switch (q) {
    case 'off': return 0;
    case 'low': return 1;
    case 'high': return 2;
    case 'ultra': return 3;
  }
}

/**
 * Pure SDF terrain raymarch quality derivation from `settings.terrainDetail`.
 */
export function deriveSdfQualityConfig(
  settings: Pick<GraphicsSettings, 'terrainDetail'>
): SdfQualityConfig {
  switch (settings.terrainDetail) {
    case 'low':
      return { maxSteps: 64, resolutionScale: 0.65, caveDetailDistM: 1000, enableAo: false, enableSoftShadows: false };
    case 'medium':
      return { maxSteps: 96, resolutionScale: 0.85, caveDetailDistM: 1800, enableAo: true, enableSoftShadows: false };
    case 'high':
      return { maxSteps: 128, resolutionScale: 1.0, caveDetailDistM: 2500, enableAo: true, enableSoftShadows: true };
    case 'ultra':
      return { maxSteps: 160, resolutionScale: 1.0, caveDetailDistM: 3500, enableAo: true, enableSoftShadows: true };
  }
}

/**
 * Pure 3D volumetric cloud quality derivation from `settings.cloudsQuality`.
 */
export function deriveCloudQualityConfig(
  settings: Pick<GraphicsSettings, 'cloudsQuality'>
): CloudQualityConfig {
  switch (settings.cloudsQuality) {
    case 'off':
      return { enabled: false, resolutionScale: 0.5, marchSteps: 0, lightSteps: 0, enableCirrus: false };
    case 'low':
      return { enabled: true, resolutionScale: 0.5, marchSteps: 24, lightSteps: 3, enableCirrus: false };
    case 'high':
      return { enabled: true, resolutionScale: 0.75, marchSteps: 44, lightSteps: 4, enableCirrus: true };
    case 'ultra':
      return { enabled: true, resolutionScale: 1.0, marchSteps: 64, lightSteps: 6, enableCirrus: true };
  }
}

/**
 * Packs terrain/water/texture/SDF quality tiers into a single `i32` uniform slot
 * (`u.anchorCell.w`):
 *   bits 0..1: `textureResolution` tier (`0..3`)
 *   bits 4..5: `terrainDetail` tier (`0..3`)
 *   bit  8   : `waterQuality === 'high'` (`0 | 1`)
 *   bit  11  : `sdfShadowsEnabled` (`0` on low/medium, `1` on high/ultra)
 *   bit  12  : `sdfAoEnabled` (`0` on low, `1` on medium/high/ultra)
 */
export function packTerrainGraphicsFlags(settings: GraphicsSettings): number {
  const texTier = textureResolutionToTier(settings.textureResolution);
  const terrainTier = terrainDetailToTier(settings.terrainDetail);
  const waterHigh = settings.waterQuality === 'high' ? 1 : 0;
  const sdfCfg = deriveSdfQualityConfig(settings);
  const sdfShadows = sdfCfg.enableSoftShadows ? 1 : 0;
  const sdfAo = sdfCfg.enableAo ? 1 : 0;
  return (
    (texTier & 3) |
    ((terrainTier & 3) << 4) |
    (waterHigh << 8) |
    (sdfShadows << 11) |
    (sdfAo << 12)
  );
}

/**
 * Effective canvas pixel ratio combining the device DPR with `resolutionScale`.
 * Lowers DPR below `1.0` smoothly when requested; allows up to `2.0` on Ultra.
 */
export function computeEffectivePixelRatio(
  settings: Pick<GraphicsSettings, 'resolutionScale'>,
  devicePixelRatio: number = 1
): number {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const scale = clampNum(settings.resolutionScale, 0.5, 2.0, 1.25);
  return Math.max(0.5, Math.min(2.0, scale <= 1.0 ? scale : Math.min(dpr, scale)));
}
