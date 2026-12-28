/**
 * Zook Astro — Colonization Suitability & Efficiency Overlay Engine
 *
 * Pure domain module (zero DOM, zero React, zero Three.js/WebGPU).
 * IMPORTANT PERFORMANCE INVARIANT:
 * Never invoke inside per-frame render loops or terrain/biome shaders.
 * Evaluates `computeHabitability()` strictly on demand when the overlay is
 * toggled on or the species changes, caching per `(planetId, speciesId)` and
 * caching projected roles per `(planetId, focus, tier, speciesId)`.
 */

import type { ColonyDesignation } from '../data/empireData';
import { clamp } from '../math/mathUtils';
import {
  computeColonyEconomy,
  computeHabitabilityPenalty,
  computeProductivityMultiplier,
  formatEconomyPopulation,
} from './colonyEconomy';
import type {
  ColonyRole,
  HabitabilityOptions,
  HabitabilityPlanetEnv,
  NonAqueousLiquid,
  SpeciesHomeworldProfile,
} from './colonyEconomyTypes';
import { computeHabitability } from './habitability';

export type EconomyFocus =
  | 'generic'
  | 'mining'
  | 'energy'
  | 'research'
  | 'agri'
  | 'industrial'
  | 'trade'
  | 'military'
  | 'prison';

export type SettlementTier = 'station' | 'colony' | 'hub';

export type SuitabilityBand = 'ideal' | 'viable' | 'poor' | 'disqualified';

export interface EconomyFocusMeta {
  id: EconomyFocus;
  label: string;
  shortLabel: string;
  icon: string;
  designation: ColonyDesignation;
  hubDesignation: ColonyDesignation;
}

export interface SettlementTierMeta {
  id: SettlementTier;
  label: string;
  popRangeLabel: string;
  nominalPopBillions: number;
  prodTierMult: number;
  isStationLike: boolean;
  habPenaltyScale: number;
}

export const ECONOMY_FOCUS_OPTIONS: readonly EconomyFocusMeta[] = [
  { id: 'generic', label: 'Generic', shortLabel: 'Gen', icon: '🏛', designation: 'Colony', hubDesignation: 'Capital' },
  { id: 'mining', label: 'Mining', shortLabel: 'Mine', icon: '⛏', designation: 'Mining Outpost', hubDesignation: 'Mining Outpost' },
  { id: 'energy', label: 'Energy', shortLabel: 'Engy', icon: '⚡', designation: 'Mining Outpost', hubDesignation: 'Industrial Hub' },
  { id: 'research', label: 'Research', shortLabel: 'Sci', icon: '🔬', designation: 'Research Station', hubDesignation: 'Research Station' },
  { id: 'agri', label: 'Agri', shortLabel: 'Agri', icon: '🌾', designation: 'Agri-World', hubDesignation: 'Agri-World' },
  { id: 'industrial', label: 'Industrial', shortLabel: 'Ind', icon: '🏭', designation: 'Industrial Hub', hubDesignation: 'Industrial Hub' },
  { id: 'trade', label: 'Trade', shortLabel: 'Trd', icon: '💹', designation: 'Colony', hubDesignation: 'Capital' },
  { id: 'military', label: 'Military', shortLabel: 'Mil', icon: '🛡', designation: 'Colony', hubDesignation: 'Industrial Hub' },
  { id: 'prison', label: 'Prison', shortLabel: 'Pen', icon: '🔒', designation: 'Colony', hubDesignation: 'Industrial Hub' },
];

export const SETTLEMENT_TIER_OPTIONS: readonly SettlementTierMeta[] = [
  {
    id: 'station',
    label: 'Station',
    popRangeLabel: '~10M',
    nominalPopBillions: 0.01,
    prodTierMult: 1.0,
    isStationLike: true,
    habPenaltyScale: 0.65,
  },
  {
    id: 'colony',
    label: 'Colony',
    popRangeLabel: '~100M–2B',
    nominalPopBillions: 0.75,
    prodTierMult: 1.0,
    isStationLike: false,
    habPenaltyScale: 1.45,
  },
  {
    id: 'hub',
    label: 'Hub',
    popRangeLabel: '~2B–10B+',
    nominalPopBillions: 4.5,
    prodTierMult: 1.15,
    isStationLike: false,
    habPenaltyScale: 2.35,
  },
];

