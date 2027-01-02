/**
 * Zook Astro: Early Space Age — Civic Core Tiers, Initial Outpost, Dome Pop Cap
 * & Population-Gated Staffing / Migration Engine
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * Models Section 8:
 *   - Single upgradeable Civic Core (`downtown_seed`) with population-gated tiers:
 *       T1 Initial Outpost -> T2 Colonial Administration -> T3 Civic Center -> T4 Metropolitan Capital
 *   - Continuous visual radius & density scaling within each tier from current tile population.
 *   - Initial Outpost vacuum/unbreathable placement exception & zero natural growth while capped.
 *   - Hard dome-volume `popCap` ceiling on uninhabitable worlds.
 *   - Per-building `jobs` requirements, priority workforce allocation, strict 0% output when
 *     unstaffed (full upkeep still charged!), and `openJobs`-driven `migrationPull`.
 */

import { clamp, lerp } from '../../core/math/mathUtils';
import {
  computeDomeMetrics,
  isTileUninhabitableForOpenAir,
} from './domeMechanics';
import type {
  GameState,
  ResourceMap,
  SurfacePin,
  SurfacePinKind,
  VoronoiCell,
  WorldBody,
} from './types';

export type CivicCoreTier = 1 | 2 | 3 | 4;

export interface CivicCoreTierSpec {
  tier: CivicCoreTier;
  label: string;
  minPop: number;
  baseRadiusM: number;
  maxRadiusM: number;
  minTech: number;
  maxTech: number;
  jobs: number;
  basePopCap: number;
  upgradeCost: Partial<ResourceMap> | null;
  upgradeDays: number;
}

export const CIVIC_CORE_TIERS: Record<CivicCoreTier, CivicCoreTierSpec> = {
  1: {
    tier: 1,
    label: 'Initial Outpost',
    minPop: 0,
    baseRadiusM: 170,
    maxRadiusM: 320,
    minTech: 0.14,
    maxTech: 0.28,
    jobs: 1_500,
    basePopCap: 25_000,
    upgradeCost: { alloys: 16, polymers: 12, electronics: 6, money: 24 },
    upgradeDays: 30,
  },
  2: {
    tier: 2,
    label: 'Colonial Administration',
    minPop: 25_000,
    baseRadiusM: 280,
    maxRadiusM: 520,
    minTech: 0.26,
    maxTech: 0.48,
    jobs: 8_000,
    basePopCap: 150_000,
    upgradeCost: { alloys: 32, polymers: 24, electronics: 16, money: 55 },
    upgradeDays: 45,
  },
  3: {
    tier: 3,
    label: 'Civic Center',
    minPop: 150_000,
    baseRadiusM: 460,
    maxRadiusM: 820,
    minTech: 0.46,
    maxTech: 0.72,
    jobs: 28_000,
    basePopCap: 750_000,
    upgradeCost: { alloys: 60, polymers: 40, electronics: 32, money: 110 },
    upgradeDays: 60,
  },
  4: {
    tier: 4,
    label: 'Metropolitan Capital',
    minPop: 750_000,
    baseRadiusM: 720,
    maxRadiusM: 1150,
    minTech: 0.72,
    maxTech: 1.0,
    jobs: 65_000,
    basePopCap: 2_500_000,
    upgradeCost: null,
    upgradeDays: 0,
  },
};

export const DOME_POP_PER_KM3 = 1_600_000;
export const OUTPOST_BUNKER_POP_CAP = 25_000;
const REFERENCE_ZONE_KM2 = 4.0;

const BASE_PIN_JOBS: Partial<Record<SurfacePinKind, number>> = {
  dome_core: 0,
  downtown_seed: 1_500,
  landing_pad: 2_200,
  spaceport: 14_000,
  space_elevator: 20_000,
  seaport: 16_000,
  planetary_capital: 38_000,
  university: 32_000,
  data_center: 12_000,
  trade_exchange: 26_000,
  alloy_foundry: 24_000,
  electronics_fab: 34_000,
  polymer_plant: 22_000,
  deep_mine: 7_000,
  mining_rig: 4_500,
  agriculture_brush: 4_000,
  solar_brush: 850,
  residential_brush: 2_500,
  industrial_brush: 8_000,
  fission_plant: 4_000,
  fusion_plant: 5_500,
  oxygen_plant: 2_000,
  floating_farm: 10_000,
  floating_residence: 24_000,
  floating_factory: 22_000,
  oil_rig: 12_000,
  tidal_platform: 4_500,
};

