/**
 * Zook Astro: Early Space Age — Starship Fuel Economy, Refining Recipes,
 * Multi-Thruster Stacking, Antimatter Production Lifecycle & Separate FTL Gate
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 */

import {
  deriveShipKinematics,
  type ShipPropulsionSpec,
  type ThrusterModeSpec,
} from '../../sim/propulsion';
import type {
  FactionState,
  FleetUnit,
  GameResourceKey,
  GameState,
  ResourceMap,
  ResourceMeta,
  ShipClassId,
  ShipDesign,
  ShipModuleDef,
  WorldBody,
} from './types';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface RefiningRecipe {
  id: 'ice_electrolysis' | 'organics_cracking';
  label: string;
  inputResource: GameResourceKey;
  inputPerUnit: number;
  outputs: Partial<ResourceMap>;
  note: string;
}

/**
 * Clean 1:1 total-output refining abstractions (tunable gameplay ratios):
 *   - Ice Electrolysis: 1 Ice -> 0.5 Gas + 0.5 Oxygen
 *   - Organics Cracking / Pyrolysis: 1 Organics -> 0.5 Gas + 0.5 Polymers
 */
export const REFINING_RECIPES: Record<RefiningRecipe['id'], RefiningRecipe> = {
  ice_electrolysis: {
    id: 'ice_electrolysis',
    label: 'Ice Electrolysis',
    inputResource: 'water',
    inputPerUnit: 1,
    outputs: { gas: 0.5, oxygen: 0.5 },
    note: '1 Ice → 0.5 Gas + 0.5 Oxygen',
  },
  organics_cracking: {
    id: 'organics_cracking',
    label: 'Organics Cracking / Pyrolysis',
    inputResource: 'organics',
    inputPerUnit: 1,
    outputs: { gas: 0.5, polymers: 0.5 },
    note: '1 Organics → 0.5 Gas + 0.5 Polymers',
  },
};

export const HULL_MAX_THRUSTERS: Record<ShipClassId, number> = {
  probe: 2,
  lander: 2,
  shuttle: 3,
  corvette: 3,
  freighter: 4,
  frigate: 4,
  colony_ark: 5,
  ftl_vessel: 6,
};

/** Canonical display order for deduplicated Fuel Manifest badges. */
export const FUEL_MANIFEST_ORDER: readonly GameResourceKey[] = [
  'gas',
  'organics',
  'oxygen',
  'nobleGases',
  'actinides',
  'antimatter',
  'energy',
];

export const DEFAULT_LEGACY_FUEL_MANIFEST: readonly GameResourceKey[] = [
  'gas',
  'oxygen',
  'energy',
];

export const ANTIMATTER_JUMP_COST = {
  antimatter: 0.4,
  energy: 4.0,
} as const;

const HAB_MODULE_IDS: ReadonlySet<string> = new Set([
  'colonist_berths',
  'crew_hab',
  'arcology_cryopod',
]);

/**
 * Classifies a hull as crewed (subject to the species-relative 2.0 × g_homeworld cap)
 * vs unmanned (automated probes, bulk freighters & tankers ignore the biological cap).
 */
export function isShipHullCrewed(
  hullId: ShipClassId,
  modules?: Partial<Record<string, string>>
): boolean {
  if (hullId === 'probe') return false;
  if (hullId === 'freighter') {
    const cargo = modules?.cargo;
    return Boolean(cargo && HAB_MODULE_IDS.has(cargo));
  }
  return true;
}

function addPartialMap(target: Partial<ResourceMap>, src?: Partial<ResourceMap>): void {
  if (!src) return;
  for (const [k, v] of Object.entries(src)) {
    if (typeof v === 'number' && v > 0) {
      const key = k as GameResourceKey;
      target[key] = round2((target[key] ?? 0) + v);
    }
  }
}