/**
 * Projects settlement population (in billions) from both settlement tier and
 * cached habitability, mirroring `computeColonyPopulation` scaling.
 */
export function computeProjectedTierPopulationBillions(
  tier: SettlementTier,
  cachedHabitability: number
): number {
  const h = clamp(cachedHabitability, 0, 1);
  switch (tier) {
    case 'station':
      return 0.008 + 0.008 * h;
    case 'colony':
      return 0.10 + 1.40 * h + 0.25 * h * h;
    case 'hub':
      return 2.00 + 6.00 * h + 1.50 * h * h;
  }
}

export const SUITABILITY_BAND_COLORS: Readonly<Record<SuitabilityBand, { hex: string; borderHex: string; bgRgba: string; label: string }>> = {
  ideal: { hex: '#10b981', borderHex: '#2dd4bf', bgRgba: 'rgba(16, 185, 129, 0.22)', label: 'Ideal' },
  viable: { hex: '#f59e0b', borderHex: '#fbbf24', bgRgba: 'rgba(245, 158, 11, 0.20)', label: 'Viable' },
  poor: { hex: '#ef4444', borderHex: '#f97316', bgRgba: 'rgba(239, 68, 68, 0.22)', label: 'Poor' },
  disqualified: { hex: '#6b7280', borderHex: '#9ca3af', bgRgba: 'rgba(107, 114, 128, 0.22)', label: 'Disqualified' },
};

export interface SuitabilityEvalInput {
  planetId: string;
  planet: HabitabilityPlanetEnv;
  speciesId: string;
  speciesHomeworld: SpeciesHomeworldProfile;
  focus: EconomyFocus;
  tier: SettlementTier;
  otherColonyCount?: number;
  techLevel?: number;
  habitabilityOptions?: HabitabilityOptions;
}

export interface PlanetSuitabilityResult {
  planetId: string;
  speciesId: string;
  focus: EconomyFocus;
  tier: SettlementTier;
  /** Mapped economy role used for semi-log production & colony spawning. */
  mappedRole: ColonyRole;
  /** Mapped empire designation when spawning from this overlay. */
  designation: ColonyDesignation;
  /** Cached species-relative habitability `[0.0 .. 1.0]`. */
  habitability: number;
  habitabilityPct: number;
  /** Concise climate / atmosphere explanation. */
  habitabilityNote: string;
  /** Projected productivity multiplier (`×`). */
  prodMult: number;
  /** Applied upkeep penalty (`1.0` for Prison focus!). */
  habPenalty: number;
  /** Normalized suitability/efficiency score `[0 .. 100]`. */
  score: number;
  band: SuitabilityBand;
  colorHex: string;
  borderHex: string;
  disqualified: boolean;
  disqualifyReason?: string;
  /** True when this role uses Solar Array instead of Agri (synthetic/cybernetic). */
  isSolarArraySwap: boolean;
  /** True when this role is Prison (exempt from habitability upkeep malus). */
  isNoHabMalus: boolean;
  canSpawn: boolean;
  drivers: string[];
  popRangeLabel: string;
  projectedPopFormatted: string;
  grossValue: number;
  upkeepValue: number;
  netValue: number;
}

function getFocusMeta(focus: EconomyFocus): EconomyFocusMeta {
  return ECONOMY_FOCUS_OPTIONS.find((f) => f.id === focus) ?? ECONOMY_FOCUS_OPTIONS[0];
}

function getTierMeta(tier: SettlementTier): SettlementTierMeta {
  return SETTLEMENT_TIER_OPTIONS.find((t) => t.id === tier) ?? SETTLEMENT_TIER_OPTIONS[1];
}

export function classifySuitabilityBand(score: number, disqualified: boolean): SuitabilityBand {
  if (disqualified) return 'disqualified';
  if (score >= 75) return 'ideal';
  if (score >= 40) return 'viable';
  return 'poor';
}

