/**
 * Zook Astro — Space Station Architectural Profile by Population & Tech Level
 *
 * Pure domain helper: ZERO React, ZERO Three.js, ZERO DOM dependencies.
 * Maps a colony's population size and technology tier into deterministic
 * architectural parameters driving station scale, hull plating, window density,
 * ring tiers, power systems, and high-tech exotic superstructures.
 */

import type { ColonyDesignation } from '../../../core/data/empireData';

export type StationPopClass = 0 | 1 | 2 | 3;
export type StationTechTier = 1 | 2 | 3 | 4 | 5;

export interface StationVisualProfile {
  popClass: StationPopClass;
  techTier: StationTechTier;
  sizeClassLabel: 'Outpost' | 'Hub' | 'Metropolis' | 'Megastructure';
  eraLabel: 'Early Orbital' | 'Fusion Era' | 'Antimatter Era' | 'Graviton Era' | 'Ascendant Era';
  scaleMult: number;
  showcaseScaleMult: number;
  windowDensity: number;
  hullBaseHex: string;
  ringBaseHex: string;
  conduitGlow: number;
  fresnelBoost: number;
  powerStyle: 'solar' | 'radiator' | 'graviton' | 'ascendant';
  hasUpperRing: boolean;
  hasMegaOuterRing: boolean;
  hasGyroFieldRings: boolean;
  hasFloatingPylons: boolean;
  hasZeroPointCore: boolean;
  hasShieldAura: boolean;
}

const SIZE_LABELS: Record<StationPopClass, StationVisualProfile['sizeClassLabel']> = {
  0: 'Outpost',
  1: 'Hub',
  2: 'Metropolis',
  3: 'Megastructure',
};

const ERA_LABELS: Record<StationTechTier, StationVisualProfile['eraLabel']> = {
  1: 'Early Orbital',
  2: 'Fusion Era',
  3: 'Antimatter Era',
  4: 'Graviton Era',
  5: 'Ascendant Era',
};

const SCALE_MULTS: Record<StationPopClass, number> = {
  0: 0.78,
  1: 0.96,
  2: 1.14,
  3: 1.30,
};

const SHOWCASE_SCALE_MULTS: Record<StationPopClass, number> = {
  0: 1.06,
  1: 0.98,
  2: 0.88,
  3: 0.74,
};

const WINDOW_DENSITIES: Record<StationPopClass, number> = {
  0: 0.25,
  1: 0.55,
  2: 0.78,
  3: 0.95,
};

const HULL_PALETTES: Record<StationTechTier, { hull: string; ring: string; conduit: number; fresnel: number; power: StationVisualProfile['powerStyle'] }> = {
  1: { hull: '#9aa3ae', ring: '#a8b2be', conduit: 0.0, fresnel: 0.20, power: 'solar' },
  2: { hull: '#b0bac8', ring: '#bcc6d4', conduit: 0.12, fresnel: 0.34, power: 'solar' },
  3: { hull: '#c0cbd9', ring: '#cbd6e4', conduit: 0.42, fresnel: 0.52, power: 'radiator' },
  4: { hull: '#cbd7e6', ring: '#d8e3f0', conduit: 0.72, fresnel: 0.70, power: 'graviton' },
  5: { hull: '#dce7f7', ring: '#eaf1fc', conduit: 0.98, fresnel: 0.88, power: 'ascendant' },
};

function defaultPopForDesignation(designation: ColonyDesignation): number {
  switch (designation) {
    case 'Capital':
      return 6e9;
    case 'Industrial Hub':
      return 2e9;
    case 'Agri-World':
      return 9e8;
    case 'Colony':
      return 3e8;
    case 'Trade Station':
      return 2.0e7;
    case 'Tourism Station':
      return 1.6e7;
    case 'Research Station':
    case 'Mining Outpost':
    default:
      return 2.5e6;
  }
}

export function deriveStationVisualProfile(params: {
  designation: ColonyDesignation;
  population?: number;
  techTier?: number;
  techLevel?: number;
}): StationVisualProfile {
  const { designation, population, techTier, techLevel } = params;
  const effPop =
    typeof population === 'number' && Number.isFinite(population) && population > 0
      ? population
      : defaultPopForDesignation(designation);

  const popClass: StationPopClass =
    effPop < 5e6 ? 0 : effPop < 5e8 ? 1 : effPop < 4e9 ? 2 : 3;

  let resolvedTier: number;
  if (typeof techTier === 'number' && Number.isFinite(techTier)) {
    resolvedTier = Math.round(techTier);
  } else if (typeof techLevel === 'number' && Number.isFinite(techLevel)) {
    resolvedTier = Math.ceil(techLevel / 2);
  } else {
    resolvedTier =
      designation === 'Capital' || designation === 'Research Station'
        ? 4
        : designation === 'Tourism Station' || designation === 'Trade Station'
          ? 3
          : 2;
  }
  const tier = Math.max(1, Math.min(5, resolvedTier)) as StationTechTier;
  const pal = HULL_PALETTES[tier];

  return {
    popClass,
    techTier: tier,
    sizeClassLabel: SIZE_LABELS[popClass],
    eraLabel: ERA_LABELS[tier],
    scaleMult: SCALE_MULTS[popClass],
    showcaseScaleMult: SHOWCASE_SCALE_MULTS[popClass],
    windowDensity: WINDOW_DENSITIES[popClass],
    hullBaseHex: pal.hull,
    ringBaseHex: pal.ring,
    conduitGlow: pal.conduit,
    fresnelBoost: pal.fresnel,
    powerStyle: pal.power,
    hasUpperRing: popClass >= 2 || designation === 'Capital',
    hasMegaOuterRing: popClass >= 3,
    hasGyroFieldRings: tier >= 4,
    hasFloatingPylons: tier >= 4,
    hasZeroPointCore: tier >= 5,
    hasShieldAura: tier >= 5,
  };
}
