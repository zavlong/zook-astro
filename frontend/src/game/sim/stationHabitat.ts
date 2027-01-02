/**
 * Zook Astro: Early Space Age — Space Station Cores, Spin-G / Coriolis Habitability
 * & Live Modular Orbital Expansion Engine
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 */

import { clamp } from '../../core/math/mathUtils';
import type {
  AerostatSlot,
  CoriolisComfortRating,
  GameResourceKey,
  OrbitalSlot,
  ResourceMap,
  StationBayId,
  StationChassis,
  StationDesign,
} from './types';

export const STANDARD_G = 9.80665;
export const HABITAT_COLONY_POP_THRESHOLD = 5_000;

export interface StationCoreDef {
  id: StationChassis;
  label: string;
  shortLabel: string;
  maxBays: number;
  supportsSpin: boolean;
  isOrbital: boolean;
  minRadiusM: number;
  maxRadiusM: number;
  defaultRadiusM: number;
  defaultRpm: number;
  basePopCap: number;
  baseCost: Partial<ResourceMap>;
  baseUpkeep: Partial<ResourceMap>;
  baseBuildMonths: number;
  description: string;
}

export const STATION_CORE_LIST: readonly StationCoreDef[] = [
  {
    id: 'orbital',
    label: 'Orbital Truss',
    shortLabel: 'Truss',
    maxBays: 4,
    supportsSpin: true,
    isOrbital: true,
    minRadiusM: 50,
    maxRadiusM: 260,
    defaultRadiusM: 120,
    defaultRpm: 0,
    basePopCap: 2_000,
    baseCost: { alloys: 10, electronics: 4, money: 10 },
    baseUpkeep: { energy: 0.6, money: 0.5 },
    baseBuildMonths: 2,
    description: 'Compact modular zero-g truss hub with optional light centrifuge ring.',
  },
  {
    id: 'stanford_torus',
    label: 'Stanford Torus',
    shortLabel: 'Torus',
    maxBays: 6,
    supportsSpin: true,
    isOrbital: true,
    minRadiusM: 150,
    maxRadiusM: 900,
    defaultRadiusM: 500,
    defaultRpm: 1.34,
    basePopCap: 65_000,
    baseCost: { alloys: 48, polymers: 24, electronics: 16, water: 12, money: 45 },
    baseUpkeep: { energy: 2.5, money: 1.8 },
    baseBuildMonths: 5,
    description: 'Classic rotating wheel colony supporting tens of thousands in optimal spin-G.',
  },
  {
    id: 'oneill_cylinder',
    label: "O'Neill Cylinder",
    shortLabel: "O'Neill",
    maxBays: 8,
    supportsSpin: true,
    isOrbital: true,
    minRadiusM: 400,
    maxRadiusM: 2000,
    defaultRadiusM: 1200,
    defaultRpm: 0.86,
    basePopCap: 260_000,
    baseCost: { alloys: 110, polymers: 56, electronics: 34, water: 28, money: 110 },
    baseUpkeep: { energy: 5.5, money: 4.0 },
    baseBuildMonths: 8,
    description: 'Counter-rotating twin megastructure cylinders housing massive orbital cities.',
  },
  {
    id: 'aerostat',
    label: 'Cloud Aerostat',
    shortLabel: 'Aerostat',
    maxBays: 3,
    supportsSpin: false,
    isOrbital: false,
    minRadiusM: 0,
    maxRadiusM: 0,
    defaultRadiusM: 0,
    defaultRpm: 0,
    basePopCap: 18_000,
    baseCost: { alloys: 16, polymers: 18, electronics: 8, money: 18 },
    baseUpkeep: { energy: 1.0, money: 0.8 },
    baseBuildMonths: 3,
    description: 'Buoyant ~1 bar cloud-deck habitat utilizing natural planetary gravity.',
  },
];

export const STATION_CORE_DEFS: Record<StationChassis, StationCoreDef> = Object.fromEntries(
  STATION_CORE_LIST.map((c) => [c.id, c])
) as Record<StationChassis, StationCoreDef>;

export const STATION_BAY_POP_BONUS: Partial<Record<StationBayId, number>> = {
  habitation_ring: 25_000,
  research_biodome: 12_000,
  hydroponics: 8_000,
};

