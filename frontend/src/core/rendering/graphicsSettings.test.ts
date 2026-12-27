import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_GRAPHICS_SETTINGS,
  GRAPHICS_PRESETS,
  GRAPHICS_SETTINGS_STORAGE_KEY,
  applyGraphicsPreset,
  cloudsQualityToInt,
  computeEffectivePixelRatio,
  getGraphicsSettings,
  packTerrainGraphicsFlags,
  resetGraphicsSettings,
  subscribeGraphicsSettings,
  terrainDetailToTier,
  textureResolutionToTier,
  updateGraphicsSettings,
} from './graphicsSettings';

describe('graphicsSettings store', () => {
  beforeEach(() => {
    try {
      localStorage.removeItem(GRAPHICS_SETTINGS_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    resetGraphicsSettings();
  });

  it('applies presets and switches to custom when individual fields diverge', () => {
    expect(getGraphicsSettings().preset).toBe('high');
    applyGraphicsPreset('ultra');
    expect(getGraphicsSettings().preset).toBe('ultra');
    expect(getGraphicsSettings().lodDistanceScale).toBe(GRAPHICS_PRESETS.ultra.lodDistanceScale);
    expect(getGraphicsSettings().textureResolution).toBe('ultra');

    updateGraphicsSettings({ lodDistanceScale: 1.15 });
    expect(getGraphicsSettings().preset).toBe('custom');
    expect(getGraphicsSettings().lodDistanceScale).toBe(1.15);

    // Restoring the exact matching quality field returns to the preset name
    updateGraphicsSettings({ lodDistanceScale: GRAPHICS_PRESETS.ultra.lodDistanceScale });
    expect(getGraphicsSettings().preset).toBe('ultra');
  });

  it('clamps out-of-range numeric settings safely and ignores NaN', () => {
    updateGraphicsSettings({
      resolutionScale: 99,
      lodDistanceScale: 0.01,
      propDensity: -4,
      walkSpeedScale: Number.NaN,
      mouseSensitivity: 10,
    });
    const s = getGraphicsSettings();
    expect(s.resolutionScale).toBe(2.0);
    expect(s.lodDistanceScale).toBe(0.4);
    expect(s.propDensity).toBe(0.0);
    expect(s.walkSpeedScale).toBe(DEFAULT_GRAPHICS_SETTINGS.walkSpeedScale);
    expect(s.mouseSensitivity).toBe(2.0);
  });

  it('packs texture, terrain, and water tiers into the bitfield cleanly', () => {
    const lowFlags = packTerrainGraphicsFlags({
      ...DEFAULT_GRAPHICS_SETTINGS,
      textureResolution: 'low',
      terrainDetail: 'low',
      waterQuality: 'low',
    });
    expect(lowFlags).toBe(0);

    const ultraFlags = packTerrainGraphicsFlags({
      ...DEFAULT_GRAPHICS_SETTINGS,
      textureResolution: 'ultra',
      terrainDetail: 'medium',
      waterQuality: 'high',
    });
    expect(ultraFlags & 3).toBe(3);
    expect((ultraFlags >> 4) & 3).toBe(1);
    expect((ultraFlags >> 8) & 1).toBe(1);

    expect(textureResolutionToTier('medium')).toBe(1);
    expect(terrainDetailToTier('ultra')).toBe(3);
    expect(cloudsQualityToInt('off')).toBe(0);
    expect(cloudsQualityToInt('low')).toBe(1);
    expect(cloudsQualityToInt('high')).toBe(2);
  });

  it('computes effective pixel ratio properly and notifies subscribers', () => {
    expect(computeEffectivePixelRatio({ resolutionScale: 0.75 }, 2.0)).toBe(0.75);
    expect(computeEffectivePixelRatio({ resolutionScale: 1.25 }, 1.0)).toBe(1.0);
    expect(computeEffectivePixelRatio({ resolutionScale: 1.25 }, 2.0)).toBe(1.25);
    expect(computeEffectivePixelRatio({ resolutionScale: 1.75 }, 2.0)).toBe(1.75);

    let hits = 0;
    const unsub = subscribeGraphicsSettings(() => {
      hits += 1;
    });
    applyGraphicsPreset('low');
    updateGraphicsSettings({ showFpsCounter: true });
    unsub();
    applyGraphicsPreset('high');
    expect(hits).toBe(2);
  });

  it('persists updated settings to localStorage', () => {
    const store = new Map<string, string>();
    const prev = (globalThis as { localStorage?: Storage }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
      },
    });
    try {
      applyGraphicsPreset('medium');
      updateGraphicsSettings({ walkSpeedScale: 1.5, showFpsCounter: true });
      const raw = globalThis.localStorage.getItem(GRAPHICS_SETTINGS_STORAGE_KEY);
      expect(raw).toBeTruthy();
      const parsed = JSON.parse(raw!);
      expect(parsed.preset).toBe('medium');
      expect(parsed.walkSpeedScale).toBe(1.5);
      expect(parsed.showFpsCounter).toBe(true);
    } finally {
      if (prev === undefined) {
        delete (globalThis as { localStorage?: Storage }).localStorage;
      } else {
        Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prev });
      }
    }
  });
});