export function isNonBioSpecies(species: SpeciesHomeworldProfile): boolean {
  return species.biology === 'synthetic' || species.biology === 'cybernetic';
}

/**
 * Checks whether a planet hosts liquid H₂O or liquid NH₃ (hard prerequisite for
 * biological `Agri` settlements).
 */
export function hasBiologicalAgriLiquid(planet: HabitabilityPlanetEnv): boolean {
  if (planet.isGasGiant || planet.isMolten) return false;
  return (
    planet.nonAqueousLiquids.includes('H2O') ||
    planet.nonAqueousLiquids.includes('NH3')
  );
}

/**
 * Maps `(focus, tier)` onto the underlying `ColonyRole` used by `colonyEconomy.ts`.
 */
export function mapFocusTierToColonyRole(
  focus: EconomyFocus,
  tier: SettlementTier
): ColonyRole {
  switch (focus) {
    case 'mining':
      return 'mining_station';
    case 'energy':
      return 'energy_station';
    case 'research':
      return 'research_station';
    case 'agri':
      return 'agri_world';
    case 'industrial':
      return 'industrial_hub';
    case 'generic':
    case 'trade':
    case 'military':
    case 'prison':
    default:
      if (tier === 'hub') return 'large_colony';
      if (tier === 'station') return 'mining_station';
      return 'small_colony';
  }
}

export function mapFocusTierToDesignation(
  focus: EconomyFocus,
  tier: SettlementTier
): ColonyDesignation {
  const meta = getFocusMeta(focus);
  return tier === 'hub' ? meta.hubDesignation : meta.designation;
}

export function describeHabitabilityNote(
  planet: HabitabilityPlanetEnv,
  species: SpeciesHomeworldProfile,
  habitability: number
): string {
  if (planet.isMolten) return 'Extreme molten surface';
  if (planet.isFrozen) return 'Extreme cryogenic freeze';
  const tempDelta = Math.abs(planet.tempK - species.tempK);
  if (tempDelta >= 120) return `Extreme ΔT (${Math.round(tempDelta)} K)`;
  if (species.biology === 'synthetic' || species.biology === 'cybernetic') {
    return 'Synthetic pressure-only';
  }
  if (planet.isGasGiant) return 'Domed floor — gas giant';
  if (planet.isBarren || planet.totalPressureAtm <= 0.001) {
    return 'Domed floor — vacuum/barren';
  }
  if (planet.so2 - species.so2 > 0.04) return 'Domed floor — high SO₂';
  if (species.solvent === 'ammonia' && planet.h2o - species.h2o > 0.05) {
    return 'Domed floor — toxic H₂O';
  }
  if (species.solvent !== 'ammonia' && planet.nh3 - species.nh3 > 0.05) {
    return 'Domed floor — toxic NH₃';
  }
  if (planet.co2 - species.co2 > 0.08) return 'Sealed domes — high CO₂';
  if (habitability >= 0.90) return 'Near-homeworld match';
  if (habitability >= 0.65) return 'Breathable with minor prep';
  if (habitability >= 0.38) return 'Partial pressure / gas delta';
  return 'Domed floor — hostile atmo';
}

const ROLE_SCORE_PROD_BOUNDS: Record<EconomyFocus, readonly [number, number]> = {
  generic: [0.35, 1.80],
  mining: [3.15, 12.0],
  energy: [3.60, 13.5],
  research: [3.60, 14.5],
  agri: [0.40, 2.25],
  industrial: [0.45, 2.15],
  trade: [0.40, 2.65],
  military: [0.55, 1.95],
  prison: [0.60, 1.65],
};

function computeQualifyingResearchLiquids(
  planet: HabitabilityPlanetEnv,
  species: SpeciesHomeworldProfile
): NonAqueousLiquid[] {
  const qualifying: NonAqueousLiquid[] =
    species.solvent === 'ammonia' ? ['CH4', 'SO2', 'H2O'] : ['CH4', 'SO2', 'NH3'];
  return qualifying.filter((liq) => planet.nonAqueousLiquids.includes(liq));
}

