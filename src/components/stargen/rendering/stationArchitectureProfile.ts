/**
 * Zook Astro — Space Station Architectural Profile by Population, Tech & Species
 *
 * Pure domain helper: ZERO React, ZERO Three.js, ZERO DOM dependencies.
 * Maps a colony's population size, technology tier, designation, and empire
 * species/government (including biological hive minds) into deterministic
 * architectural parameters driving station scale, hull plating, material style,
 * species silhouette, and patrolling military defense fleet count (3–6 ships).
 */

import type { ColonyDesignation, SectorEmpire } from '../../../core/generation/empireGen';

export type StationPopClass = 0 | 1 | 2 | 3;
export type StationTechTier = 1 | 2 | 3 | 4 | 5;
export type StationSpeciesStyle =
  | 'standard'
  | 'biological'
  | 'crystalline'
  | 'synthetic'
  | 'aquatic'
  | 'avian'
  | 'reptilian'
  | 'ethereal';

export interface StationVisualProfile {
  popClass: StationPopClass;
  techTier: StationTechTier;
  speciesStyle: StationSpeciesStyle;
  speciesStyleLabel: string;
  isMilitary: boolean;
  fleetShipCount: number;
  bioSubTintHex?: string;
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

const SPECIES_STYLE_LABELS: Record<StationSpeciesStyle, string> = {
  standard: 'Standard',
  biological: 'Bio-Hive',
  crystalline: 'Crystalline',
  synthetic: 'Synthetic',
  aquatic: 'Pelagic',
  avian: 'Avian',
  reptilian: 'Saurian',
  ethereal: 'Ethereal',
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

export function deriveStationSpeciesStyle(empire?: SectorEmpire | null): StationSpeciesStyle {
  if (!empire) return 'standard';
  const isHive =
    empire.government.id === 'hivemind' ||
    empire.ethics.some((e) => e.id === 'gestalt');
  const phen = empire.phenotype.id;

  if (isHive) {
    if (phen === 'synthetic') return 'synthetic';
    if (phen === 'lithoid') return 'crystalline';
    if (phen === 'energy') return 'ethereal';
    return 'biological';
  }

  switch (phen) {
    case 'fungoid':
    case 'plantoid':
    case 'arthropoid':
      return 'biological';
    case 'lithoid':
      return 'crystalline';
    case 'synthetic':
      return 'synthetic';
    case 'aquatic':
    case 'molluscoid':
      return 'aquatic';
    case 'avian':
      return 'avian';
    case 'reptilian':
      return 'reptilian';
    case 'energy':
      return 'ethereal';
    case 'humanoid':
    default:
      return 'standard';
  }
}

function getBioSubTintHex(empire?: SectorEmpire | null): string {
  const phen = empire?.phenotype.id;
  if (phen === 'plantoid') return '#34d399';
  if (phen === 'fungoid') return '#c084fc';
  if (phen === 'arthropoid') return '#a3e635';
  if (phen === 'aquatic' || phen === 'molluscoid') return '#22d3ee';
  return '#86efac';
}

function getSpeciesHullOverride(
  style: StationSpeciesStyle,
  empire?: SectorEmpire | null,
  fallback?: { hull: string; ring: string }
): { hull: string; ring: string } {
  const phen = empire?.phenotype.id;
  switch (style) {
    case 'biological':
      if (phen === 'plantoid') return { hull: '#3f5a44', ring: '#4e6f52' };
      if (phen === 'fungoid') return { hull: '#4e3c5c', ring: '#634c75' };
      return { hull: '#504a3d', ring: '#615847' };
    case 'crystalline':
      return { hull: '#cbd5e1', ring: '#e2e8f0' };
    case 'synthetic':
      return { hull: '#1f2937', ring: '#334155' };
    case 'aquatic':
      return { hull: '#4f7a88', ring: '#6a97a6' };
    case 'avian':
      return { hull: '#dfd9cc', ring: '#ebe5d8' };
    case 'reptilian':
      return { hull: '#5b564a', ring: '#6f695b' };
    case 'ethereal':
      return { hull: '#b7d7f7', ring: '#d8ecff' };
    case 'standard':
    default:
      return fallback || { hull: '#b0bac8', ring: '#bcc6d4' };
  }
}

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
    case 'Military Station':
      return 8e6;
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
  empire?: SectorEmpire | null;
  seed?: number;
}): StationVisualProfile {
  const { designation, population, techTier, techLevel, empire, seed = 1 } = params;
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
        : designation === 'Military Station'
        ? 3
        : 2;
  }
  const tier = Math.max(1, Math.min(5, resolvedTier)) as StationTechTier;
  const pal = HULL_PALETTES[tier];
  const speciesStyle = deriveStationSpeciesStyle(empire);
  const hullPal = getSpeciesHullOverride(speciesStyle, empire, { hull: pal.hull, ring: pal.ring });
  const isMilitary = designation === 'Capital' || designation === 'Military Station';

  // Deterministic patrolling naval fleet count: Capital = 4–6, Military Station = 3–6
  let fleetShipCount = 0;
  if (isMilitary) {
    const hash = Math.abs(Math.imul(Math.floor(seed * 97 + 13), 2654435761)) >>> 0;
    const minShips = designation === 'Capital' ? 4 : 3;
    const baseBonus = Math.min(2, Math.floor((popClass + (tier >= 4 ? 1 : 0)) / 2));
    fleetShipCount = Math.max(3, Math.min(6, minShips + ((hash + baseBonus) % (7 - minShips))));
  }

  return {
    popClass,
    techTier: tier,
    speciesStyle,
    speciesStyleLabel: SPECIES_STYLE_LABELS[speciesStyle],
    isMilitary,
    fleetShipCount,
    bioSubTintHex: speciesStyle === 'biological' ? getBioSubTintHex(empire) : undefined,
    sizeClassLabel: SIZE_LABELS[popClass],
    eraLabel: ERA_LABELS[tier],
    scaleMult: SCALE_MULTS[popClass],
    showcaseScaleMult: SHOWCASE_SCALE_MULTS[popClass],
    windowDensity: WINDOW_DENSITIES[popClass],
    hullBaseHex: hullPal.hull,
    ringBaseHex: hullPal.ring,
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