export const STATION_BAY_LIFE_SUPPORT_BONUS: Partial<Record<StationBayId, number>> = {
  habitation_ring: 0.14,
  research_biodome: 0.12,
  hydroponics: 0.1,
};

export function isOrbitalChassis(chassis: StationChassis): boolean {
  return chassis !== 'aerostat';
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Computes centripetal artificial gravity in Earth `g`:
 *   omega = 2 * pi * rpm / 60
 *   a = omega^2 * radiusM
 *   g = a / 9.80665
 */
export function computeSpinGravityG(radiusM: number, rpm: number): number {
  if (!Number.isFinite(radiusM) || !Number.isFinite(rpm) || radiusM <= 0 || rpm <= 0) {
    return 0;
  }
  const omega = (2 * Math.PI * rpm) / 60;
  return round2((omega * omega * radiusM) / STANDARD_G);
}

/**
 * Computes the exact RPM required to match `targetG` at `radiusM`, clamped to `[0, 6.0]`.
 */
export function computeAutoMatchRpm(radiusM: number, targetG: number): number {
  if (!Number.isFinite(radiusM) || !Number.isFinite(targetG) || radiusM <= 0 || targetG <= 0) {
    return 0;
  }
  const omega = Math.sqrt((targetG * STANDARD_G) / radiusM);
  const rpm = (omega * 60) / (2 * Math.PI);
  return round2(clamp(rpm, 0, 6.0));
}

export function evaluateCoriolisComfort(rpm: number): {
  rating: CoriolisComfortRating;
  comfortFactor: number;
  label: string;
} {
  const safe = Math.max(0, Number.isFinite(rpm) ? rpm : 0);
  if (safe <= 2.0) {
    return { rating: 'optimal', comfortFactor: 1.0, label: 'Optimal (≤2 RPM)' };
  }
  if (safe <= 4.0) {
    return {
      rating: 'mild',
      comfortFactor: round2(clamp(1.0 - 0.14 * (safe - 2.0), 0.72, 1.0)),
      label: 'Mild Vestibular',
    };
  }
  return {
    rating: 'severe',
    comfortFactor: round2(clamp(0.72 - 0.12 * (safe - 4.0), 0.35, 0.72)),
    label: 'Severe Coriolis',
  };
}

export interface EvaluateStationHabitatParams {
  chassis: StationChassis;
  bays: readonly StationBayId[];
  spinRadiusM?: number;
  spinRpm?: number;
  homeworldGravityG?: number;
  hostBodyGravityG?: number;
}

export interface StationSpinSpecResult {
  radiusM: number;
  rpm: number;
  spinG: number;
  effectiveG: number;
  coriolisRating: CoriolisComfortRating;
  comfortFactor: number;
  gravityFactor: number;
  habitability: number;
  popCap: number;
  isHabitatColony: boolean;
  spinStressEnergyKw: number;
}

export function evaluateStationHabitat(
  params: EvaluateStationHabitatParams
): StationSpinSpecResult {
  const core = STATION_CORE_DEFS[params.chassis] ?? STATION_CORE_DEFS.orbital;
  const homeG = Math.max(0.25, params.homeworldGravityG ?? 1.0);

  const radiusM = core.supportsSpin
    ? Math.round(
        clamp(
          params.spinRadiusM ?? core.defaultRadiusM,
          core.minRadiusM,
          core.maxRadiusM
        )
      )
    : 0;
  const rpm = core.supportsSpin
    ? round2(clamp(params.spinRpm ?? core.defaultRpm, 0, 6.0))
    : 0;

  const spinG = core.supportsSpin ? computeSpinGravityG(radiusM, rpm) : 0;
  const effectiveG = core.supportsSpin
    ? spinG
    : round2(Math.max(0.15, params.hostBodyGravityG ?? 0.9));

  const comfort = core.supportsSpin
    ? evaluateCoriolisComfort(rpm)
    : { rating: 'natural' as CoriolisComfortRating, comfortFactor: 1.0, label: 'Natural Gravity' };

  // Gravity match score: peaks at 1.0 near homeworldG, 0.38 at zero-G, mild penalty above 1.4x
  let gravityFactor = 0.38;
  if (effectiveG > 0.02) {
    const ratio = effectiveG / homeG;
    if (ratio < 1.0) {
      gravityFactor = 0.38 + 0.62 * Math.pow(ratio, 0.72);
    } else if (ratio <= 1.25) {
      gravityFactor = 1.0;
    } else {
      gravityFactor = Math.max(0.45, 1.0 - (ratio - 1.25) * 0.45);
    }
  }
  gravityFactor = round2(clamp(gravityFactor, 0.35, 1.0));

  let bayPopBonus = 0;
  let lifeSupportBonus = 0;
  for (const b of params.bays) {
    bayPopBonus += STATION_BAY_POP_BONUS[b] ?? 0;
    lifeSupportBonus += STATION_BAY_LIFE_SUPPORT_BONUS[b] ?? 0;
  }

  const radiusScale =
    core.supportsSpin && core.defaultRadiusM > 0 && params.chassis !== 'orbital'
      ? Math.pow(radiusM / core.defaultRadiusM, 1.25)
      : 1.0;
  const popCap = Math.max(
    500,
    Math.round((core.basePopCap * radiusScale + bayPopBonus) / 500) * 500
  );

  const baseLifeSupport =
    params.chassis === 'oneill_cylinder'
      ? 0.92
      : params.chassis === 'stanford_torus'
        ? 0.84
        : params.chassis === 'aerostat'
          ? 0.78
          : 0.62;
  const lifeSupport = clamp(baseLifeSupport + lifeSupportBonus, 0.45, 1.0);
  const habitability = round2(clamp(gravityFactor * comfort.comfortFactor * lifeSupport, 0.12, 1.0));

  const spinStressEnergyKw = core.supportsSpin
    ? round2(Math.max(0, (rpm * rpm * radiusM) / 140))
    : 0;

  return {
    radiusM,
    rpm,
    spinG,
    effectiveG,
    coriolisRating: comfort.rating,
    comfortFactor: comfort.comfortFactor,
    gravityFactor,
    habitability,
    popCap,
    isHabitatColony: popCap >= HABITAT_COLONY_POP_THRESHOLD,
    spinStressEnergyKw,
  };
}

export function computeStationSeedPopulation(chassis: StationChassis, popCap: number): number {
  const target =
    chassis === 'oneill_cylinder'
      ? 25_000
      : chassis === 'stanford_torus'
        ? 10_000
        : chassis === 'aerostat'
          ? 4_000
          : 2_000;
  return Math.max(500, Math.min(popCap, target));
}

export interface StationExpansionDeltaResult {
  hasChanges: boolean;
  deltaCost: Partial<ResourceMap>;
  deltaMonths: number;
  addedBays: StationBayId[];
  removedBays: StationBayId[];
  chassisUpgraded: boolean;
  radiusDeltaM: number;
  summary: string;
}

function addResource(target: Partial<ResourceMap>, src: Partial<ResourceMap> | undefined, mult = 1): void {
  if (!src) return;
  for (const [k, v] of Object.entries(src)) {
    if (typeof v === 'number' && v > 0) {
      const key = k as GameResourceKey;
      target[key] = round2((target[key] ?? 0) + v * mult);
    }
  }
}

/**
 * Computes incremental delta cost & build timer for live modular expansion of an
 * already-built Orbital or Aerostat station. Players never double-pay for bays
 * already installed on the station!
 */
export function computeStationExpansionDelta(
  currentSlot: Pick<OrbitalSlot | AerostatSlot, 'chassis' | 'bays' | 'spinRadiusM' | 'spinRpm' | 'module'>,
  targetDesign: Pick<StationDesign, 'chassis' | 'bays' | 'spinRadiusM' | 'spinRpm'>,
  bayCostLookup: (bayId: StationBayId) => Partial<ResourceMap> | undefined
): StationExpansionDeltaResult {
  const curChassis: StationChassis = currentSlot.chassis ?? 'orbital';
  const curBays: StationBayId[] = currentSlot.bays ? [...currentSlot.bays] : [];
  const nextBays: StationBayId[] = [...targetDesign.bays];

  // Multiset diff so duplicate bays (e.g. 2x habitation_ring) bill accurately
  const remaining = new Map<StationBayId, number>();
  for (const b of curBays) {
    remaining.set(b, (remaining.get(b) ?? 0) + 1);
  }
  const addedBays: StationBayId[] = [];
  for (const b of nextBays) {
    const have = remaining.get(b) ?? 0;
    if (have > 0) remaining.set(b, have - 1);
    else addedBays.push(b);
  }
  const removedBays: StationBayId[] = [];
  for (const [b, cnt] of remaining.entries()) {
    for (let i = 0; i < cnt; i++) removedBays.push(b);
  }

  const chassisChanged = curChassis !== targetDesign.chassis;
  const curCore = STATION_CORE_DEFS[curChassis] ?? STATION_CORE_DEFS.orbital;
  const nextCore = STATION_CORE_DEFS[targetDesign.chassis] ?? STATION_CORE_DEFS.orbital;
  const curRad = currentSlot.spinRadiusM ?? curCore.defaultRadiusM;
  const nextRad = targetDesign.spinRadiusM ?? nextCore.defaultRadiusM;
  const radiusDeltaM = Math.round(nextRad - curRad);
  const rpmChanged =
    Math.abs((currentSlot.spinRpm ?? curCore.defaultRpm) - (targetDesign.spinRpm ?? nextCore.defaultRpm)) > 0.05;

  const hasChanges =
    chassisChanged ||
    addedBays.length > 0 ||
    removedBays.length > 0 ||
    Math.abs(radiusDeltaM) >= 10 ||
    rpmChanged;

  if (!hasChanges) {
    return {
      hasChanges: false,
      deltaCost: {},
      deltaMonths: 0,
      addedBays: [],
      removedBays: [],
      chassisUpgraded: false,
      radiusDeltaM: 0,
      summary: 'No changes',
    };
  }

  const deltaCost: Partial<ResourceMap> = {};
  let deltaMonths = 0;

  if (chassisChanged) {
    // Pay difference in core structural costs (with small retrofit surcharge)
    for (const [kRaw, v] of Object.entries(nextCore.baseCost)) {
      const k = kRaw as GameResourceKey;
      const curV = curCore.baseCost[k] ?? 0;
      const diff = (v ?? 0) - curV * 0.65;
      if (diff > 0) deltaCost[k] = round2((deltaCost[k] ?? 0) + diff);
    }
    deltaMonths += Math.max(1, nextCore.baseBuildMonths - Math.floor(curCore.baseBuildMonths * 0.5));
  }

  for (const b of addedBays) {
    addResource(deltaCost, bayCostLookup(b), 1.0);
    deltaMonths += 1;
  }

  if (!chassisChanged && radiusDeltaM > 20) {
    const radScale = Math.min(3, radiusDeltaM / 250);
    addResource(deltaCost, { alloys: 12, polymers: 6, money: 10 }, radScale);
    deltaMonths += Math.max(1, Math.round(radScale));
  }

  // Ensure a tiny minimum retrofit fee when removing/re-spinning without adding new hardware
  if (Object.keys(deltaCost).length === 0) {
    deltaCost.alloys = 4;
    deltaCost.money = 6;
  }
  deltaMonths = Math.max(1, Math.min(8, deltaMonths));

  const parts: string[] = [];
  if (chassisChanged) parts.push(`Core → ${nextCore.shortLabel}`);
  if (addedBays.length > 0) parts.push(`+${addedBays.length} bay${addedBays.length > 1 ? 's' : ''}`);
  if (removedBays.length > 0) parts.push(`-${removedBays.length} bay${removedBays.length > 1 ? 's' : ''}`);
  if (Math.abs(radiusDeltaM) >= 10) parts.push(`r ${radiusDeltaM > 0 ? '+' : ''}${radiusDeltaM}m`);
  if (rpmChanged) parts.push(`Spin tuned`);

  return {
    hasChanges: true,
    deltaCost,
    deltaMonths,
    addedBays,
    removedBays,
    chassisUpgraded: chassisChanged,
    radiusDeltaM,
    summary: parts.join(' · '),
  };
}