function computeFocusProdAndDrivers(
  focus: EconomyFocus,
  tier: SettlementTier,
  planet: HabitabilityPlanetEnv,
  species: SpeciesHomeworldProfile,
  h: number,
  otherColonyCount: number
): { prodMult: number; drivers: string[]; isSolarArraySwap: boolean } {
  const tierMeta = getTierMeta(tier);
  const drivers: string[] = [];
  const stationHabFactor = 0.90 + 0.10 * h;
  const nonBio = isNonBioSpecies(species);
  const colBoost = clamp(otherColonyCount, 0, 8);

  let prodMult = 1.0;
  let isSolarArraySwap = false;

  switch (focus) {
    case 'mining': {
      prodMult = computeProductivityMultiplier('mining_station', planet, species, h);
      const ironPct = Math.round(clamp(planet.ironContent, 0, 1) * 100);
      drivers.push(ironPct >= 65 ? `+High Iron (${ironPct}%)` : ironPct >= 35 ? `Iron ${ironPct}%` : `Low Iron (${ironPct}%)`);
      if (planet.isBarren) drivers.push('Exposed Crust');
      break;
    }
    case 'energy': {
      prodMult = computeProductivityMultiplier('energy_station', planet, species, h);
      if (planet.isGasGiant) drivers.push('+Gas Giant');
      if (planet.isMolten) drivers.push('+Molten');
      if (!planet.isGasGiant && !planet.isMolten) drivers.push('Standard Yield');
      break;
    }
    case 'research': {
      prodMult = computeProductivityMultiplier('research_station', planet, species, h);
      const exotics = computeQualifyingResearchLiquids(planet, species);
      if (exotics.length > 0) {
        const pretty = exotics.map((l) => (l === 'CH4' ? 'CH₄' : l === 'SO2' ? 'SO₂' : l === 'NH3' ? 'NH₃' : 'H₂O')).join('/');
        drivers.push(`+${pretty} Liquids`);
      } else {
        drivers.push('Baseline Survey');
      }
      if (planet.nearGasGiant) drivers.push('Gas Moon Orbit');
      break;
    }
    case 'agri': {
      if (nonBio) {
        isSolarArraySwap = true;
        const heatNorm = clamp((planet.tempK - 180) / 360, 0, 1);
        const dryBonus = planet.nonAqueousLiquids.length === 0 ? 0.45 : 0.1;
        const lowPBonus = planet.totalPressureAtm < 0.25 ? 0.35 : 0.0;
        prodMult = 0.55 + 0.95 * heatNorm + dryBonus + lowPBonus;
        drivers.push('Solar Array');
        if (heatNorm >= 0.45) drivers.push('+High Irradiance');
        if (dryBonus > 0.2) drivers.push('+Dry / Clear Sky');
        if (lowPBonus > 0) drivers.push('+Thin Atmo');
      } else {
        prodMult = computeProductivityMultiplier('agri_world', planet, species, h);
        if (planet.isOceanWorld) drivers.push('+Ocean World');
        else if (planet.nonAqueousLiquids.includes('H2O')) drivers.push('+Liquid H₂O');
        else if (planet.nonAqueousLiquids.includes('NH3')) drivers.push('+Liquid NH₃');
        if (h >= 0.65) drivers.push('+High Hab');
      }
      break;
    }
    case 'industrial': {
      prodMult = computeProductivityMultiplier('industrial_hub', planet, species, h);
      if (planet.isGasGiant || planet.nearGasGiant) drivers.push(planet.isGasGiant ? '+Gas Giant' : '+Near Gas Giant');
      const ironPct = Math.round(clamp(planet.ironContent, 0, 1) * 100);
      if (ironPct >= 55) drivers.push(`+Iron ${ironPct}%`);
      if (h >= 0.65) drivers.push('+Workforce Hab');
      break;
    }
    case 'trade': {
      prodMult = (0.40 + 0.85 * h + 0.22 * colBoost) * (planet.isGasGiant || planet.nearGasGiant ? 1.12 : 1.0);
      drivers.push(
        colBoost > 0
          ? `+${colBoost} System ${colBoost === 1 ? 'Colony' : 'Colonies'}`
          : 'No System Links'
      );
      if (planet.isGasGiant || planet.nearGasGiant) drivers.push('+Orbital Hub');
      break;
    }
    case 'military': {
      // Domed garrison resilience: tolerates harsh environments well.
      const ironBoost = 0.25 * clamp(planet.ironContent, 0, 1);
      prodMult = (0.72 + 0.72 * h + ironBoost) * (planet.isBarren ? 1.12 : 1.0) * stationHabFactor;
      drivers.push('Domed Tolerance');
      if (planet.isBarren) drivers.push('+Hardened World');
      if (planet.ironContent >= 0.6) drivers.push('+Fortification Iron');
      break;
    }
    case 'prison': {
      // Penal worlds are exempt from habitability upkeep malus!
      prodMult = (0.85 + 0.35 * h + 0.30 * clamp(planet.ironContent, 0, 1));
      drivers.push('No hab malus');
      if (h < 0.35) drivers.push('Remote Detention');
      if (planet.ironContent >= 0.55) drivers.push('+Penal Labor');
      break;
    }
    case 'generic':
    default: {
      prodMult = computeProductivityMultiplier(
        tier === 'hub' ? 'large_colony' : 'small_colony',
        planet,
        species,
        h
      );
      drivers.push(h >= 0.7 ? '+Balanced World' : 'Mixed Outpost');
      if (planet.ironContent >= 0.6) drivers.push(`Iron ${Math.round(planet.ironContent * 100)}%`);
      break;
    }
  }

  // Apply tier scaling so Station specialization stays strong while Hub scales population output.
  if (tierMeta.isStationLike && !['mining', 'energy', 'research'].includes(focus)) {
    prodMult = prodMult * 2.2;
  } else if (!tierMeta.isStationLike && ['mining', 'energy', 'research'].includes(focus)) {
    prodMult = prodMult * (tier === 'hub' ? 0.55 : 0.48);
  } else {
    prodMult = prodMult * tierMeta.prodTierMult;
  }

  return { prodMult, drivers, isSolarArraySwap };
}

