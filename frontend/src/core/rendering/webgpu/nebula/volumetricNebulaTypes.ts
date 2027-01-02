/**
 * Zook Astro — WebGPU 3D Volumetric Nebula Types, Presets & Step Governor
 *
 * Pure data/config module shared between the compute baker, radiative-transfer
 * lighting passes, analytical thin-sheet raymarcher, Splatbox UI, Star System
 * planetary nebula shell, and Sector H-II nursery.
 */

import * as THREE from 'three';

export type VolumetricNebulaMorphology =
  | 'bipolar'
  | 'ring'
  | 'nursery'
  | 'cats-eye'
  | 'crab-snr'
  | 'sector-hii'
  | 'galaxy-disk';

export type VolumetricNebulaStage = 'source' | 'relit' | 'fine';

export type VolumetricNebulaQuality = 'balanced' | 'quality' | 'ultra';

export type VolumetricNebulaPhase = 'baking' | 'orbit' | 'settled';

export const MORPHOLOGY_ID_MAP: Readonly<Record<VolumetricNebulaMorphology, number>> = {
  bipolar: 0,
  ring: 1,
  nursery: 2,
  'cats-eye': 3,
  'crab-snr': 4,
  'sector-hii': 5,
  'galaxy-disk': 6,
};

export const STAGE_ID_MAP: Readonly<Record<VolumetricNebulaStage, number>> = {
  source: 0,
  relit: 1,
  fine: 2,
};

export const MATTER_DIM: readonly [number, number, number] = [224, 144, 144];
export const OCC_DIM: readonly [number, number, number] = [56, 36, 36];
export const CORE_DIM: readonly [number, number, number] = [160, 96, 96];
export const LIGHT_DIM: readonly [number, number, number] = [128, 80, 80];

export function resolveStepBudget(quality: VolumetricNebulaQuality, settled: boolean): number {
  switch (quality) {
    case 'balanced':
      return settled ? 220 : 120;
    case 'ultra':
      return settled ? 480 : 260;
    case 'quality':
    default:
      return settled ? 340 : 180;
  }
}

export function mapGraphicsDetailToNebulaQuality(detail: string): VolumetricNebulaQuality {
  if (detail === 'ultra') return 'ultra';
  if (detail === 'high') return 'quality';
  return 'balanced';
}

/** Normalized `(x, y, z, weight)` anchor in `[-0.85, 0.85]` volume space. */
export type NebulaBlobAnchor = readonly [number, number, number, number];

export interface GalaxyDiskParams {
  morphologyId: number;
  armCount: number;
  armWinding: number;
  armWidth: number;
  armStrength: number;
  coreRadiusFraction: number;
  overallDensityScale: number;
}

export interface VolumetricNebulaParams {
  morphology: VolumetricNebulaMorphology;
  seed: number;
  innerColorHex: string;
  outerColorHex: string;
  accentColorHex: string;
  dustColorHex?: string;
  radiusX: number;
  radiusY: number;
  radiusZ: number;
  stage?: VolumetricNebulaStage;
  quality?: VolumetricNebulaQuality;
  emissionScale?: number;
  dustScale?: number;
  exposure?: number;
  excitation?: number;
  filaments?: number;
  embedStars?: boolean;
  toneMapInline?: boolean;
  nearFadeStart?: number;
  nearFadeEnd?: number;
  depthTest?: boolean;
  renderOrder?: number;
  blobAnchors?: readonly NebulaBlobAnchor[];
  sliders?: Partial<import('./volumetricNebulaRecipes').NebulaCreationSliders>;
  layerSeeds?: Partial<import('./volumetricNebulaRecipes').NebulaLayerSeeds>;
  galaxyDisk?: GalaxyDiskParams;
}

export interface VolumetricNebulaStatus {
  phase: VolumetricNebulaPhase;
  ready: boolean;
  bakeMs: number;
  steps: number;
  settled: boolean;
}

export interface VolumetricNebulaPresetSpec {
  id: VolumetricNebulaMorphology;
  label: string;
  shortLabel: string;
  subtitle: string;
  cameraPos: readonly [number, number, number];
  innerColorHex: string;
  outerColorHex: string;
  accentColorHex: string;
  dustColorHex: string;
  seed: number;
  defaultEmission: number;
  defaultDust: number;
  defaultExposure: number;
}