const AREA_JOB_KINDS: ReadonlySet<SurfacePinKind> = new Set([
  'agriculture_brush',
  'solar_brush',
  'mining_rig',
  'residential_brush',
  'industrial_brush',
]);

const PRIORITY_1_UTILITY: ReadonlySet<SurfacePinKind> = new Set([
  'downtown_seed',
  'oxygen_plant',
  'solar_brush',
  'fission_plant',
  'fusion_plant',
  'tidal_platform',
]);

const PRIORITY_2_LIFE: ReadonlySet<SurfacePinKind> = new Set([
  'agriculture_brush',
  'floating_farm',
]);

export function resolveCivicTier(
  pin: Pick<SurfacePin, 'kind' | 'civicTier' | 'id'>,
  body: Pick<WorldBody, 'isHomeworld'>
): CivicCoreTier {
  if (pin.civicTier === 1 || pin.civicTier === 2 || pin.civicTier === 3 || pin.civicTier === 4) {
    return pin.civicTier;
  }
  if (body.isHomeworld || pin.id.startsWith('pregen-')) return 4;
  return 1;
}

export interface CivicCoreVisualProfile {
  tier: CivicCoreTier;
  spec: CivicCoreTierSpec;
  nextSpec: CivicCoreTierSpec | null;
  tierProgress01: number;
  visualRadiusM: number;
  densityTechLevel: number;
}

/**
 * Scales visual radius & density continuously within the Civic Core's current tier
 * based on tile population.
 */
export function computeCivicCoreVisualProfile(
  pin: Pick<SurfacePin, 'kind' | 'civicTier' | 'id'>,
  _cell: Pick<VoronoiCell, 'population'>,
  body: Pick<WorldBody, 'isHomeworld'>,
  tilePopulation: number
): CivicCoreVisualProfile {
  const tier = resolveCivicTier(pin, body);
  const spec = CIVIC_CORE_TIERS[tier];
  const nextSpec = tier < 4 ? CIVIC_CORE_TIERS[(tier + 1) as CivicCoreTier] : null;
  const span = Math.max(1_000, (nextSpec?.minPop ?? spec.basePopCap) - spec.minPop);
  const lin = clamp((Math.max(0, tilePopulation) - spec.minPop) / span, 0, 1);
  const tierProgress01 = Math.sqrt(lin);
  return {
    tier,
    spec,
    nextSpec,
    tierProgress01,
    visualRadiusM: Math.round(lerp(spec.baseRadiusM, spec.maxRadiusM, tierProgress01)),
    densityTechLevel: Math.round(lerp(spec.minTech, spec.maxTech, tierProgress01) * 100) / 100,
  };
}

export interface CivicCoreUpgradeEval {
  canUpgrade: boolean;
  currentTier: CivicCoreTier;
  nextTier: CivicCoreTier | null;
  nextLabel: string | null;
  popRequired: number;
  requiresDome: boolean;
  hasActiveDome: boolean;
  cost: Partial<ResourceMap> | null;
  days: number;
  reason?: string;
}

function canAffordCost(pool: ResourceMap, cost: Partial<ResourceMap>): boolean {
  for (const [k, v] of Object.entries(cost)) {
    const req = typeof v === 'number' ? v : 0;
    if (req > 0 && (pool[k as keyof ResourceMap] ?? 0) + 1e-6 < req) return false;
  }
  return true;
}