export function sortFuelManifest(keys: Iterable<GameResourceKey>): GameResourceKey[] {
  const unique = new Set<GameResourceKey>(keys);
  return Array.from(unique).sort((a, b) => {
    const ia = FUEL_MANIFEST_ORDER.indexOf(a);
    const ib = FUEL_MANIFEST_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
}

export function formatFuelManifestLabel(
  manifest: readonly GameResourceKey[],
  metaByKey: Record<GameResourceKey, Pick<ResourceMeta, 'label'>>
): string {
  if (manifest.length === 0) return 'None';
  return manifest
    .map((k) => {
      const lbl = metaByKey[k]?.label ?? k;
      return lbl.split('(')[0].trim();
    })
    .join(' + ');
}

export interface MultiThrusterAggregation {
  thrusters: string[];
  totalThrustN: number;
  surfaceSafeThrustN: number;
  surfaceSafeAccelMs2: number;
  surfaceSafeAccelG: number;
  hasOrbitalOnlyThruster: boolean;
  effectiveExhaustVelocityMs: number;
  totalFuelConsumption: Partial<ResourceMap>;
  totalEnergyDrawKw: number;
  throttle: number;
  effectiveFuelBurn: Partial<ResourceMap>;
  effectiveEnergyDrawKw: number;
  fuelManifest: GameResourceKey[];
  addedDryMassT: number;
  addedFuelMassT: number;
  addedCost: Partial<ResourceMap>;
  addedUpkeep: Partial<ResourceMap>;
  hullBonus: number;
  attackBonus: number;
  defenseBonus: number;
  speedBonus: number;
  hasFtlDrive: boolean;
  propulsion: ShipPropulsionSpec;
  kinematics: ReturnType<typeof deriveShipKinematics>;
}

/**
 * Sums thrust, fuel consumption, energy draw, mass, and cost across any combination
 * of stacked sublight thruster modules. A separate FTL module adds `antimatter` and
 * `energy` to the hull's fuel manifest and power draw, while NEVER altering sublight
 * `totalThrustN` or in-system transit speed.
 */
export function aggregateMultiThrusterPropulsion(
  hullId: ShipClassId,
  baseDryMassT: number,
  defaultFuelMassT: number,
  thrustScale: number,
  thrusterIds: readonly string[],
  otherModules: readonly ShipModuleDef[],
  ftlModule: ShipModuleDef | null | undefined,
  allModules: readonly ShipModuleDef[],
  fuelMassOverrideT?: number,
  crewOpts?: {
    isCrewed?: boolean;
    crewHomeworldGravityG?: number;
    crewHomeworldGravitiesG?: readonly number[];
    extraMaxThrusters?: number;
  }
): MultiThrusterAggregation {
  const maxSlots = (HULL_MAX_THRUSTERS[hullId] ?? 2) + Math.max(0, crewOpts?.extraMaxThrusters ?? 0);
  const resolvedThrusterDefs: ShipModuleDef[] = [];
  const resolvedIds: string[] = [];

  for (const id of thrusterIds) {
    if (resolvedIds.length >= maxSlots) break;
    const mod = allModules.find((m) => m.id === id && m.category === 'propulsion');
    if (mod) {
      resolvedThrusterDefs.push(mod);
      resolvedIds.push(mod.id);
    }
  }

  let hasOrbitalOnlyThruster = false;
  let addedDryMassT = 0;
  let addedFuelMassT = 0;
  let totalEnergyDrawKw = 0;
  let hullBonus = 0;
  let attackBonus = 0;
  let defenseBonus = 0;
  let speedBonus = 0;

  const totalFuelConsumption: Partial<ResourceMap> = {};
  const addedCost: Partial<ResourceMap> = {};
  const addedUpkeep: Partial<ResourceMap> = {};
  const manifestSet = new Set<GameResourceKey>();
  const modeById = new Map<string, ThrusterModeSpec>();

  const ingestModule = (mod: ShipModuleDef, isThruster: boolean) => {
    addPartialMap(addedCost, mod.cost);
    addPartialMap(addedUpkeep, mod.upkeep);
    hullBonus += mod.hullBonus;
    attackBonus += mod.attackBonus;
    defenseBonus += mod.defenseBonus;
    speedBonus += mod.speedBonus;
    addedDryMassT += mod.dryMassT ?? 0;
    addedFuelMassT += mod.fuelMassT ?? 0;
    if (mod.powerDrawKw && mod.powerDrawKw > 0) {
      totalEnergyDrawKw += mod.powerDrawKw;
    }
    if (mod.fuelConsumption) {
      addPartialMap(totalFuelConsumption, mod.fuelConsumption);
      for (const [k, v] of Object.entries(mod.fuelConsumption)) {
        if (typeof v === 'number' && v > 0) {
          manifestSet.add(k as GameResourceKey);
        }
      }
    }
    if (isThruster && mod.thrustN) {
      const scaledF = mod.thrustN * thrustScale;
      const ve = Math.max(100, mod.exhaustVelocityMs ?? 4_500);
      if (mod.orbitalOnly) {
        hasOrbitalOnlyThruster = true;
      }
      // Group identical thrusters into a single engine mode (only one mode fires at once!)
      const existing = modeById.get(mod.id);
      if (existing) {
        existing.count += 1;
        existing.thrustN += scaledF;
      } else {
        modeById.set(mod.id, {
          id: mod.id,
          label: mod.label,
          count: 1,
          thrustN: scaledF,
          exhaustVelocityMs: ve,
          orbitalOnly: Boolean(mod.orbitalOnly),
        });
      }
    }
  };

  for (const tMod of resolvedThrusterDefs) {
    ingestModule(tMod, true);
  }
  for (const oMod of otherModules) {
    ingestModule(oMod, false);
  }
  const hasFtlDrive = Boolean(ftlModule?.isFtlModule);
  if (ftlModule) {
    ingestModule(ftlModule, false);
  }

  const modes = Array.from(modeById.values());
  // Fallback station-keeping RCS if player stripped every thruster
  const finalThrustN =
    modes.length > 0 ? Math.max(...modes.map((m) => m.thrustN)) : 450_000 * thrustScale;
  const safeModes = modes.filter((m) => !m.orbitalOnly);
  const surfaceSafeThrustN =
    resolvedThrusterDefs.length === 0
      ? finalThrustN
      : safeModes.length > 0
        ? Math.max(...safeModes.map((m) => m.thrustN))
        : 0;
  const effectiveExhaustVelocityMs =
    modes.length > 0 ? Math.max(...modes.map((m) => m.exhaustVelocityMs)) : 4_500;

  const dryMassT = Math.max(1, baseDryMassT + addedDryMassT);
  const fuelMassT =
    fuelMassOverrideT !== undefined && Number.isFinite(fuelMassOverrideT)
      ? Math.max(1, fuelMassOverrideT)
      : Math.max(1, defaultFuelMassT + addedFuelMassT);
  const wetMassKg = (dryMassT + fuelMassT) * 1_000;
  const surfaceSafeAccelMs2 = surfaceSafeThrustN / wetMassKg;
  const surfaceSafeAccelG = surfaceSafeAccelMs2 / 9.80665;

  const propulsion: ShipPropulsionSpec = {
    dryMassT,
    fuelMassT,
    thrustN: finalThrustN,
    exhaustVelocityMs: effectiveExhaustVelocityMs,
    powerDrawKw: totalEnergyDrawKw,
    modes: modes.length > 0 ? modes : undefined,
    isCrewed: crewOpts?.isCrewed,
    crewHomeworldGravityG: crewOpts?.crewHomeworldGravityG,
    crewHomeworldGravitiesG: crewOpts?.crewHomeworldGravitiesG,
  };

  const kinematics = deriveShipKinematics(propulsion);
  const throttle = kinematics.throttle;
  const effectiveFuelBurn: Partial<ResourceMap> = {};
  for (const [k, v] of Object.entries(totalFuelConsumption)) {
    if (typeof v === 'number' && v > 0) {
      effectiveFuelBurn[k as GameResourceKey] = Math.round(v * throttle * 10000) / 10000;
    }
  }
  const effectiveEnergyDrawKw = Math.round(totalEnergyDrawKw * throttle * 100) / 100;

  return {
    thrusters: resolvedIds,
    totalThrustN: finalThrustN,
    surfaceSafeThrustN,
    surfaceSafeAccelMs2,
    surfaceSafeAccelG,
    hasOrbitalOnlyThruster,
    effectiveExhaustVelocityMs,
    totalFuelConsumption,
    totalEnergyDrawKw,
    throttle,
    effectiveFuelBurn,
    effectiveEnergyDrawKw,
    fuelManifest: sortFuelManifest(manifestSet),
    addedDryMassT,
    addedFuelMassT,
    addedCost,
    addedUpkeep,
    hullBonus,
    attackBonus,
    defenseBonus,
    speedBonus,
    hasFtlDrive,
    propulsion,
    kinematics,
  };
}

export interface FleetRefuelStatus {
  manifest: GameResourceKey[];
  missing: GameResourceKey[];
  low: GameResourceKey[];
  supplyFactor: number;
}

/**
 * Checks ONLY the resources listed in the ship's Fuel Manifest against the docked
 * colony/empire depot stockpile (e.g., Methylox ignores `gas`; NTR ignores `oxygen`).
 */
export function evaluateFleetRefuelStatus(
  _fleet: Pick<FleetUnit, 'shipClass' | 'isFtl'>,
  design: Pick<ShipDesign, 'fuelManifest' | 'totalFuelConsumption'> | null | undefined,
  faction: Pick<FactionState, 'resources'> | null | undefined
): FleetRefuelStatus {
  const manifest: GameResourceKey[] =
    design?.fuelManifest && design.fuelManifest.length > 0
      ? [...design.fuelManifest]
      : [...DEFAULT_LEGACY_FUEL_MANIFEST];

  if (!faction) {
    return { manifest, missing: [], low: [], supplyFactor: 1.0 };
  }

  const missing: GameResourceKey[] = [];
  const low: GameResourceKey[] = [];
  for (const key of manifest) {
    const avail = faction.resources[key] ?? 0;
    const lowThresh =
      key === 'antimatter' ? 0.5 : key === 'actinides' || key === 'nobleGases' ? 2.5 : 10;
    const emptyThresh = key === 'antimatter' ? 0.05 : key === 'actinides' || key === 'nobleGases' ? 0.1 : 0.5;
    if (avail <= emptyThresh) {
      missing.push(key);
    } else if (avail < lowThresh) {
      low.push(key);
    }
  }

  const supplyFactor = missing.length > 0 ? 0.5 : low.length > 0 ? 0.8 : 1.0;
  return { manifest, missing, low, supplyFactor };
}

export interface SurfaceGravityBenchmark {
  id: 'ceres' | 'moon' | 'mars' | 'earth';
  label: string;
  gravityG: number;
}

/** Standard planetary gravity benchmarks for Ship Designer TWR chips. */
export const SURFACE_GRAVITY_BENCHMARKS: readonly SurfaceGravityBenchmark[] = [
  { id: 'ceres', label: 'Ceres', gravityG: 0.03 },
  { id: 'moon', label: 'Moon', gravityG: 0.16 },
  { id: 'mars', label: 'Mars', gravityG: 0.38 },
  { id: 'earth', label: 'Earth', gravityG: 1.0 },
];

export interface SurfaceTwrEvaluation {
  rawAccelG: number;
  surfaceSafeAccelG: number;
  surfaceGravityG: number;
  canEnterAtmosphere: boolean;
  hasOrbitalOnlyThruster: boolean;
  isHybridLoadout: boolean;
  blockedByHazardousThrusterOnly: boolean;
  passesGravity: boolean;
  canOperateOnSurface: boolean;
  isOrbitalOnlyVsEarth: boolean;
  benchmarks: Array<SurfaceGravityBenchmark & { pass: boolean }>;
  surfaceBuildReason: string | null;
  landingWarning: string | null;
  landingWarningShort: string | null;
}

export interface SurfaceTwrOptions {
  hasOrbitalStation?: boolean;
  surfaceSafeAccelG?: number;
  hasOrbitalOnlyThruster?: boolean;
}

export function getDesignSurfaceSafeAccelG(
  design?: Pick<ShipDesign, 'surfaceSafeAccelG' | 'kinematics' | 'totalThrustN' | 'propulsion' | 'hasOrbitalOnlyThruster'> | null,
  fallbackRawAccelG?: number
): number {
  if (design && typeof design.surfaceSafeAccelG === 'number' && Number.isFinite(design.surfaceSafeAccelG)) {
    return Math.max(0, design.surfaceSafeAccelG);
  }
  if (design?.kinematics && Number.isFinite(design.kinematics.rawInitialAccelG)) {
    return Math.max(0, design.kinematics.rawInitialAccelG);
  }
  if (design?.totalThrustN && design?.propulsion) {
    const wetKg = Math.max(1, (design.propulsion.dryMassT + design.propulsion.fuelMassT) * 1_000);
    return Math.max(0, design.totalThrustN / wetKg / 9.80665);
  }
  return Number.isFinite(fallbackRawAccelG) ? Math.max(0, fallbackRawAccelG!) : 0;
}

export function formatAccelG(g: number): string {
  if (!Number.isFinite(g) || g <= 0) return '0.00g';
  if (g >= 100) return `${g.toFixed(0)}g`;
  if (g >= 10) return `${g.toFixed(1)}g`;
  if (g >= 0.01) return `${g.toFixed(2)}g`;
  return `${g.toFixed(3)}g`;
}

/**
 * Evaluates a hull's surface-safe thrust-to-weight acceleration (`a_surfaceSafe`)
 * against standard gravity benchmarks and a target body's surface gravity.
 * `orbitalOnly` drives (NTR, Fusion, Antimatter) are excluded from surface thrust.
 */
export function evaluateSurfaceTwrCapability(
  rawAccelG: number,
  canEnterAtmosphere: boolean,
  surfaceGravityG: number,
  optsOrHasStation?: boolean | SurfaceTwrOptions
): SurfaceTwrEvaluation {
  const EPS = 1e-4;
  const opts: SurfaceTwrOptions =
    typeof optsOrHasStation === 'boolean'
      ? { hasOrbitalStation: optsOrHasStation }
      : (optsOrHasStation ?? {});
  const hasOrbitalStation = opts.hasOrbitalStation;
  const gSafe = Math.max(0, surfaceGravityG);
  const rawSafe = Number.isFinite(rawAccelG) ? Math.max(0, rawAccelG) : 0;
  const effectiveSurfaceAccelG =
    typeof opts.surfaceSafeAccelG === 'number' && Number.isFinite(opts.surfaceSafeAccelG)
      ? Math.max(0, opts.surfaceSafeAccelG)
      : rawSafe;
  const hasOrbitalOnlyThruster = Boolean(opts.hasOrbitalOnlyThruster);
  const blockedByHazardousThrusterOnly = hasOrbitalOnlyThruster && effectiveSurfaceAccelG <= EPS;
  const isHybridLoadout = hasOrbitalOnlyThruster && effectiveSurfaceAccelG > EPS;

  const passesGravity = effectiveSurfaceAccelG > gSafe + EPS;
  const canOperateOnSurface = canEnterAtmosphere && passesGravity;
  const isOrbitalOnlyVsEarth = !canEnterAtmosphere || effectiveSurfaceAccelG <= 1.0 + EPS;

  const benchmarks = SURFACE_GRAVITY_BENCHMARKS.map((b) => ({
    ...b,
    pass: canEnterAtmosphere && effectiveSurfaceAccelG > b.gravityG + EPS,
  }));

  const safeLabel = formatAccelG(effectiveSurfaceAccelG);
  const surfLabel = `${gSafe.toFixed(2)}g`;

  let surfaceBuildReason: string | null = null;
  if (!canOperateOnSurface) {
    if (!canEnterAtmosphere) {
      surfaceBuildReason = 'Orbital-only hull cannot be built on surface — Build at Orbital Shipyard';
    } else if (blockedByHazardousThrusterOnly) {
      surfaceBuildReason = `Insufficient TWR (${surfLabel} required, design has 0.00g surface-safe — orbital-only drive) — Build at Orbital Shipyard`;
    } else {
      surfaceBuildReason = `Insufficient TWR (${surfLabel} required, design has ${safeLabel}${isHybridLoadout ? ' surface-safe' : ''}) — Build at Orbital Shipyard`;
    }
  }

  let landingWarning: string | null = null;
  let landingWarningShort: string | null = null;
  if (!canOperateOnSurface) {
    if (hasOrbitalStation) {
      if (!canEnterAtmosphere) {
        landingWarning = 'Orbital-only hull — Route via Orbital Station';
        landingWarningShort = 'Orbital-only — Route via Orbital Station';
      } else if (blockedByHazardousThrusterOnly) {
        landingWarning = 'Orbital-only drive cannot fire in atmosphere — Route via Orbital Station';
        landingWarningShort = 'Orbital drive — Route via Orbital Station';
      } else {
        landingWarning = `Surface TWR too low (${safeLabel} ≤ ${surfLabel}) — Route via Orbital Station`;
        landingWarningShort = `TWR ≤ ${surfLabel} — Route via Orbital Station`;
      }
    } else {
      if (!canEnterAtmosphere) {
        landingWarning = 'No Orbital Station — Ship Cannot Unload';
      } else if (blockedByHazardousThrusterOnly) {
        landingWarning = 'Orbital-only drive cannot fire in atmosphere · No Orbital Station — Ship Cannot Unload';
      } else {
        landingWarning = `Surface TWR too low (${safeLabel} ≤ ${surfLabel}) · No Orbital Station — Ship Cannot Unload`;
      }
      landingWarningShort = 'No Orbital Station — Ship Cannot Unload';
    }
  }

  return {
    rawAccelG: rawSafe,
    surfaceSafeAccelG: effectiveSurfaceAccelG,
    surfaceGravityG: gSafe,
    canEnterAtmosphere,
    hasOrbitalOnlyThruster,
    isHybridLoadout,
    blockedByHazardousThrusterOnly,
    passesGravity,
    canOperateOnSurface,
    isOrbitalOnlyVsEarth,
    benchmarks,
    surfaceBuildReason,
    landingWarning,
    landingWarningShort,
  };
}

/** True if the star system contains a dead-star remnant (neutron star, pulsar, black hole, white dwarf). */
export function isDeadStarSystem(
  starSystem?: Pick<GameState['starSystem'], 'hierarchy'> | null
): boolean {
  const stars = starSystem?.hierarchy?.stars;
  if (!stars || stars.length === 0) return false;
  for (const st of stars) {
    const raw = `${st.spectralType ?? ''} ${st.category ?? ''} ${st.label ?? ''}`.toLowerCase();
    if (
      raw.includes('pulsar') ||
      raw.includes('neutron') ||
      raw.includes('black hole') ||
      raw.includes('black_hole') ||
      raw.includes('white dwarf') ||
      raw.includes('remnant') ||
      raw.startsWith('wd ') ||
      raw.startsWith('d ')
    ) {
      return true;
    }
  }
  return false;
}

export function canBuildDeadStarHarvester(
  state: Pick<GameState, 'starSystem'>,
  body?: Pick<WorldBody, 'name' | 'orbitalTier'> | null
): { allowed: boolean; reason?: string } {
  if (isDeadStarSystem(state.starSystem)) {
    return { allowed: true };
  }
  const bName = (body?.name ?? '').toLowerCase();
  if (bName.includes('pulsar') || bName.includes('neutron') || bName.includes('black hole')) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: 'Requires dead star (pulsar, neutron star, or black hole) — use Particle Accelerator in living star systems',
  };
}

/**
 * Interstellar jump gate: FTL drives are decoupled from sublight thrusters and
 * CANNOT be used for in-system point-to-point transit. Interstellar jumps require
 * an installed FTL module powered by Antimatter + Energy.
 */
export function canPerformInterstellarJump(
  fleet: Pick<FleetUnit, 'isFtl'>,
  design: Pick<ShipDesign, 'hasFtlDrive' | 'modules'> | null | undefined,
  faction: Pick<FactionState, 'resources'> | null | undefined
): { allowed: boolean; reason?: string } {
  const hasFtl = Boolean(design?.hasFtlDrive || design?.modules?.ftl || fleet.isFtl);
  if (!hasFtl) {
    return { allowed: false, reason: 'Requires separate FTL Drive module for interstellar transit' };
  }
  if (!faction) {
    return { allowed: false, reason: 'Missing empire stockpile' };
  }
  if ((faction.resources.antimatter ?? 0) < ANTIMATTER_JUMP_COST.antimatter) {
    return {
      allowed: false,
      reason: `Requires ${ANTIMATTER_JUMP_COST.antimatter} Antimatter for interstellar jump`,
    };
  }
  if ((faction.resources.energy ?? 0) < ANTIMATTER_JUMP_COST.energy) {
    return {
      allowed: false,
      reason: `Requires ${ANTIMATTER_JUMP_COST.energy} Energy for interstellar jump`,
    };
  }
  return { allowed: true };
}