export const VOLUMETRIC_NEBULA_PRESETS: readonly VolumetricNebulaPresetSpec[] = [
  {
    id: 'bipolar',
    label: 'Chrysalis (Bipolar)',
    shortLabel: 'Chrysalis',
    subtitle: 'Pinched hourglass shock walls, gnarled dark equatorial waist & violet wings',
    cameraPos: [22, 26, 224],
    innerColorHex: '#63e2ff',
    outerColorHex: '#a864e8',
    accentColorHex: '#f5b84c',
    dustColorHex: '#6b280c',
    seed: 229147,
    defaultEmission: 0.92,
    defaultDust: 1.42,
    defaultExposure: 0.96,
  },
  {
    id: 'ring',
    label: 'Fossil Winds (Ring)',
    shortLabel: 'Fossil Winds',
    subtitle: 'O-III turquoise cavity, braided H-α torus & shadowed cometary knots',
    cameraPos: [0, 78, 178],
    innerColorHex: '#22d3ee',
    outerColorHex: '#f43f5e',
    accentColorHex: '#fbbf24',
    dustColorHex: '#68240e',
    seed: 104729,
    defaultEmission: 0.90,
    defaultDust: 1.38,
    defaultExposure: 0.94,
  },
  {
    id: 'nursery',
    label: 'Cosmic Cliffs (Nursery)',
    shortLabel: 'Cosmic Cliffs',
    subtitle: 'Curl-warped molecular dust pillars lit by an OB quartet & golden ionization lips',
    cameraPos: [18, 40, 168],
    innerColorHex: '#38bdf8',
    outerColorHex: '#ea580c',
    accentColorHex: '#fbbf24',
    dustColorHex: '#5c220a',
    seed: 882377,
    defaultEmission: 0.92,
    defaultDust: 1.48,
    defaultExposure: 0.95,
  },
  {
    id: 'cats-eye',
    label: "Cat's Eye",
    shortLabel: "Cat's Eye",
    subtitle: 'Three nested elliptical shock shells & braided helical polar jets',
    cameraPos: [-28, 56, 178],
    innerColorHex: '#2dd4bf',
    outerColorHex: '#a855f7',
    accentColorHex: '#fb7185',
    dustColorHex: '#5e1e2c',
    seed: 338513,
    defaultEmission: 0.92,
    defaultDust: 1.28,
    defaultExposure: 0.94,
  },
  {
    id: 'crab-snr',
    label: 'Crab SNR',
    shortLabel: 'Crab SNR',
    subtitle: 'Synchrotron pulsar-wind core wrapped in a 3D Rayleigh-Taylor filament cage',
    cameraPos: [24, 46, 174],
    innerColorHex: '#38bdf8',
    outerColorHex: '#e11d48',
    accentColorHex: '#facc15',
    dustColorHex: '#5d1d12',
    seed: 441923,
    defaultEmission: 0.95,
    defaultDust: 1.28,
    defaultExposure: 0.95,
  },
];

const _colorScratch = new THREE.Color();

export function hexToLinearRgb(hex: string): [number, number, number] {
  _colorScratch.set(hex || '#ffffff');
  return [
    Number.isFinite(_colorScratch.r) ? _colorScratch.r : 1,
    Number.isFinite(_colorScratch.g) ? _colorScratch.g : 1,
    Number.isFinite(_colorScratch.b) ? _colorScratch.b : 1,
  ];
}

export function normalizeBlobAnchors(
  anchors?: readonly NebulaBlobAnchor[]
): [
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
] {
  const out: [
    [number, number, number, number],
    [number, number, number, number],
    [number, number, number, number],
    [number, number, number, number],
  ] = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  if (!anchors) return out;
  for (let i = 0; i < Math.min(4, anchors.length); i++) {
    const a = anchors[i];
    out[i] = [
      Math.max(-0.85, Math.min(0.85, a[0])),
      Math.max(-0.85, Math.min(0.85, a[1])),
      Math.max(-0.85, Math.min(0.85, a[2])),
      Math.max(0, Math.min(1, a[3])),
    ];
  }
  return out;
}