export function evaluateCivicCoreUpgrade(
  pin: SurfacePin,
  cell: VoronoiCell,
  body: WorldBody,
  tilePopulation: number,
  resources: ResourceMap
): CivicCoreUpgradeEval {
  const currentTier = resolveCivicTier(pin, body);
  const curSpec = CIVIC_CORE_TIERS[currentTier];
  if (currentTier >= 4 || !curSpec.upgradeCost) {
    return {
      canUpgrade: false,
      currentTier,
      nextTier: null,
      nextLabel: null,
      popRequired: 0,
      requiresDome: false,
      hasActiveDome: true,
      cost: null,
      days: 0,
      reason: 'Max tier reached',
    };
  }
  const nextTier = (currentTier + 1) as CivicCoreTier;
  const nextSpec = CIVIC_CORE_TIERS[nextTier];
  const hasActiveDome = Boolean(
    cell.surfacePins?.some(
      (p) => p.kind === 'dome_core' && !p.isDraft && (p.constructionDaysRemaining ?? 0) <= 0
    )
  );
  const requiresDome = currentTier === 1 && isTileUninhabitableForOpenAir(cell, body);
  const popRequired = nextSpec.minPop;
  const cost = curSpec.upgradeCost;

  if ((pin.constructionDaysRemaining ?? 0) > 0) {
    return {
      canUpgrade: false,
      currentTier,
      nextTier,
      nextLabel: nextSpec.label,
      popRequired,
      requiresDome,
      hasActiveDome,
      cost,
      days: curSpec.upgradeDays,
      reason: 'Upgrade in progress',
    };
  }
  if (tilePopulation + 1e-6 < popRequired) {
    return {
      canUpgrade: false,
      currentTier,
      nextTier,
      nextLabel: nextSpec.label,
      popRequired,
      requiresDome,
      hasActiveDome,
      cost,
      days: curSpec.upgradeDays,
      reason: `Requires ${popRequired.toLocaleString()} pop`,
    };
  }
  if (requiresDome && !hasActiveDome) {
    return {
      canUpgrade: false,
      currentTier,
      nextTier,
      nextLabel: nextSpec.label,
      popRequired,
      requiresDome,
      hasActiveDome,
      cost,
      days: curSpec.upgradeDays,
      reason: 'Requires built Pressurized Dome',
    };
  }
  if (!canAffordCost(resources, cost)) {
    return {
      canUpgrade: false,
      currentTier,
      nextTier,
      nextLabel: nextSpec.label,
      popRequired,
      requiresDome,
      hasActiveDome,
      cost,
      days: curSpec.upgradeDays,
      reason: 'Insufficient resources',
    };
  }
  return {
    canUpgrade: true,
    currentTier,
    nextTier,
    nextLabel: nextSpec.label,
    popRequired,
    requiresDome,
    hasActiveDome,
    cost,
    days: curSpec.upgradeDays,
  };
}

/**
 * True when an off-world tile is still capped at the Initial Outpost stage
 * (no upgraded Civic Core T2+ and no built active Pressurized Dome).
 * Natural population growth is 0%/yr while capped!
 */
export function isTileCappedAtInitialOutpost(
  cell: Pick<VoronoiCell, 'isOcean' | 'surfacePins' | 'district'>,
  body: Pick<WorldBody, 'isHomeworld'>
): boolean {
  if (body.isHomeworld || cell.isOcean) return false;
  const pins = cell.surfacePins ?? [];
  if (pins.length === 0) {
    return !cell.district;
  }
  const hasActiveDome = pins.some(
    (p) => p.kind === 'dome_core' && !p.isDraft && (p.constructionDaysRemaining ?? 0) <= 0
  );
  if (hasActiveDome) return false;
  const hasUpgradedCivic = pins.some(
    (p) =>
      p.kind === 'downtown_seed' &&
      !p.isDraft &&
      (p.constructionDaysRemaining ?? 0) <= 0 &&
      resolveCivicTier(p, body) >= 2
  );
  return !hasUpgradedCivic;
}

/**
 * Computes hard `popCap` ceiling on uninhabitable worlds directly from total
 * built Pressurized Dome volume plus the small pressurized bunker inside an Initial Outpost.
 */
export function computeUninhabitableDomePopCap(
  cell: VoronoiCell,
  body: WorldBody,
  state: GameState,
  resolvedRadiusM: number
): number {
  const pins = cell.surfacePins ?? [];
  let cap = 0;
  let outpostBunkerCap = 0;
  for (const p of pins) {
    if (p.isDraft || (p.constructionDaysRemaining ?? 0) > 0) continue;
    if (p.kind === 'dome_core') {
      const dm = computeDomeMetrics(p, cell, body, state, resolvedRadiusM);
      cap += Math.round(dm.volumeKm3 * DOME_POP_PER_KM3);
    } else if (p.kind === 'downtown_seed') {
      outpostBunkerCap = Math.max(outpostBunkerCap, OUTPOST_BUNKER_POP_CAP, p.deltaPopCap ?? 0);
    }
  }
  return cap + outpostBunkerCap;
}

