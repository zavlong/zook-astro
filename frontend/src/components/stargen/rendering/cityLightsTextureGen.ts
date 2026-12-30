/**
 * Zook Astro — Colony Night-Side City Light Configuration
 *
 * Pure generation module: ZERO React, ZERO Three.js, ZERO DOM dependencies.
 * Stage 4: Removed unused CPU equirectangular `sampleCityLightValue` baking helper.
 */

import type { ColonyDesignation } from '../../../core/data/empireData';

export interface ColonyCityLightConfig {
  intensity: number;
  colorHex: string;
  rgb: [number, number, number];
}

function hexToRgb01(hex: string | undefined): [number, number, number] {
  if (!hex) return [1, 0.85, 0.49];
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [1, 0.85, 0.49];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return [1, 0.85, 0.49];
  }
  return [r / 255, g / 255, b / 255];
}

function rgb01ToHex(r: number, g: number, b: number): string {
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return `#${byte(r).toString(16).padStart(2, '0')}${byte(g).toString(16).padStart(2, '0')}${byte(b).toString(16).padStart(2, '0')}`;
}

export function getColonyCityLightConfig(
  designation: ColonyDesignation,
  empireColorHex?: string
): ColonyCityLightConfig {
  switch (designation) {
    case 'Capital': {
      const base: [number, number, number] = [1.0, 0.851, 0.49]; // #ffd97d
      const emp = hexToRgb01(empireColorHex);
      const r = base[0] * 0.82 + emp[0] * 0.18;
      const g = base[1] * 0.82 + emp[1] * 0.18;
      const b = base[2] * 0.82 + emp[2] * 0.18;
      return { intensity: 1.0, colorHex: rgb01ToHex(r, g, b), rgb: [r, g, b] };
    }
    case 'Industrial Hub':
      return { intensity: 0.78, colorHex: '#ff8232', rgb: [1.0, 0.51, 0.196] };
    case 'Colony':
      return { intensity: 0.62, colorHex: '#ffbe5c', rgb: [1.0, 0.745, 0.361] };
    case 'Agri-World':
      return { intensity: 0.44, colorHex: '#d8f5a2', rgb: [0.847, 0.961, 0.635] };
    case 'Mining Outpost':
      return { intensity: 0.3, colorHex: '#f59e0b', rgb: [0.961, 0.62, 0.043] };
    case 'Research Station':
      return { intensity: 0.24, colorHex: '#7dd3fc', rgb: [0.49, 0.827, 0.988] };
    case 'Tourism Station':
      return { intensity: 0.48, colorHex: '#f9a8d4', rgb: [0.976, 0.659, 0.831] };
    case 'Trade Station':
      return { intensity: 0.56, colorHex: '#38bdf8', rgb: [0.22, 0.741, 0.973] };
    default:
      return { intensity: 0.62, colorHex: '#ffbe5c', rgb: [1.0, 0.745, 0.361] };
  }
}