function isBiologicalOnlyFocus(focus: EconomyFocus): boolean {
  return focus === 'generic' || focus === 'agri' || focus === 'trade';
}

function computeSuitabilityCore(
  input: SuitabilityEvalInput,
  habitability: number
): PlanetSuitabilityResult {
  const { planetId, planet, speciesId, speciesHomeworld, focus, tier } = input;
  const tierMeta = getTierMeta(tier);
  const nonBio = isNonBioSpecies(speciesHomeworld);
  const mappedRole = mapFocusTierToColonyRole(focus, tier);
  const designation = mapFocusTierToDesignation(focus, tier);
  const otherColonyCount = Math.max(0, input.otherColonyCount ?? 0);
  const techLevel = clamp(input.techLevel ?? 0.4, 0, 1);

  const habitabilityPct = Math.round(clamp(habitability, 0, 1) * 100);
  const habitabilityNote = describeHabitabilityNote(planet, speciesHomeworld, habitability);

  // Hard prerequisite #1: Biological Agri requires liquid H2O or liquid NH3.
  if (focus === 'agri' && !nonBio && !hasBiologicalAgriLiquid(planet)) {
    const band: SuitabilityBand = 'disqualified';
    const colors = SUITABILITY_BAND_COLORS[band];
    return {
      planetId,
      speciesId,
      focus,
      tier,
      mappedRole,
      designation,
      habitability,
      habitabilityPct,
      habitabilityNote,
      prodMult: 0,
      habPenalty: 1.0,
      score: 0,
      band,
      colorHex: colors.hex,
      borderHex: colors.borderHex,
      disqualified: true,
      disqualifyReason: 'Requires liquid H₂O or NH₃',
      isSolarArraySwap: false,
      isNoHabMalus: false,
      canSpawn: false,
      drivers: ['No liquid H₂O/NH₃'],
      popRangeLabel: tierMeta.popRangeLabel,
      projectedPopFormatted: '—',
      grossValue: 0,
      upkeepValue: 0,
      netValue: 0,
    };
  }

  // Hard prerequisite #2: 0% habitability disqualifies biological-only roles.
  if (!nonBio && habitability <= 0.0001 && isBiologicalOnlyFocus(focus)) {
    const band: SuitabilityBand = 'disqualified';
    const colors = SUITABILITY_BAND_COLORS[band];
    return {
      planetId,
      speciesId,
      focus,
      tier,
      mappedRole,
      designation,
      habitability,
      habitabilityPct,
      habitabilityNote,
      prodMult: 0,
      habPenalty: 1.0,
      score: 0,
      band,
      colorHex: colors.hex,
      borderHex: colors.borderHex,
      disqualified: true,
      disqualifyReason: '0% habitability — unsuitable for biological settlement',
      isSolarArraySwap: false,
      isNoHabMalus: false,
      canSpawn: false,
      drivers: [habitabilityNote],
      popRangeLabel: tierMeta.popRangeLabel,
      projectedPopFormatted: '—',
      grossValue: 0,
      upkeepValue: 0,
      netValue: 0,
    };
  }

  const { prodMult, drivers, isSolarArraySwap } = computeFocusProdAndDrivers(
    focus,
    tier,
    planet,
    speciesHomeworld,
    habitability,
    otherColonyCount
  );

  // Population depends on both settlement tier and cached habitability.
  const projectedPopBillions = computeProjectedTierPopulationBillions(tier, habitability);

  // Special Rule: Prison is exempt from the habitability upkeep/efficiency malus!
  // All other roles pay a size-scaled habitability penalty (larger colonies pay strictly more when h < 1.0).
  const isNoHabMalus = focus === 'prison';
  const baseHabPenalty = computeHabitabilityPenalty(projectedPopBillions, habitability);
  const rawHabPenalty = isNoHabMalus
    ? 1.0
    : focus === 'military'
      ? 1.0 + (baseHabPenalty - 1.0) * 0.55
      : baseHabPenalty;
  const habPenalty = Math.round(rawHabPenalty * 100) / 100;

  const economy = computeColonyEconomy({
    role: mappedRole,
    populationBillions: projectedPopBillions,
    cachedHabitability: habitability,
    techLevel,
    prodMult,
    biology: speciesHomeworld.biology,
    habPenaltyOverride: habPenalty,
  });

  // Normalize score [0..100] from role-adjusted yield, upkeep efficiency, and net return margin.
  const [rawLo, rawHi] = ROLE_SCORE_PROD_BOUNDS[focus];
  let lo = rawLo;
  let hi = rawHi;
  if (tierMeta.isStationLike && !['mining', 'energy', 'research'].includes(focus)) {
    lo *= 2.2;
    hi *= 2.2;
  } else if (!tierMeta.isStationLike && ['mining', 'energy', 'research'].includes(focus)) {
    const f = tier === 'hub' ? 0.55 : 0.48;
    lo *= f;
    hi *= f;
  } else {
    lo *= tierMeta.prodTierMult;
    hi *= tierMeta.prodTierMult;
  }

  const prodScore = clamp((prodMult - lo) / Math.max(0.01, hi - lo), 0, 1);
  const upkeepScore = isNoHabMalus ? 1.0 : clamp(1.0 / Math.max(1.0, habPenalty), 0, 1);
  const netRatio =
    economy.grossValue > 0
      ? clamp((economy.grossValue - economy.upkeepValue) / economy.grossValue, -0.5, 1.0)
      : -0.5;
  const marginScore = clamp((netRatio + 0.5) / 1.5, 0, 1);

  const isSpecialistStation =
    tierMeta.isStationLike && ['mining', 'energy', 'research'].includes(focus);
  const score = Math.round(
    clamp(
      isSpecialistStation
        ? (prodScore * 0.68 + upkeepScore * 0.14 + marginScore * 0.18) * 100
        : (prodScore * 0.52 + upkeepScore * 0.24 + marginScore * 0.24) * 100,
      0,
      100
    )
  );
  const band = classifySuitabilityBand(score, false);
  const colors = SUITABILITY_BAND_COLORS[band];

  return {
    planetId,
    speciesId,
    focus,
    tier,
    mappedRole,
    designation,
    habitability,
    habitabilityPct,
    habitabilityNote,
    prodMult: Math.round(prodMult * 100) / 100,
    habPenalty,
    score,
    band,
    colorHex: colors.hex,
    borderHex: colors.borderHex,
    disqualified: false,
    isSolarArraySwap,
    isNoHabMalus,
    canSpawn: true,
    drivers,
    popRangeLabel: tierMeta.popRangeLabel,
    projectedPopFormatted: formatEconomyPopulation(projectedPopBillions * 1e9),
    grossValue: economy.grossValue,
    upkeepValue: economy.upkeepValue,
    netValue: economy.netValue,
  };
}