export function getPinJobRequirement(
  pin: Pick<SurfacePin, 'kind' | 'civicTier' | 'id' | 'areaKm2'>,
  body: Pick<WorldBody, 'isHomeworld'>
): number {
  if (pin.kind === 'downtown_seed') {
    return CIVIC_CORE_TIERS[resolveCivicTier(pin, body)].jobs;
  }
  const base = BASE_PIN_JOBS[pin.kind] ?? 5_000;
  if (AREA_JOB_KINDS.has(pin.kind)) {
    const scale = Math.max(0.25, (pin.areaKm2 ?? REFERENCE_ZONE_KM2) / REFERENCE_ZONE_KM2);
    return Math.round(base * scale);
  }
  return base;
}

export interface PinStaffingEntry {
  jobsRequired: number;
  jobsFilled: number;
  staffingRatio: number;
}

export interface TileStaffingSummary {
  workforceAvailable: number;
  totalJobsRequired: number;
  totalJobsFilled: number;
  openJobs: number;
  freeHousing: number;
  migrationPull: number;
  byPinId: Record<string, PinStaffingEntry>;
}

/**
 * Priority-allocates available workforce across built buildings on a tile.
 * Unstaffed mines/factories receive `staffingRatio = 0` (0% output while still paying full upkeep).
 */
export function computeTileStaffingAndMigration(
  cell: VoronoiCell,
  body: WorldBody,
  tilePopulation: number,
  popCap: number,
  pregenPins: readonly SurfacePin[] = []
): TileStaffingSummary {
  const allPins = [...(cell.surfacePins ?? []), ...pregenPins];
  const byPinId: Record<string, PinStaffingEntry> = {};

  // Homeworld & legacy unseeded tiles (no explicit cell.population) remain gracefully staffed
  const useStrictStaffing = !body.isHomeworld && cell.population !== undefined;
  const workforceAvailable = useStrictStaffing
    ? Math.max(0, Math.round(tilePopulation * 0.65))
    : Math.max(Math.round(tilePopulation * 0.50), 1_000_000);

  const built = allPins.filter((p) => {
    const isPregen = p.id.startsWith('pregen-');
    return isPregen || (!p.isDraft && (p.constructionDaysRemaining ?? 0) <= 0);
  });

  const prio = (p: SurfacePin) =>
    PRIORITY_1_UTILITY.has(p.kind) ? 1 : PRIORITY_2_LIFE.has(p.kind) ? 2 : 3;

  const sorted = built.slice().sort((a, b) => prio(a) - prio(b));

  let remaining = workforceAvailable;
  let totalJobsRequired = 0;
  let totalJobsFilled = 0;

  for (const p of sorted) {
    const req = getPinJobRequirement(p, body);
    totalJobsRequired += req;
    if (req <= 0) {
      byPinId[p.id] = { jobsRequired: 0, jobsFilled: 0, staffingRatio: 1 };
      continue;
    }
    const filled = useStrictStaffing ? Math.min(remaining, req) : req;
    remaining = Math.max(0, remaining - filled);
    totalJobsFilled += filled;
    const ratio = filled <= 0 ? 0 : Math.min(1, filled / req);
    byPinId[p.id] = {
      jobsRequired: req,
      jobsFilled: filled,
      staffingRatio: Math.round(ratio * 1000) / 1000,
    };
  }

  // Non-built pins report 0 filled so tooltips show required jobs accurately
  for (const p of allPins) {
    if (byPinId[p.id]) continue;
    byPinId[p.id] = {
      jobsRequired: getPinJobRequirement(p, body),
      jobsFilled: 0,
      staffingRatio: 0,
    };
  }

  const openJobs = Math.max(0, totalJobsRequired - totalJobsFilled);
  const freeHousing = Math.max(0, Math.round(popCap - tilePopulation));
  const rawPull = Math.min(100, Math.round((openJobs / 15_000) * 35 + (openJobs > 0 ? 12 : 0)));
  const migrationPull = freeHousing <= 0 ? Math.min(5, rawPull) : rawPull;

  return {
    workforceAvailable,
    totalJobsRequired,
    totalJobsFilled,
    openJobs,
    freeHousing,
    migrationPull,
    byPinId,
  };
}