/**
 * Pure suitability cache keeping habitability strictly evaluated ONCE per
 * `(planetId, speciesId)` and role breakdowns cached per `(planetId, focus, tier, speciesId)`.
 */
export interface ColonizationSuitabilityCache {
  habMap: Map<string, number>;
  roleMap: Map<string, PlanetSuitabilityResult>;
  bestFitMap: Map<string, PlanetSuitabilityResult>;
}

export function createColonizationSuitabilityCache(): ColonizationSuitabilityCache {
  return {
    habMap: new Map(),
    roleMap: new Map(),
    bestFitMap: new Map(),
  };
}

function getOrEvalHabitability(
  cache: ColonizationSuitabilityCache | undefined,
  input: Pick<SuitabilityEvalInput, 'planetId' | 'planet' | 'speciesId' | 'speciesHomeworld' | 'habitabilityOptions'>
): number {
  const habKey = `${input.planetId}|${input.speciesId}`;
  const cached = cache?.habMap.get(habKey);
  if (cached !== undefined) return cached;
  const h = computeHabitability(input.planet, input.speciesHomeworld, input.habitabilityOptions);
  cache?.habMap.set(habKey, h);
  return h;
}

export function evaluatePlanetSuitability(
  input: SuitabilityEvalInput,
  cache?: ColonizationSuitabilityCache
): PlanetSuitabilityResult {
  const colCount = Math.max(0, input.otherColonyCount ?? 0);
  const roleKey = `${input.planetId}|${input.focus}|${input.tier}|${input.speciesId}|c${colCount}`;
  const existing = cache?.roleMap.get(roleKey);
  if (existing) return existing;

  const hab = getOrEvalHabitability(cache, input);
  const result = computeSuitabilityCore(input, hab);
  cache?.roleMap.set(roleKey, result);
  return result;
}

export function evaluateBestFitSuitability(
  input: Omit<SuitabilityEvalInput, 'focus' | 'tier'>,
  cache?: ColonizationSuitabilityCache
): PlanetSuitabilityResult {
  const colCount = Math.max(0, input.otherColonyCount ?? 0);
  const bestKey = `${input.planetId}|BEST|${input.speciesId}|c${colCount}`;
  const existing = cache?.bestFitMap.get(bestKey);
  if (existing) return existing;

  // Evaluate habitability strictly once for all 27 (focus, tier) combinations.
  getOrEvalHabitability(cache, input);

  let best: PlanetSuitabilityResult | null = null;
  for (const f of ECONOMY_FOCUS_OPTIONS) {
    for (const t of SETTLEMENT_TIER_OPTIONS) {
      const cand = evaluatePlanetSuitability(
        { ...input, focus: f.id, tier: t.id },
        cache
      );
      if (!best) {
        best = cand;
        continue;
      }
      if (best.disqualified && !cand.disqualified) {
        best = cand;
        continue;
      }
      if (cand.disqualified === best.disqualified) {
        if (cand.score > best.score || (cand.score === best.score && cand.netValue > best.netValue)) {
          best = cand;
        }
      }
    }
  }

  const resolved = best!;
  cache?.bestFitMap.set(bestKey, resolved);
  return resolved;
}
