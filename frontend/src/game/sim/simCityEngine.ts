/**
 * Zook Astro: Early Space Age — SimCity Mode Phase 1 Engine
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * Unified 1:1 model linking SimCity Mode & the macro tile overview:
 *   - Rural / housing districts (`agriculture_brush`, `solar_brush`, `mining_rig`, `suburbs_brush`)
 *     are measured strictly by surface **area (`km²`)** and scale costs & yields proportionally.
 *   - Discrete hubs (`dome_core`, `spaceport`, `downtown_seed`) count as individual buildings.
 *   - Instant escrow per stroke deducts empire resources immediately and starts construction timers.
 *   - `Shift` draft blueprints cost 0 until committed atomically and can be relocated freely.
 *   - Bulldoze removes hubs, area strokes, or roads with 100% `paidCost` refund.
 */

import { DISTRICTS } from './catalog';
import { EARTH_CAP_REASON, isEarthSpaceInfraPin } from './homeworldRules';
import {
  CIVIC_CORE_TIERS,
  computeTileStaffingAndMigration,
  evaluateCivicCoreUpgrade,
  resolveCivicTier,
  type CivicCoreTier,
  type CivicCoreUpgradeEval,
} from './colonyProgression';
import {
  computeDomeMetrics,
  computeEffectiveHabitabilityForPin,
  detectCraterFootprintAtDir,
  evaluateDomeHostilityAndTech,
  findCoveringActiveDome,
  findPinsInsideDome,
  type DomeMetrics,
} from './domeMechanics';
import {
  canAffordAtTile,
  createZeroStockpile,
  invalidatePlanetLogisticsCache,
  refundResourcesToTile,
  spendResourcesAtTile,
  syncExternalFactionResourceDeltaToHomeworld,
} from './localLogistics';
import { createFieldContext, dirToLatLonDeg, normalizeDir3 } from './planetFieldSampler';
import {
  buildPregeneratedCityPins,
  isFloatingWaterPinKind,
  scorePinSuitability,
  SURFACE_PIN_CATALOG,
} from './surfacePins';
import {
  computeUtilityLineCost,
  evaluateTileSpatialConnectivity,
  validateRoadPath,
  type PinConnectivityStatus,
} from './simCitySpatial';
import { formatGdpBillions, formatPopulation, getEarthCityAnchorPopM } from './tileOverview';
import type {
  DistrictType,
  FactionState,
  GameResourceKey,
  GameState,
  ResearchMap,
  ResourceMap,
  SurfaceBridgeStyle,
  SurfacePin,
  SurfacePinDensityCap,
  SurfacePinKind,
  SurfacePinSpecialization,
  SurfacePinSubVariant,
  SurfaceRoadCurveMode,
  SurfaceRoadElevationMode,
  SurfaceRoadKind,
  SurfaceRoadStroke,
  SurfaceUtilityKind,
  SurfaceUtilityLine,
  TerraformMode,
  TechId,
  TerrainFlattenPad,
  VoronoiCell,
  WorldBody,
} from './types';

export interface PowerPlantBuildingSpec {
  requiresTech?: TechId;
  cost: Partial<ResourceMap>;
  buildDays: number;
  inputs: Partial<ResourceMap>;
  outputs: Partial<ResourceMap>;
  research: Partial<ResearchMap>;
}

export const POWER_PLANT_BUILDING_SPECS: Partial<Record<SurfacePinKind, PowerPlantBuildingSpec>> = {
  fission_plant: {
    requiresTech: undefined,
    cost: { alloys: 18, silicates: 14, actinides: 6, money: 18 },
    buildDays: 40,
    inputs: { actinides: 1.7, water: 1, money: 3.0 },
    outputs: { energy: 22, money: 1.0 },
    research: { physics: 1.0 },
  },
  fusion_plant: {
    requiresTech: 'fusion_torch_drives',
    cost: { alloys: 32, electronics: 22, polymers: 16, money: 35 },
    buildDays: 60,
    inputs: { gas: 1, money: 3.5 },
    outputs: { energy: 65, money: 5.5 },
    research: { physics: 3.0, engineering: 1.5 },
  },
  oxygen_plant: {
    requiresTech: undefined,
    cost: { alloys: 12, polymers: 8, electronics: 6, money: 14 },
    buildDays: 24,
    inputs: { energy: 4, money: 1.5 },
    outputs: { oxygen: 8.5, water: 1.0, money: 1.2 },
    research: { engineering: 0.6 },
  },
  floating_farm: {
    cost: { alloys: 8, polymers: 10, money: 14 },
    buildDays: 24,
    inputs: { energy: 1, money: 1.2 },
    outputs: { food: 4.5, organics: 2.2, oxygen: 1.5, money: 1.8 },
    research: { biology: 1.0 },
  },
  floating_residence: {
    cost: { alloys: 14, polymers: 14, money: 24 },
    buildDays: 32,
    inputs: { energy: 1.5, food: 1, money: 1.5 },
    outputs: { population: 0.9, money: 4.2 },
    research: {},
  },
  floating_factory: {
    cost: { alloys: 18, metals: 12, energy: 8, money: 26 },
    buildDays: 36,
    inputs: { metals: 2, energy: 2.5, money: 2.2 },
    outputs: { alloys: 3.2, polymers: 2.6, money: 5.0 },
    research: { engineering: 1.0, materials: 0.8 },
  },
  oil_rig: {
    cost: { alloys: 16, metals: 10, money: 22 },
    buildDays: 28,
    inputs: { energy: 1.5, money: 1.8 },
    outputs: { gas: 3.8, organics: 3.2, money: 6.5 },
    research: { engineering: 0.6 },
  },
  tidal_platform: {
    cost: { alloys: 14, electronics: 8, polymers: 8, money: 18 },
    buildDays: 26,
    inputs: { money: 1.2 },
    outputs: { energy: 16, water: 2.5, money: 2.4 },
    research: { engineering: 0.8 },
  },
};

export const STANDALONE_BUILDING_SPECS = POWER_PLANT_BUILDING_SPECS;

export const REFERENCE_DISTRICT_AREA_KM2 = 4.0;

const AREA_PIN_KINDS: ReadonlySet<SurfacePinKind> = new Set([
  'agriculture_brush',
  'solar_brush',
  'mining_rig',
  'residential_brush',
  'industrial_brush',
]);

const RESIDENTIAL_ZONE_BASE_COST: Partial<ResourceMap> = {
  alloys: 6,
  polymers: 6,
  money: 12,
};

const INDUSTRIAL_ZONE_BASE_COST: Partial<ResourceMap> = {
  metals: 12,
  silicates: 10,
  energy: 8,
};

const DOME_BASE_COST: Partial<ResourceMap> = {
  alloys: 16,
  polymers: 12,
  energy: 8,
};

const DOWNTOWN_BASE_COST: Partial<ResourceMap> = {
  alloys: 18,
  electronics: 8,
  money: 20,
};

export function isAreaMeasuredPinKind(kind: SurfacePinKind): boolean {
  return AREA_PIN_KINDS.has(kind);
}

export function mapPinKindToDistrict(kind: SurfacePinKind): DistrictType | null {
  switch (kind) {
    case 'agriculture_brush':
      return 'agriculture';
    case 'solar_brush':
      return 'energy';
    case 'mining_rig':
      return 'extraction';
    case 'university':
      return 'urban_research';
    case 'data_center':
      return 'data_center';
    case 'alloy_foundry':
      return 'alloys';
    case 'electronics_fab':
      return 'electronics';
    case 'polymer_plant':
      return 'polymers';
    case 'deep_mine':
      return 'deep_mining';
    case 'trade_exchange':
      return 'trade_exchange';
    case 'seaport':
      return 'seaport';
    case 'planetary_capital':
      return 'planetary_capital';
    case 'landing_pad':
      return 'landing_pad';
    case 'spaceport':
      return 'spaceport';
    case 'space_elevator':
      return 'space_elevator';
    case 'dome_core':
    case 'downtown_seed':
    case 'residential_brush':
    case 'industrial_brush':
    case 'fission_plant':
    case 'fusion_plant':
    case 'oxygen_plant':
    case 'floating_farm':
    case 'floating_residence':
    case 'floating_factory':
    case 'oil_rig':
    case 'tidal_platform':
      return null;
  }
}

export function computePinAreaKm2(radiusRad: number, resolvedRadiusM: number): number {
  const radM = Math.max(50, radiusRad * Math.max(1000, resolvedRadiusM));
  const areaKm2 = Math.PI * (radM / 1000) * (radM / 1000);
  return Math.max(0.25, Math.round(areaKm2 * 100) / 100);
}

function scaleCost(base: Partial<ResourceMap>, mult: number): Partial<ResourceMap> {
  const out: Partial<ResourceMap> = {};
  for (const [k, v] of Object.entries(base)) {
    if (typeof v === 'number' && v > 0) {
      out[k as GameResourceKey] = Math.max(1, Math.round(v * mult * 10) / 10);
    }
  }
  return out;
}

function addCostInto(target: Partial<ResourceMap>, src?: Partial<ResourceMap> | null): void {
  if (!src) return;
  for (const [k, v] of Object.entries(src)) {
    if (typeof v === 'number' && v > 0) {
      const key = k as GameResourceKey;
      target[key] = Math.round(((target[key] ?? 0) + v) * 10) / 10;
    }
  }
}

export function computeSurfacePinCost(kind: SurfacePinKind, areaKm2: number): Partial<ResourceMap> {
  if (isAreaMeasuredPinKind(kind)) {
    const areaScale = Math.max(0.2, areaKm2 / REFERENCE_DISTRICT_AREA_KM2);
    const mapped = mapPinKindToDistrict(kind);
    const base = mapped
      ? DISTRICTS[mapped].cost
      : kind === 'industrial_brush'
        ? INDUSTRIAL_ZONE_BASE_COST
        : RESIDENTIAL_ZONE_BASE_COST;
    return scaleCost(base, areaScale);
  }
  const plantSpec = POWER_PLANT_BUILDING_SPECS[kind];
  if (plantSpec) return scaleCost(plantSpec.cost, 1);
  const mapped = mapPinKindToDistrict(kind);
  if (mapped) return scaleCost(DISTRICTS[mapped].cost, 1);
  if (kind === 'downtown_seed') {
    const baseArea = Math.PI * 0.58 * 0.58;
    const scale = Math.max(0.45, Math.min(3.0, Math.pow(areaKm2 / baseArea, 0.65)));
    return scaleCost(DOWNTOWN_BASE_COST, scale);
  }
  const baseDomeArea = Math.PI * 0.52 * 0.52;
  const domeScale = Math.max(0.4, Math.min(4.0, Math.pow(areaKm2 / baseDomeArea, 0.75)));
  return scaleCost(DOME_BASE_COST, domeScale);
}

export function computePinConstructionDays(kind: SurfacePinKind, areaKm2: number): number {
  if (isAreaMeasuredPinKind(kind)) {
    const scaled = 12 + Math.round((areaKm2 / REFERENCE_DISTRICT_AREA_KM2) * 12);
    return Math.max(10, Math.min(45, scaled));
  }
  const plantSpec = POWER_PLANT_BUILDING_SPECS[kind];
  if (plantSpec) return plantSpec.buildDays;
  const mapped = mapPinKindToDistrict(kind);
  if (mapped) return DISTRICTS[mapped].buildMonths * 20;
  if (kind === 'downtown_seed') return 45;
  return 30;
}

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function angularDistRad(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number {
  return Math.acos(Math.max(-1, Math.min(1, dot3(a, b))));
}

export function computeSurfaceRoadCost(
  points: readonly [number, number, number][],
  roadType: SurfaceRoadKind,
  resolvedRadiusM: number,
  elevationMode?: SurfaceRoadElevationMode
): { lengthKm: number; cost: Partial<ResourceMap>; days: number } {
  const R = Math.max(1000, resolvedRadiusM);
  let lenRad = 0;
  for (let i = 0; i < points.length - 1; i++) {
    lenRad += angularDistRad(normalizeDir3(points[i]), normalizeDir3(points[i + 1]));
  }
  const lengthKm = Math.max(0.2, Math.round(((lenRad * R) / 1000) * 100) / 100);
  const mode: SurfaceRoadElevationMode =
    elevationMode ?? (roadType === 'bridge' ? 'bridge' : 'ground');
  const basePerKm: Partial<ResourceMap> =
    roadType === 'corridor'
      ? { alloys: 2.5, polymers: 2.0, money: 4.0 }
      : roadType === 'dirt'
        ? { money: 1.0 }
        : roadType === 'narrow'
          ? { silicates: 1.2, money: 1.6 }
          : roadType === 'arterial'
            ? { silicates: 2.0, money: 2.5 }
            : { alloys: 1.0, silicates: 3.0, money: 4.0 };
  const mult = mode === 'tunnel' ? 2.1 : mode === 'bridge' ? 1.6 : 1.0;
  const cost = scaleCost(basePerKm, lengthKm * mult);
  if (mode === 'bridge') {
    cost.alloys = Math.round(((cost.alloys ?? 0) + 1.5 * lengthKm) * 10) / 10;
  } else if (mode === 'tunnel') {
    cost.alloys = Math.round(((cost.alloys ?? 0) + 1.5 * lengthKm) * 10) / 10;
    cost.energy = Math.round(((cost.energy ?? 0) + 2.0 * lengthKm) * 10) / 10;
  }
  const dayMult = mode === 'tunnel' ? 1.7 : mode === 'bridge' ? 1.4 : 1.0;
  const days =
    roadType === 'dirt'
      ? Math.max(3, Math.min(35, Math.round(lengthKm * 2.5 * dayMult)))
      : roadType === 'narrow'
        ? Math.max(4, Math.min(45, Math.round(lengthKm * 3.2 * dayMult)))
        : Math.max(5, Math.min(60, Math.round(lengthKm * 4 * dayMult)));
  return { lengthKm, cost, days };
}

export interface TileAreaDistrictEntry {
  district: DistrictType;
  areaKm2: number;
  areaFactor: number;
  upkeepFactor: number;
  constructingAreaKm2: number;
  draftAreaKm2: number;
}

export interface TileAreaDistrictRollup {
  byDistrict: Partial<Record<DistrictType, TileAreaDistrictEntry>>;
  totalDistrictAreaKm2: number;
  residentialAreaKm2: number;
  residentialConstructingAreaKm2: number;
  residentialDraftAreaKm2: number;
  industrialAreaKm2: number;
  industrialUpkeepAreaKm2: number;
  industrialConstructingAreaKm2: number;
  industrialDraftAreaKm2: number;
  completedHubsByDistrict: Partial<Record<DistrictType, number>>;
  upkeepHubsByDistrict: Partial<Record<DistrictType, number>>;
  completedStandaloneByKind: Partial<Record<SurfacePinKind, number>>;
  upkeepStandaloneByKind: Partial<Record<SurfacePinKind, number>>;
  completedFissionCount: number;
  completedFusionCount: number;
  completedHubCount: number;
  constructingCount: number;
  draftCount: number;
}

export function computeTileAreaDistrictRollup(
  cell: VoronoiCell,
  body: WorldBody,
  pregenPins: readonly SurfacePin[] = []
): TileAreaDistrictRollup {
  const byDistrict: Partial<Record<DistrictType, TileAreaDistrictEntry>> = {};
  const completedHubsByDistrict: Partial<Record<DistrictType, number>> = {};
  const upkeepHubsByDistrict: Partial<Record<DistrictType, number>> = {};
  const completedStandaloneByKind: Partial<Record<SurfacePinKind, number>> = {};
  const upkeepStandaloneByKind: Partial<Record<SurfacePinKind, number>> = {};
  let completedFissionCount = 0;
  let completedFusionCount = 0;
  let totalDistrictAreaKm2 = 0;
  let residentialAreaKm2 = 0;
  let residentialConstructingAreaKm2 = 0;
  let residentialDraftAreaKm2 = 0;
  let industrialAreaKm2 = 0;
  let industrialUpkeepAreaKm2 = 0;
  let industrialConstructingAreaKm2 = 0;
  let industrialDraftAreaKm2 = 0;
  let completedHubCount = 0;
  let constructingCount = 0;
  let draftCount = 0;

  const estR = Math.max(120_000, (body.radiusEarth || 1) * 637_100);
  const conn =
    (cell.surfacePins?.length ?? 0) > 0
      ? evaluateTileSpatialConnectivity(cell, body, pregenPins, estR)
      : null;
  const approxPop = Math.max(0, cell.population ?? (body.isHomeworld ? 2_000_000 : 100_000));
  const staffing =
    (cell.surfacePins?.length ?? 0) > 0
      ? computeTileStaffingAndMigration(cell, body, approxPop, Math.max(approxPop, 25_000), pregenPins)
      : null;

  for (const p of cell.surfacePins ?? []) {
    const isDraft = Boolean(p.isDraft);
    const isConstructing = !isDraft && (p.constructionDaysRemaining ?? 0) > 0;
    if (isDraft) draftCount++;
    else if (isConstructing) constructingCount++;

    const areaKm2 = p.areaKm2 ?? computePinAreaKm2(p.radiusRad, estR);
    const mapped = p.districtType ?? mapPinKindToDistrict(p.kind);
    const effMult = conn?.byPinId[p.id]?.totalEfficiencyMult ?? 1.0;
    const staffRatio = staffing?.byPinId[p.id]?.staffingRatio ?? 1.0;
    const outMult = effMult * staffRatio;

    if (p.kind === 'residential_brush') {
      if (isDraft) residentialDraftAreaKm2 += areaKm2;
      else if (isConstructing) residentialConstructingAreaKm2 += areaKm2;
      else {
        residentialAreaKm2 += areaKm2 * outMult;
        totalDistrictAreaKm2 += areaKm2;
      }
      continue;
    }

    if (p.kind === 'industrial_brush') {
      if (isDraft) industrialDraftAreaKm2 += areaKm2;
      else if (isConstructing) industrialConstructingAreaKm2 += areaKm2;
      else {
        industrialUpkeepAreaKm2 += areaKm2;
        industrialAreaKm2 += areaKm2 * outMult;
        totalDistrictAreaKm2 += areaKm2;
      }
      continue;
    }

    if (isAreaMeasuredPinKind(p.kind) && mapped) {
      const entry =
        byDistrict[mapped] ??
        (byDistrict[mapped] = {
          district: mapped,
          areaKm2: 0,
          areaFactor: 0,
          upkeepFactor: 0,
          constructingAreaKm2: 0,
          draftAreaKm2: 0,
        });
      if (isDraft) {
        entry.draftAreaKm2 = Math.round((entry.draftAreaKm2 + areaKm2) * 100) / 100;
      } else if (isConstructing) {
        entry.constructingAreaKm2 = Math.round((entry.constructingAreaKm2 + areaKm2) * 100) / 100;
      } else {
        const rawScale = areaKm2 / REFERENCE_DISTRICT_AREA_KM2;
        entry.areaKm2 = Math.round((entry.areaKm2 + areaKm2) * 100) / 100;
        entry.upkeepFactor = Math.round((entry.upkeepFactor + rawScale) * 100) / 100;
        entry.areaFactor = Math.round((entry.areaFactor + rawScale * outMult) * 100) / 100;
        totalDistrictAreaKm2 += areaKm2;
      }
    } else if (!isDraft && !isConstructing) {
      completedHubCount++;
      if (POWER_PLANT_BUILDING_SPECS[p.kind]) {
        upkeepStandaloneByKind[p.kind] =
          Math.round(((upkeepStandaloneByKind[p.kind] ?? 0) + 1) * 100) / 100;
        completedStandaloneByKind[p.kind] =
          Math.round(((completedStandaloneByKind[p.kind] ?? 0) + outMult) * 100) / 100;
        if (p.kind === 'fission_plant') completedFissionCount += outMult;
        else if (p.kind === 'fusion_plant') completedFusionCount += outMult;
      } else if (mapped) {
        upkeepHubsByDistrict[mapped] =
          Math.round(((upkeepHubsByDistrict[mapped] ?? 0) + 1) * 100) / 100;
        completedHubsByDistrict[mapped] =
          Math.round(((completedHubsByDistrict[mapped] ?? 0) + outMult) * 100) / 100;
      }
    }
  }

  for (const r of cell.surfaceRoads ?? []) {
    if (r.isDraft) draftCount++;
    else if ((r.constructionDaysRemaining ?? 0) > 0) constructingCount++;
  }
  for (const u of cell.surfaceUtilities ?? []) {
    if (u.isDraft) draftCount++;
    else if ((u.constructionDaysRemaining ?? 0) > 0) constructingCount++;
  }

  return {
    byDistrict,
    totalDistrictAreaKm2: Math.round(totalDistrictAreaKm2 * 100) / 100,
    residentialAreaKm2: Math.round(residentialAreaKm2 * 100) / 100,
    residentialConstructingAreaKm2: Math.round(residentialConstructingAreaKm2 * 100) / 100,
    residentialDraftAreaKm2: Math.round(residentialDraftAreaKm2 * 100) / 100,
    industrialAreaKm2: Math.round(industrialAreaKm2 * 100) / 100,
    industrialUpkeepAreaKm2: Math.round(industrialUpkeepAreaKm2 * 100) / 100,
    industrialConstructingAreaKm2: Math.round(industrialConstructingAreaKm2 * 100) / 100,
    industrialDraftAreaKm2: Math.round(industrialDraftAreaKm2 * 100) / 100,
    completedHubsByDistrict,
    upkeepHubsByDistrict,
    completedStandaloneByKind,
    upkeepStandaloneByKind,
    completedFissionCount,
    completedFusionCount,
    completedHubCount,
    constructingCount,
    draftCount,
  };
}

export interface PlaceEscrowResult {
  state: GameState;
  ok: boolean;
  reason?: string;
  paidCost?: Partial<ResourceMap>;
}

export function computeTerraformCost(
  radiusRad: number,
  resolvedRadiusM: number
): Partial<ResourceMap> {
  const areaKm2 = computePinAreaKm2(radiusRad, resolvedRadiusM);
  const scale = Math.max(0.5, Math.min(2.5, areaKm2 / 4.0));
  return {
    energy: Math.max(4, Math.round(6 * scale)),
    money: Math.max(8, Math.round(12 * scale)),
  };
}

export function applySimCityTerraformWithEscrow(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  localDir: readonly [number, number, number],
  radiusRad: number,
  resolvedRadiusM: number,
  opts?: { mode?: TerraformMode; targetHeightM?: number }
): PlaceEscrowResult {
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  const fIdx = state.factions.findIndex((f) => f.id === factionId);
  if (bIdx < 0 || fIdx < 0) return { state, ok: false, reason: 'Invalid body/faction' };
  const body = state.bodies[bIdx];
  const faction = state.factions[fIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return { state, ok: false, reason: 'Invalid tile' };
  const cell = body.voronoiCells[cIdx];

  const dir = normalizeDir3(localDir);
  const mode: TerraformMode = opts?.mode ?? 'level';
  const targetHeightM =
    opts?.targetHeightM ?? (mode === 'raise' || mode === 'lower' ? 35 : undefined);
  if (
    mode === 'level' &&
    cell.terrainFlattens?.some(
      (p) =>
        (p.mode ?? 'level') === 'level' &&
        angularDistRad(dir, p.localDir) <= radiusRad * 0.35 &&
        Math.abs((p.targetHeightM ?? 0) - (targetHeightM ?? 0)) < 2
    )
  ) {
    return { state, ok: false, reason: 'Already leveled here' };
  }
  const cost = computeTerraformCost(radiusRad, resolvedRadiusM);
  const working: GameState = {
    ...state,
    factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
    bodies: state.bodies.map((b, i) =>
      i !== bIdx
        ? b
        : {
            ...b,
            voronoiCells: b.voronoiCells.map((c) =>
              c.localStockpile ? { ...c, localStockpile: { ...c.localStockpile } } : c
            ),
          }
    ),
  };
  syncExternalFactionResourceDeltaToHomeworld(working, factionId);
  if (!canAffordAtTile(working, working.bodies[bIdx], working.bodies[bIdx].voronoiCells[cIdx], factionId, cost)) {
    return { state, ok: false, reason: 'Insufficient local resources' };
  }
  spendResourcesAtTile(working, working.bodies[bIdx], working.bodies[bIdx].voronoiCells[cIdx], factionId, cost);

  const pad: TerrainFlattenPad = {
    id: `flat-${state.nextEntitySeq}`,
    cellId: cell.id,
    factionId,
    localDir: dir,
    radiusRad,
    kind: 'terraform_flatten',
    mode,
    targetHeightM,
    paidCost: cost,
  };
  const nextBodies = working.bodies.map((b, i) =>
    i !== bIdx
      ? b
      : {
          ...b,
          voronoiCells: b.voronoiCells.map((c, j) =>
            j !== cIdx ? c : { ...c, terrainFlattens: [...(c.terrainFlattens ?? []), pad] }
          ),
        }
  );
  void faction;
  return {
    state: {
      ...working,
      nextEntitySeq: state.nextEntitySeq + 1,
      bodies: nextBodies,
    },
    ok: true,
    paidCost: cost,
  };
}

export function applySpecializationModifiers(
  kind: SurfacePinKind,
  subVariant: SurfacePinSubVariant | undefined,
  specialization: SurfacePinSpecialization | undefined,
  inputs: Partial<ResourceMap>,
  outputs: Partial<ResourceMap>,
  research: Partial<ResearchMap>
): void {
  const round1 = (v: number) => Math.round(v * 10) / 10;
  if (kind === 'agriculture_brush' || kind === 'floating_farm') {
    if (subVariant === 'hydroponic') {
      inputs.energy = round1((inputs.energy ?? 0) + 1);
      if (outputs.food) outputs.food = round1(outputs.food * 1.2);
    }
    if (specialization === 'food' && outputs.food) {
      outputs.food = round1(outputs.food * 1.25);
    } else if (specialization === 'oxygen') {
      outputs.oxygen = round1((outputs.oxygen ?? 0) * 1.4 + 0.5);
      outputs.organics = round1((outputs.organics ?? 0) + 0.5);
    }
  } else if (kind === 'university' && specialization && specialization !== 'balanced') {
    const fields: Array<keyof ResearchMap> = ['physics', 'materials', 'engineering', 'mathematics', 'biology'];
    for (const f of fields) {
      const val = research[f];
      if (!val) continue;
      research[f] = round1(val * (f === specialization ? 1.6 : 0.85));
    }
  } else if (kind === 'alloy_foundry' || kind === 'industrial_brush' || kind === 'floating_factory') {
    if (specialization === 'metals' && outputs.alloys) {
      outputs.alloys = round1(outputs.alloys * 1.25);
    } else if (specialization === 'silicates') {
      outputs.polymers = round1((outputs.polymers ?? 0) * 1.25 + 0.5);
      outputs.silicates = round1((outputs.silicates ?? 0) + 1.5);
    }
  } else if (kind === 'spaceport') {
    if (specialization === 'fuel') {
      outputs.gas = round1((outputs.gas ?? 0) + 2);
      outputs.water = round1((outputs.water ?? 0) + 1);
    } else if (specialization === 'throughput') {
      if (outputs.money) outputs.money = round1(outputs.money * 1.2);
      if (research.engineering) research.engineering = round1(research.engineering * 1.25);
    }
  } else if (kind === 'oxygen_plant') {
    if (specialization === 'oxygen' && outputs.oxygen) {
      outputs.oxygen = round1(outputs.oxygen * 1.35);
    } else if (specialization === 'fuel') {
      outputs.gas = round1((outputs.gas ?? 0) + 2.5);
      outputs.water = round1((outputs.water ?? 0) + 1.5);
    }
  }
}

export function placeSimCityPinWithEscrow(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  kind: SurfacePinKind,
  localDir: readonly [number, number, number],
  radiusRad: number,
  resolvedRadiusM: number,
  opts?: {
    isDraft?: boolean;
    subVariant?: SurfacePinSubVariant;
    densityCap?: SurfacePinDensityCap;
    archTheme?: number;
    specialization?: SurfacePinSpecialization;
    domeColorHex?: string;
    domeHeightM?: number;
    craterDepthM?: number;
    domeTier?: number;
    /** Test/sandbox override allowing non-space placements on a homeworld body. */
    bypassHomeworldCap?: boolean;
  }
): PlaceEscrowResult {
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  const fIdx = state.factions.findIndex((f) => f.id === factionId);
  if (bIdx < 0 || fIdx < 0) return { state, ok: false, reason: 'Invalid body/faction' };
  const body = state.bodies[bIdx];
  const faction = state.factions[fIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return { state, ok: false, reason: 'Invalid tile' };
  const cell = body.voronoiCells[cIdx];

  const dir = normalizeDir3(localDir);
  if (body.isHomeworld && !isEarthSpaceInfraPin(kind) && !opts?.bypassHomeworldCap) {
    return { state, ok: false, reason: EARTH_CAP_REASON };
  }
  if (kind === 'space_elevator' && Math.abs(cell.lat) > 12) {
    return { state, ok: false, reason: 'Space Elevator requires an equatorial tile (|lat| ≤ 12°)' };
  }
  const mappedDistrict = mapPinKindToDistrict(kind);
  const reqTech =
    POWER_PLANT_BUILDING_SPECS[kind]?.requiresTech ??
    (mappedDistrict ? DISTRICTS[mappedDistrict].requiresTech : undefined);
  if (reqTech && !faction.unlockedTechs.includes(reqTech)) {
    return { state, ok: false, reason: 'Requires technology' };
  }
  if ((cell.isOcean || cell.isIce) && !faction.unlockedTechs.includes('extreme_habitats')) {
    return { state, ok: false, reason: 'Requires Marine & Polar Habitats tech' };
  }
  if (mappedDistrict && DISTRICTS[mappedDistrict].requiresCoastalOrOcean && !cell.isCoastal && !cell.isOcean) {
    return { state, ok: false, reason: 'Requires coastal or ocean tile' };
  }
  if (mappedDistrict && DISTRICTS[mappedDistrict].maxPerBody) {
    const existingCap = body.voronoiCells.some(
      (c) =>
        c.ownerFactionId === factionId &&
        (c.district === mappedDistrict ||
          c.construction?.item === mappedDistrict ||
          c.surfacePins?.some((p) => p.kind === kind))
    );
    if (existingCap) {
      return { state, ok: false, reason: `Limit: ${DISTRICTS[mappedDistrict].maxPerBody} per planet` };
    }
  }
  const fieldCtx = createFieldContext(body, state.seed);
  let domeTier: number | undefined = opts?.domeTier;
  let craterDepthM: number | undefined = opts?.craterDepthM;
  let finalRadiusRad = radiusRad;
  if (kind === 'dome_core') {
    const hostEval = evaluateDomeHostilityAndTech(cell, body, state, faction.unlockedTechs);
    if (!hostEval.unlocked) {
      return { state, ok: false, reason: hostEval.reason ?? 'Requires higher dome tech' };
    }
    domeTier = hostEval.tier;
    if (opts?.subVariant === 'crater_dome') {
      const detected = detectCraterFootprintAtDir(dir, fieldCtx, resolvedRadiusM);
      finalRadiusRad = detected.radiusM / Math.max(1000, resolvedRadiusM);
      craterDepthM = detected.depthBelowM;
    }
  }
  const ev = scorePinSuitability(dir, kind, cell, body, fieldCtx, {
    subVariant: opts?.subVariant,
  });
  if (!ev.suitable) return { state, ok: false, reason: ev.reason };

  const areaKm2 = computePinAreaKm2(finalRadiusRad, resolvedRadiusM);
  const cost = computeSurfacePinCost(kind, areaKm2);
  const isDraft = Boolean(opts?.isDraft);
  if (!isDraft) {
    const chk = {
      ...state,
      bodies: state.bodies.map((b, i) =>
        i !== bIdx
          ? b
          : {
              ...b,
              voronoiCells: b.voronoiCells.map((c) =>
                c.localStockpile ? { ...c, localStockpile: { ...c.localStockpile } } : c
              ),
            }
      ),
      factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
    };
    syncExternalFactionResourceDeltaToHomeworld(chk, factionId);
    if (!canAffordAtTile(chk, chk.bodies[bIdx], chk.bodies[bIdx].voronoiCells[cIdx], factionId, cost)) {
      return { state, ok: false, reason: 'Insufficient local resources' };
    }
  }

  const days = computePinConstructionDays(kind, areaKm2);
  const { latDeg, lonDeg } = dirToLatLonDeg(dir);
  const isNewOffworldCivic = kind === 'downtown_seed' && !body.isHomeworld;
  const pin: SurfacePin = {
    id: `pin-${state.nextEntitySeq}`,
    cellId: cell.id,
    factionId,
    kind,
    civicTier: isNewOffworldCivic ? 1 : kind === 'downtown_seed' ? 4 : undefined,
    localDir: dir,
    lat: Math.round(latDeg * 100) / 100,
    lon: Math.round(lonDeg * 100) / 100,
    radiusRad: finalRadiusRad,
    isManual: true,
    locked: true,
    deltaMW: ev.deltaMW,
    deltaPopCap: ev.deltaPopCap,
    deltaUpkeep: ev.deltaUpkeep,
    label: isNewOffworldCivic ? 'Initial Outpost' : SURFACE_PIN_CATALOG[kind].label,
    areaKm2,
    districtType: mapPinKindToDistrict(kind) ?? undefined,
    isDraft,
    constructionDaysTotal: days,
    constructionDaysRemaining: isDraft ? days : days,
    paidCost: isDraft ? undefined : cost,
    subVariant: opts?.subVariant,
    densityCap: isNewOffworldCivic ? 'low' : opts?.densityCap,
    archTheme: opts?.archTheme,
    specialization: opts?.specialization,
    sitingBonusPct: ev.sitingBonusPct,
    sitingBonusReason: ev.sitingBonusReason,
    domeColorHex: kind === 'dome_core' ? opts?.domeColorHex : undefined,
    domeHeightM: kind === 'dome_core' ? opts?.domeHeightM : undefined,
    craterDepthM: kind === 'dome_core' ? craterDepthM : undefined,
    domeTier,
  };

  const nextBodies = state.bodies.map((b, i) =>
    i !== bIdx
      ? b
      : {
          ...b,
          logisticsGraphVersion:
            kind === 'landing_pad' || kind === 'spaceport'
              ? (b.logisticsGraphVersion ?? 0) + 1
              : b.logisticsGraphVersion,
          voronoiCells: b.voronoiCells.map((c, j) =>
            j !== cIdx
              ? c
              : {
                  ...c,
                  localStockpile: c.localStockpile ? { ...c.localStockpile } : createZeroStockpile(),
                  surfacePins: [...(c.surfacePins ?? []), pin],
                  surfaceGraphVersion: (c.surfaceGraphVersion ?? 0) + 1,
                }
          ),
        }
  );
  if (!isDraft) {
    const out: GameState = {
      ...state,
      nextEntitySeq: state.nextEntitySeq + 1,
      factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
      bodies: nextBodies,
    };
    syncExternalFactionResourceDeltaToHomeworld(out, factionId);
    spendResourcesAtTile(out, out.bodies[bIdx], out.bodies[bIdx].voronoiCells[cIdx], factionId, cost);
    if (kind === 'landing_pad' || kind === 'spaceport') invalidatePlanetLogisticsCache(bodyId);
    return { state: out, ok: true, paidCost: cost };
  }
  return {
    state: {
      ...state,
      nextEntitySeq: state.nextEntitySeq + 1,
      factions: state.factions,
      bodies: nextBodies,
    },
    ok: true,
    paidCost: undefined,
  };
}

export function placeSimCityRoadWithEscrow(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  points: readonly [number, number, number][],
  opts: {
    roadType: SurfaceRoadKind;
    widthM: number;
    resolvedRadiusM: number;
    isDraft?: boolean;
    curveMode?: SurfaceRoadCurveMode;
    elevationMode?: SurfaceRoadElevationMode;
    bridgeStyle?: SurfaceBridgeStyle;
  }
): PlaceEscrowResult {
  if (points.length < 2) return { state, ok: false, reason: 'Need at least 2 points' };
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  const fIdx = state.factions.findIndex((f) => f.id === factionId);
  if (bIdx < 0 || fIdx < 0) return { state, ok: false, reason: 'Invalid body/faction' };
  const body = state.bodies[bIdx];
  const faction = state.factions[fIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return { state, ok: false, reason: 'Invalid tile' };
  const cell = body.voronoiCells[cIdx];

  const elevationMode: SurfaceRoadElevationMode =
    opts.elevationMode ?? (opts.roadType === 'bridge' ? 'bridge' : 'ground');
  const isDraft = Boolean(opts.isDraft);
  if (!isDraft) {
    const fieldCtx = createFieldContext(body, state.seed);
    const v = validateRoadPath(points, opts.roadType, elevationMode, cell, body, fieldCtx, opts.curveMode);
    if (!v.valid) {
      return { state, ok: false, reason: v.reason };
    }
  }
  const { lengthKm, cost, days } = computeSurfaceRoadCost(
    points,
    opts.roadType,
    opts.resolvedRadiusM,
    elevationMode
  );
  let working: GameState | null = null;
  if (!isDraft) {
    working = {
      ...state,
      factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
      bodies: state.bodies.map((b, i) =>
        i !== bIdx
          ? b
          : {
              ...b,
              voronoiCells: b.voronoiCells.map((c) =>
                c.localStockpile ? { ...c, localStockpile: { ...c.localStockpile } } : c
              ),
            }
      ),
    };
    syncExternalFactionResourceDeltaToHomeworld(working, factionId);
    if (!canAffordAtTile(working, working.bodies[bIdx], working.bodies[bIdx].voronoiCells[cIdx], factionId, cost)) {
      return { state, ok: false, reason: 'Insufficient local resources' };
    }
  }
  void faction;

  const stroke: SurfaceRoadStroke = {
    id: `road-${state.nextEntitySeq}`,
    cellId,
    factionId,
    points: points.map((pt) => normalizeDir3(pt)),
    roadType: opts.roadType,
    widthM: opts.widthM,
    curveMode: opts.curveMode ?? 'straight',
    elevationMode,
    bridgeStyle: elevationMode === 'bridge' ? (opts.bridgeStyle ?? 'cable_stayed') : undefined,
    lengthKm,
    isDraft,
    constructionDaysTotal: days,
    constructionDaysRemaining: days,
    paidCost: isDraft ? undefined : cost,
  };

  const baseState = working ?? state;
  const nextBodies = baseState.bodies.map((b, i) =>
    i !== bIdx
      ? b
      : {
          ...b,
          logisticsGraphVersion: (b.logisticsGraphVersion ?? 0) + 1,
          voronoiCells: b.voronoiCells.map((c, j) =>
            j !== cIdx
              ? c
              : {
                  ...c,
                  localStockpile: c.localStockpile ? { ...c.localStockpile } : createZeroStockpile(),
                  surfaceRoads: [...(c.surfaceRoads ?? []), stroke],
                  surfaceGraphVersion: (c.surfaceGraphVersion ?? 0) + 1,
                }
          ),
        }
  );
  if (!isDraft) {
    const out: GameState = {
      ...baseState,
      nextEntitySeq: state.nextEntitySeq + 1,
      bodies: nextBodies,
    };
    spendResourcesAtTile(out, out.bodies[bIdx], out.bodies[bIdx].voronoiCells[cIdx], factionId, cost);
    invalidatePlanetLogisticsCache(bodyId);
    return { state: out, ok: true, paidCost: cost };
  }
  return {
    state: {
      ...state,
      nextEntitySeq: state.nextEntitySeq + 1,
      factions: state.factions,
      bodies: nextBodies,
    },
    ok: true,
    paidCost: undefined,
  };
}

export function placeSimCityUtilityWithEscrow(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  points: readonly [number, number, number][],
  opts: {
    kind: SurfaceUtilityKind;
    resolvedRadiusM: number;
    isDraft?: boolean;
    underground?: boolean;
  }
): PlaceEscrowResult {
  if (points.length < 2) return { state, ok: false, reason: 'Need at least 2 points' };
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  const fIdx = state.factions.findIndex((f) => f.id === factionId);
  if (bIdx < 0 || fIdx < 0) return { state, ok: false, reason: 'Invalid body/faction' };
  const body = state.bodies[bIdx];
  const faction = state.factions[fIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return { state, ok: false, reason: 'Invalid tile' };

  const underground = Boolean(opts.underground);
  const { lengthKm, cost, days } = computeUtilityLineCost(points, opts.kind, opts.resolvedRadiusM, underground);
  const isDraft = Boolean(opts.isDraft);
  let working: GameState | null = null;
  if (!isDraft) {
    working = {
      ...state,
      factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
      bodies: state.bodies.map((b, i) =>
        i !== bIdx
          ? b
          : {
              ...b,
              voronoiCells: b.voronoiCells.map((c) =>
                c.localStockpile ? { ...c, localStockpile: { ...c.localStockpile } } : c
              ),
            }
      ),
    };
    syncExternalFactionResourceDeltaToHomeworld(working, factionId);
    if (!canAffordAtTile(working, working.bodies[bIdx], working.bodies[bIdx].voronoiCells[cIdx], factionId, cost)) {
      return { state, ok: false, reason: 'Insufficient local resources' };
    }
    spendResourcesAtTile(working, working.bodies[bIdx], working.bodies[bIdx].voronoiCells[cIdx], factionId, cost);
  }
  void faction;

  const line: SurfaceUtilityLine = {
    id: `util-${state.nextEntitySeq}`,
    cellId,
    factionId,
    kind: opts.kind,
    points: points.map((pt) => normalizeDir3(pt)),
    underground,
    lengthKm,
    isDraft,
    constructionDaysTotal: days,
    constructionDaysRemaining: days,
    paidCost: isDraft ? undefined : cost,
  };

  const baseState = working ?? state;
  const nextBodies = baseState.bodies.map((b, i) =>
    i !== bIdx
      ? b
      : {
          ...b,
          voronoiCells: b.voronoiCells.map((c, j) =>
            j !== cIdx ? c : { ...c, surfaceUtilities: [...(c.surfaceUtilities ?? []), line] }
          ),
        }
  );

  return {
    state: {
      ...baseState,
      nextEntitySeq: state.nextEntitySeq + 1,
      bodies: nextBodies,
    },
    ok: true,
    paidCost: isDraft ? undefined : cost,
  };
}

export function bulldozeSimCityUtility(
  state: GameState,
  _factionId: string,
  bodyId: string,
  cellId: string,
  utilityId: string
): GameState {
  const body = state.bodies.find((b) => b.id === bodyId);
  const cell = body?.voronoiCells.find((c) => c.id === cellId);
  const line = cell?.surfaceUtilities?.find((u) => u.id === utilityId);
  if (!body || !cell || !line) return state;

  const refund = !line.isDraft ? line.paidCost : undefined;
  const out: GameState = {
    ...state,
    factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
    bodies: state.bodies.map((b) =>
      b.id !== bodyId
        ? b
        : {
            ...b,
            voronoiCells: b.voronoiCells.map((c) =>
              c.id !== cellId
                ? c
                : {
                    ...c,
                    localStockpile: c.localStockpile ? { ...c.localStockpile } : createZeroStockpile(),
                    surfaceUtilities: (c.surfaceUtilities ?? []).filter((u) => u.id !== utilityId),
                  }
            ),
          }
    ),
  };
  if (refund) {
    const rb = out.bodies.find((b) => b.id === bodyId);
    const rc = rb?.voronoiCells.find((c) => c.id === cellId);
    if (rb && rc) refundResourcesToTile(out, rb, rc, refund);
  }
  return out;
}

export function computeDraftBlueprintTotalCost(
  cell: VoronoiCell,
  resolvedRadiusM: number
): Partial<ResourceMap> {
  const total: Partial<ResourceMap> = {};
  for (const p of cell.surfacePins ?? []) {
    if (!p.isDraft) continue;
    const areaKm2 = p.areaKm2 ?? computePinAreaKm2(p.radiusRad, resolvedRadiusM);
    addCostInto(total, computeSurfacePinCost(p.kind, areaKm2));
  }
  for (const r of cell.surfaceRoads ?? []) {
    if (!r.isDraft) continue;
    addCostInto(total, computeSurfaceRoadCost(r.points, r.roadType, resolvedRadiusM, r.elevationMode).cost);
  }
  for (const u of cell.surfaceUtilities ?? []) {
    if (!u.isDraft) continue;
    addCostInto(total, computeUtilityLineCost(u.points, u.kind, resolvedRadiusM, u.underground).cost);
  }
  return total;
}

export function commitSimCityBlueprints(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  resolvedRadiusM: number
): PlaceEscrowResult {
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  const fIdx = state.factions.findIndex((f) => f.id === factionId);
  if (bIdx < 0 || fIdx < 0) return { state, ok: false, reason: 'Invalid body/faction' };
  const body = state.bodies[bIdx];
  void state.factions[fIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return { state, ok: false, reason: 'Invalid tile' };
  const cell = body.voronoiCells[cIdx];

  const totalCost = computeDraftBlueprintTotalCost(cell, resolvedRadiusM);
  if (Object.keys(totalCost).length === 0) return { state, ok: true };
  const working: GameState = {
    ...state,
    factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
    bodies: state.bodies.map((b, i) =>
      i !== bIdx
        ? b
        : {
            ...b,
            voronoiCells: b.voronoiCells.map((c) =>
              c.localStockpile ? { ...c, localStockpile: { ...c.localStockpile } } : c
            ),
          }
    ),
  };
  syncExternalFactionResourceDeltaToHomeworld(working, factionId);
  if (!canAffordAtTile(working, working.bodies[bIdx], working.bodies[bIdx].voronoiCells[cIdx], factionId, totalCost)) {
    return { state, ok: false, reason: 'Insufficient local resources to commit blueprints' };
  }
  spendResourcesAtTile(working, working.bodies[bIdx], working.bodies[bIdx].voronoiCells[cIdx], factionId, totalCost);
  const nextFactions = working.factions;

  const nextBodies = working.bodies.map((b, i) =>
    i !== bIdx
      ? b
      : {
          ...b,
          logisticsGraphVersion: (b.logisticsGraphVersion ?? 0) + 1,
          voronoiCells: b.voronoiCells.map((c, j) => {
            if (j !== cIdx) return c;
            const nextPins = (c.surfacePins ?? []).map((p) => {
              if (!p.isDraft) return p;
              const areaKm2 = p.areaKm2 ?? computePinAreaKm2(p.radiusRad, resolvedRadiusM);
              const cost = computeSurfacePinCost(p.kind, areaKm2);
              const days = p.constructionDaysTotal ?? computePinConstructionDays(p.kind, areaKm2);
              return {
                ...p,
                isDraft: false,
                areaKm2,
                paidCost: cost,
                constructionDaysTotal: days,
                constructionDaysRemaining: days,
              };
            });
            const nextRoads = (c.surfaceRoads ?? []).map((r) => {
              if (!r.isDraft) return r;
              const info = computeSurfaceRoadCost(r.points, r.roadType, resolvedRadiusM, r.elevationMode);
              return {
                ...r,
                isDraft: false,
                lengthKm: info.lengthKm,
                paidCost: info.cost,
                constructionDaysTotal: info.days,
                constructionDaysRemaining: info.days,
              };
            });
            const nextUtils = (c.surfaceUtilities ?? []).map((u) => {
              if (!u.isDraft) return u;
              const info = computeUtilityLineCost(u.points, u.kind, resolvedRadiusM, u.underground);
              return {
                ...u,
                isDraft: false,
                lengthKm: info.lengthKm,
                paidCost: info.cost,
                constructionDaysTotal: info.days,
                constructionDaysRemaining: info.days,
              };
            });
            return { ...c, surfacePins: nextPins, surfaceRoads: nextRoads, surfaceUtilities: nextUtils };
          }),
        }
  );

  return {
    state: { ...state, factions: nextFactions, bodies: nextBodies },
    ok: true,
    paidCost: totalCost,
  };
}

export function clearSimCityBlueprints(state: GameState, bodyId: string, cellId: string): GameState {
  return {
    ...state,
    bodies: state.bodies.map((b) =>
      b.id !== bodyId
        ? b
        : {
            ...b,
            voronoiCells: b.voronoiCells.map((c) =>
              c.id !== cellId
                ? c
                : {
                    ...c,
                    surfacePins: (c.surfacePins ?? []).filter((p) => !p.isDraft),
                    surfaceRoads: (c.surfaceRoads ?? []).filter((r) => !r.isDraft),
                    surfaceUtilities: (c.surfaceUtilities ?? []).filter((u) => !u.isDraft),
                  }
            ),
          }
    ),
  };
}

export interface SurfacePinCustomizationPatch {
  label?: string;
  subVariant?: SurfacePinSubVariant;
  densityCap?: SurfacePinDensityCap;
  archTheme?: number | null;
  specialization?: SurfacePinSpecialization;
  radiusRad?: number;
  resolvedRadiusM?: number;
  domeColorHex?: string;
  domeHeightM?: number;
  craterDepthM?: number;
  domeTier?: number;
}

export function updateSimCityPinCustomization(
  state: GameState,
  bodyId: string,
  cellId: string,
  pinId: string,
  patch: SurfacePinCustomizationPatch
): GameState {
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  if (bIdx < 0) return state;
  const body = state.bodies[bIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return state;
  const cell = body.voronoiCells[cIdx];

  const resolvedR =
    patch.resolvedRadiusM ?? Math.max(120_000, (body.radiusEarth || 1) * 637_100);

  const applyPatch = (p: SurfacePin): SurfacePin => {
    const next: SurfacePin = { ...p };
    if ('label' in patch) {
      const trimmed = (patch.label ?? '').trim();
      next.label = trimmed.length > 0 ? trimmed : SURFACE_PIN_CATALOG[p.kind].label;
    }
    if ('subVariant' in patch) next.subVariant = patch.subVariant;
    if ('densityCap' in patch) next.densityCap = patch.densityCap;
    if ('specialization' in patch) next.specialization = patch.specialization;
    if ('archTheme' in patch) next.archTheme = patch.archTheme ?? undefined;
    if ('domeColorHex' in patch) next.domeColorHex = patch.domeColorHex;
    if ('domeHeightM' in patch && typeof patch.domeHeightM === 'number' && Number.isFinite(patch.domeHeightM)) {
      next.domeHeightM = patch.domeHeightM;
    }
    if ('craterDepthM' in patch && typeof patch.craterDepthM === 'number' && Number.isFinite(patch.craterDepthM)) {
      next.craterDepthM = patch.craterDepthM;
    }
    if ('domeTier' in patch && typeof patch.domeTier === 'number' && Number.isFinite(patch.domeTier)) {
      next.domeTier = patch.domeTier;
    }
    if (
      typeof patch.radiusRad === 'number' &&
      Number.isFinite(patch.radiusRad) &&
      patch.radiusRad > 0
    ) {
      next.radiusRad = patch.radiusRad;
      next.areaKm2 = computePinAreaKm2(patch.radiusRad, resolvedR);
    }
    return next;
  };

  const existingPins = cell.surfacePins ?? [];
  const existingIdx = existingPins.findIndex((p) => p.id === pinId);

  if (existingIdx >= 0) {
    const nextPins = existingPins.map((p, i) => (i === existingIdx ? applyPatch(p) : p));
    return {
      ...state,
      bodies: state.bodies.map((b, i) =>
        i !== bIdx
          ? b
          : {
              ...b,
              voronoiCells: b.voronoiCells.map((c, j) =>
                j !== cIdx
                  ? c
                  : {
                      ...c,
                      surfacePins: nextPins,
                      surfaceGraphVersion: (c.surfaceGraphVersion ?? 0) + 1,
                    }
              ),
            }
      ),
    };
  }

  if (!pinId.startsWith('pregen-')) return state;
  const pregenPin = buildPregeneratedCityPins(
    body,
    cell,
    state.seed,
    patch.resolvedRadiusM
  ).find((p) => p.id === pinId);
  if (!pregenPin) return state;

  const materialized: SurfacePin = {
    ...applyPatch(pregenPin),
    id: pinId,
    isManual: true,
    locked: true,
  };
  const prevDeleted = cell.deletedPregenIds ?? [];
  const nextDeleted = prevDeleted.includes(pinId) ? prevDeleted : [...prevDeleted, pinId];

  return {
    ...state,
    bodies: state.bodies.map((b, i) =>
      i !== bIdx
        ? b
        : {
            ...b,
            voronoiCells: b.voronoiCells.map((c, j) =>
              j !== cIdx
                ? c
                : {
                    ...c,
                    surfacePins: [...existingPins, materialized],
                    deletedPregenIds: nextDeleted,
                  }
            ),
          }
    ),
  };
}

export function moveDraftBlueprintPin(
  state: GameState,
  bodyId: string,
  cellId: string,
  pinId: string,
  newLocalDir: readonly [number, number, number]
): GameState {
  const dir = normalizeDir3(newLocalDir);
  const { latDeg, lonDeg } = dirToLatLonDeg(dir);
  return {
    ...state,
    bodies: state.bodies.map((b) =>
      b.id !== bodyId
        ? b
        : {
            ...b,
            voronoiCells: b.voronoiCells.map((c) =>
              c.id !== cellId
                ? c
                : {
                    ...c,
                    surfacePins: (c.surfacePins ?? []).map((p) =>
                      p.id === pinId && p.isDraft
                        ? {
                            ...p,
                            localDir: dir,
                            lat: Math.round(latDeg * 100) / 100,
                            lon: Math.round(lonDeg * 100) / 100,
                          }
                        : p
                    ),
                  }
            ),
          }
    ),
  };
}

export function bulldozeSimCityPin(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  pinId: string
): GameState {
  const body = state.bodies.find((b) => b.id === bodyId);
  const cell = body?.voronoiCells.find((c) => c.id === cellId);
  if (!body || !cell) return state;

  const pin = cell.surfacePins?.find((p) => p.id === pinId);
  if (!pin) {
    if (!pinId.startsWith('pregen-')) return state;
    const pregenPin = buildPregeneratedCityPins(body, cell, state.seed).find((p) => p.id === pinId);
    if (!pregenPin) return state;

    const prevDeleted = cell.deletedPregenIds ?? [];
    const nextDeleted = prevDeleted.includes(pinId) ? prevDeleted : [...prevDeleted, pinId];
    let clearDistrict = false;
    let clearConstruction = false;
    let pregenRefund: Partial<ResourceMap> | undefined;
    if (pregenPin.districtType) {
      if (cell.district === pregenPin.districtType) {
        clearDistrict = true;
        pregenRefund = DISTRICTS[pregenPin.districtType].cost;
      } else if (cell.construction?.item === pregenPin.districtType) {
        clearConstruction = true;
        pregenRefund = DISTRICTS[pregenPin.districtType].cost;
      }
    }

    const out: GameState = {
      ...state,
      factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
      bodies: state.bodies.map((b) =>
        b.id !== bodyId
          ? b
          : {
              ...b,
              voronoiCells: b.voronoiCells.map((c) =>
                c.id !== cellId
                  ? c
                  : {
                      ...c,
                      localStockpile: c.localStockpile ? { ...c.localStockpile } : createZeroStockpile(),
                      deletedPregenIds: nextDeleted,
                      district: clearDistrict ? null : c.district,
                      construction: clearConstruction ? null : c.construction,
                    }
              ),
            }
      ),
    };
    if (pregenRefund) {
      syncExternalFactionResourceDeltaToHomeworld(out, factionId);
      const rb = out.bodies.find((b) => b.id === bodyId);
      const rc = rb?.voronoiCells.find((c) => c.id === cellId);
      if (rb && rc) refundResourcesToTile(out, rb, rc, pregenRefund);
    }
    return out;
  }

  let clearDistrict = false;
  let clearConstruction = false;
  let refund = !pin.isDraft ? pin.paidCost : undefined;
  if (pin.id.startsWith('pregen-') && pin.districtType && !pin.paidCost) {
    if (cell.district === pin.districtType) {
      clearDistrict = true;
      refund = DISTRICTS[pin.districtType].cost;
    } else if (cell.construction?.item === pin.districtType) {
      clearConstruction = true;
      refund = DISTRICTS[pin.districtType].cost;
    }
  }
  const out: GameState = {
    ...state,
    factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
    bodies: state.bodies.map((b) =>
      b.id !== bodyId
        ? b
        : {
            ...b,
            logisticsGraphVersion:
              pin.kind === 'landing_pad' || pin.kind === 'spaceport'
                ? (b.logisticsGraphVersion ?? 0) + 1
                : b.logisticsGraphVersion,
            voronoiCells: b.voronoiCells.map((c) =>
              c.id !== cellId
                ? c
                : {
                    ...c,
                    localStockpile: c.localStockpile ? { ...c.localStockpile } : createZeroStockpile(),
                    surfacePins: (c.surfacePins ?? []).filter((p) => p.id !== pinId),
                    district: clearDistrict ? null : c.district,
                    construction: clearConstruction ? null : c.construction,
                    surfaceGraphVersion: (c.surfaceGraphVersion ?? 0) + 1,
                  }
            ),
          }
    ),
  };
  if (refund) {
    const rb = out.bodies.find((b) => b.id === bodyId);
    const rc = rb?.voronoiCells.find((c) => c.id === cellId);
    if (rb && rc) refundResourcesToTile(out, rb, rc, refund);
  }
  if (pin.kind === 'landing_pad' || pin.kind === 'spaceport') invalidatePlanetLogisticsCache(bodyId);
  return out;
}

export function bulldozeSimCityRoad(
  state: GameState,
  _factionId: string,
  bodyId: string,
  cellId: string,
  roadId: string
): GameState {
  const body = state.bodies.find((b) => b.id === bodyId);
  const cell = body?.voronoiCells.find((c) => c.id === cellId);
  const road = cell?.surfaceRoads?.find((r) => r.id === roadId);
  if (!body || !cell || !road) return state;

  const refund = !road.isDraft ? road.paidCost : undefined;
  const out: GameState = {
    ...state,
    factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
    bodies: state.bodies.map((b) =>
      b.id !== bodyId
        ? b
        : {
            ...b,
            logisticsGraphVersion: (b.logisticsGraphVersion ?? 0) + 1,
            voronoiCells: b.voronoiCells.map((c) =>
              c.id !== cellId
                ? c
                : {
                    ...c,
                    localStockpile: c.localStockpile ? { ...c.localStockpile } : createZeroStockpile(),
                    surfaceRoads: (c.surfaceRoads ?? []).filter((r) => r.id !== roadId),
                    surfaceGraphVersion: (c.surfaceGraphVersion ?? 0) + 1,
                  }
            ),
          }
    ),
  };
  if (refund) {
    const rb = out.bodies.find((b) => b.id === bodyId);
    const rc = rb?.voronoiCells.find((c) => c.id === cellId);
    if (rb && rc) refundResourcesToTile(out, rb, rc, refund);
  }
  invalidatePlanetLogisticsCache(bodyId);
  return out;
}

export function bulldozeSimCityAtDir(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  dir: readonly [number, number, number],
  eraseRadiusRad: number
): GameState {
  const body = state.bodies.find((b) => b.id === bodyId);
  const cell = body?.voronoiCells.find((c) => c.id === cellId);
  if (!body || !cell) return state;
  const nDir = normalizeDir3(dir);

  // First hit nearest pin within erase radius (or its own footprint)
  let hitPin: SurfacePin | null = null;
  let bestPinDist = Infinity;
  for (const p of cell.surfacePins ?? []) {
    const d = angularDistRad(nDir, p.localDir);
    if (d <= Math.max(eraseRadiusRad, p.radiusRad * 0.9) && d < bestPinDist) {
      bestPinDist = d;
      hitPin = p;
    }
  }
  if (hitPin) {
    return bulldozeSimCityPin(state, factionId, bodyId, cellId, hitPin.id);
  }

  // 2. Otherwise hit nearest drawn road segment
  for (const r of cell.surfaceRoads ?? []) {
    for (let i = 0; i < r.points.length; i++) {
      if (angularDistRad(nDir, r.points[i]) <= eraseRadiusRad * 1.15) {
        return bulldozeSimCityRoad(state, factionId, bodyId, cellId, r.id);
      }
    }
  }

  // 2b. Or hit nearest utility grid corridor
  for (const u of cell.surfaceUtilities ?? []) {
    for (let i = 0; i < u.points.length; i++) {
      if (angularDistRad(nDir, u.points[i]) <= eraseRadiusRad * 1.15) {
        return bulldozeSimCityUtility(state, factionId, bodyId, cellId, u.id);
      }
    }
  }

  // 3. Otherwise erase matching manual Terraform flatten pad with 100% refund
  const hitPad = (cell.terrainFlattens ?? []).find(
    (pad) => angularDistRad(nDir, pad.localDir) <= Math.max(eraseRadiusRad, pad.radiusRad * 0.95)
  );
  if (hitPad) {
    const out: GameState = {
      ...state,
      factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
      bodies: state.bodies.map((b) =>
        b.id !== bodyId
          ? b
          : {
              ...b,
              voronoiCells: b.voronoiCells.map((c) =>
                c.id !== cellId
                  ? c
                  : {
                      ...c,
                      localStockpile: c.localStockpile ? { ...c.localStockpile } : createZeroStockpile(),
                      terrainFlattens: (c.terrainFlattens ?? []).filter((p) => p.id !== hitPad.id),
                    }
              ),
            }
      ),
    };
    if (hitPad.paidCost) {
      const rb = out.bodies.find((b) => b.id === bodyId);
      const rc = rb?.voronoiCells.find((c) => c.id === cellId);
      if (rb && rc) refundResourcesToTile(out, rb, rc, hitPad.paidCost);
    }
    return out;
  }

  // 4. Finally check pre-existing (pregenerated) city buildings within erase radius
  let hitPregen: SurfacePin | null = null;
  let bestPregenDist = Infinity;
  for (const p of buildPregeneratedCityPins(body, cell, state.seed)) {
    const d = angularDistRad(nDir, p.localDir);
    if (d <= Math.max(eraseRadiusRad, p.radiusRad * 0.9) && d < bestPregenDist) {
      bestPregenDist = d;
      hitPregen = p;
    }
  }
  if (hitPregen) {
    return bulldozeSimCityPin(state, factionId, bodyId, cellId, hitPregen.id);
  }
  return state;
}

export function advanceDailySimCityConstruction(
  state: GameState,
  elapsedDays: number
): { state: GameState; completedCount: number } {
  if (elapsedDays <= 0) return { state, completedCount: 0 };
  let completedCount = 0;
  let changed = false;

  const nextBodies = state.bodies.map((b) => {
    let bodyChanged = false;
    const nextCells = b.voronoiCells.map((c) => {
      const hasActivePin = c.surfacePins?.some((p) => !p.isDraft && (p.constructionDaysRemaining ?? 0) > 0);
      const hasActiveRoad = c.surfaceRoads?.some((r) => !r.isDraft && (r.constructionDaysRemaining ?? 0) > 0);
      const hasActiveUtil = c.surfaceUtilities?.some((u) => !u.isDraft && (u.constructionDaysRemaining ?? 0) > 0);
      if (!hasActivePin && !hasActiveRoad && !hasActiveUtil) return c;

      bodyChanged = true;
      changed = true;
      let cellCompleted = 0;
      const nextPins = c.surfacePins?.map((p) => {
        if (p.isDraft || (p.constructionDaysRemaining ?? 0) <= 0) return p;
        const nextRem = Math.max(0, (p.constructionDaysRemaining ?? 0) - elapsedDays);
        if (nextRem === 0) {
          completedCount++;
          cellCompleted++;
        }
        return { ...p, constructionDaysRemaining: nextRem };
      });
      const nextRoads = c.surfaceRoads?.map((r) => {
        if (r.isDraft || (r.constructionDaysRemaining ?? 0) <= 0) return r;
        const nextRem = Math.max(0, (r.constructionDaysRemaining ?? 0) - elapsedDays);
        if (nextRem === 0) {
          completedCount++;
          cellCompleted++;
        }
        return { ...r, constructionDaysRemaining: nextRem };
      });
      const nextUtils = c.surfaceUtilities?.map((u) => {
        if (u.isDraft || (u.constructionDaysRemaining ?? 0) <= 0) return u;
        const nextRem = Math.max(0, (u.constructionDaysRemaining ?? 0) - elapsedDays);
        if (nextRem === 0) {
          completedCount++;
          cellCompleted++;
        }
        return { ...u, constructionDaysRemaining: nextRem };
      });
      return {
        ...c,
        surfacePins: nextPins,
        surfaceRoads: nextRoads,
        surfaceUtilities: nextUtils,
        surfaceGraphVersion: cellCompleted > 0 ? (c.surfaceGraphVersion ?? 0) + 1 : c.surfaceGraphVersion,
      };
    });
    return bodyChanged
      ? {
          ...b,
          logisticsGraphVersion: completedCount > 0 ? (b.logisticsGraphVersion ?? 0) + 1 : b.logisticsGraphVersion,
          voronoiCells: nextCells,
        }
      : b;
  });

  if (!changed) return { state, completedCount: 0 };
  if (completedCount > 0) invalidatePlanetLogisticsCache();
  return { state: { ...state, bodies: nextBodies }, completedCount };
}

export function isResidentialPinKind(kind: SurfacePinKind): boolean {
  return (
    kind === 'residential_brush' ||
    kind === 'downtown_seed' ||
    kind === 'floating_residence'
  );
}

export interface PinEconomicImpact {
  isOperational: boolean;
  tracksPopulation: boolean;
  population: number;
  popCap: number;
  employmentJobs: number;
  potentialGdpBillions: number;
  activeGdpBillions: number;
}

const HUB_BASE_GDP_B: Partial<Record<SurfacePinKind, number>> = {
  planetary_capital: 24.0,
  trade_exchange: 18.5,
  electronics_fab: 16.5,
  downtown_seed: 16.0,
  data_center: 15.0,
  seaport: 14.5,
  university: 14.0,
  spaceport: 12.5,
  alloy_foundry: 11.0,
  deep_mine: 9.5,
  industrial_brush: 9.0,
  polymer_plant: 8.5,
  dome_core: 0.8,
  mining_rig: 5.2,
  solar_brush: 4.2,
  agriculture_brush: 3.8,
  residential_brush: 2.4,
  fission_plant: 9.5,
  fusion_plant: 22.0,
  oxygen_plant: 7.2,
  floating_farm: 16.0,
  floating_residence: 54.0,
  floating_factory: 62.0,
  oil_rig: 58.0,
  tidal_platform: 24.0,
};

export function computePinEconomicImpact(
  pin: SurfacePin,
  cell: VoronoiCell,
  _body: WorldBody
): PinEconomicImpact {
  const isPregen = pin.id.startsWith('pregen-');
  const isOperational = isPregen || (!pin.isDraft && (pin.constructionDaysRemaining ?? 0) <= 0);
  const areaScale = isAreaMeasuredPinKind(pin.kind)
    ? Math.max(0.25, (pin.areaKm2 ?? REFERENCE_DISTRICT_AREA_KM2) / REFERENCE_DISTRICT_AREA_KM2)
    : 1;
  const hab01 = cell.isOcean || isFloatingWaterPinKind(pin.kind) ? 0.72 : computeEffectiveHabitabilityForPin(pin, cell, _body);
  const mult = Math.round((0.55 + 0.65 * hab01) * 100) / 100;
  const tracksPopulation = isResidentialPinKind(pin.kind);

  const isPregenDowntown = isPregen && pin.kind === 'downtown_seed';
  const anchorM = isPregenDowntown ? getEarthCityAnchorPopM(cell.baseName ?? cell.name) : null;

  let employmentJobs = Math.round((HUB_BASE_EMPLOYMENT[pin.kind] ?? 6_000) * areaScale);
  let potentialGdpBillions = Math.round((HUB_BASE_GDP_B[pin.kind] ?? 6.0) * mult * areaScale * 10) / 10;

  let population = 0;
  let popCap = 0;

  if (tracksPopulation) {
    if (isPregenDowntown && anchorM !== null) {
      population = Math.round(anchorM * 1_000_000 * 0.28);
      popCap = Math.round(population * 1.18);
      employmentJobs = Math.round(anchorM * 1_000_000 * 0.48 * 0.22);
      potentialGdpBillions = Math.round(anchorM * 24 * 0.22 * 10) / 10;
    } else if (pin.kind === 'residential_brush') {
      popCap = Math.round(45_000 * areaScale * (0.65 + hab01 * 0.7));
      population = isOperational ? Math.round(popCap * 0.82) : 0;
    } else if (pin.kind === 'floating_residence') {
      popCap = 180_000;
      population = isOperational ? Math.round(popCap * 0.84) : 0;
    } else if (pin.kind === 'dome_core') {
      popCap = Math.max(80_000, pin.deltaPopCap);
      population = isOperational ? Math.round(popCap * 0.78) : 0;
    } else {
      popCap = Math.max(120_000, pin.deltaPopCap);
      population = isOperational ? Math.round(popCap * 0.80) : 0;
    }
  }

  return {
    isOperational,
    tracksPopulation,
    population,
    popCap,
    employmentJobs,
    potentialGdpBillions,
    activeGdpBillions: isOperational ? potentialGdpBillions : 0,
  };
}

export interface BuildingTooltipStats {
  title: string;
  subtitle: string;
  status: 'Built' | 'Constructing' | 'Draft Blueprint' | 'Existing City';
  statusDays?: number;
  styleLabel: 'Floating' | 'Domed' | 'Open-Air';
  tracksPopulation: boolean;
  population: number;
  populationLabel: string;
  popCap: number;
  popCapLabel: string;
  popShareLabel?: string;
  employmentJobs: number;
  employmentLabel: string;
  employmentShareLabel: string;
  jobsRequired?: number;
  jobsFilled?: number;
  staffingPct: number;
  gdpBillions: number;
  gdpLabel: string;
  gdpShareLabel: string;
  inputs: Partial<ResourceMap>;
  outputs: Partial<ResourceMap>;
  research: Partial<ResearchMap>;
  upkeepPowerMW: number;
  upkeepCredits: number;
  upkeepLifeSupport: number;
  canBulldoze: boolean;
  connectivity?: PinConnectivityStatus;
  sitingBonusPct?: number;
  sitingBonusReason?: string;
  insideActiveDome?: boolean;
  domeMetrics?: DomeMetrics;
  domeContents?: Array<{ id: string; label: string; kind: SurfacePinKind }>;
  civicTier?: CivicCoreTier;
  civicUpgrade?: CivicCoreUpgradeEval;
}

const HUB_BASE_EMPLOYMENT: Partial<Record<SurfacePinKind, number>> = {
  dome_core: 2_500,
  downtown_seed: 65_000,
  spaceport: 18_000,
  seaport: 22_000,
  planetary_capital: 48_000,
  university: 24_000,
  data_center: 6_500,
  trade_exchange: 19_000,
  alloy_foundry: 16_000,
  electronics_fab: 14_500,
  polymer_plant: 11_000,
  deep_mine: 9_500,
  mining_rig: 5_000,
  agriculture_brush: 4_200,
  solar_brush: 850,
  residential_brush: 3_500,
  industrial_brush: 8_200,
  fission_plant: 4_500,
  fusion_plant: 6_200,
  oxygen_plant: 5_500,
  floating_farm: 12_000,
  floating_residence: 32_000,
  floating_factory: 28_000,
  oil_rig: 14_000,
  tidal_platform: 6_000,
};

function fmtSharePct(part: number, total: number): string {
  if (total <= 0 || part <= 0) return '—';
  const pct = (part / total) * 100;
  if (pct >= 99.5) return '100% of city';
  if (pct < 0.1) return '<0.1% of city';
  return `${pct >= 10 ? Math.round(pct) : pct.toFixed(1)}% of city`;
}

export function computeBuildingTooltipStats(
  pin: SurfacePin,
  cell: VoronoiCell,
  body: WorldBody,
  owner: FactionState | null,
  _state: GameState,
  cityTotals?: { population: number; gdpBillions: number }
): BuildingTooltipStats {
  const isPregen = pin.id.startsWith('pregen-');
  const remDays = Math.ceil(pin.constructionDaysRemaining ?? 0);
  const status: BuildingTooltipStats['status'] = isPregen
    ? 'Existing City'
    : pin.isDraft
      ? 'Draft Blueprint'
      : remDays > 0
        ? 'Constructing'
        : 'Built';
  const styleLabel: BuildingTooltipStats['styleLabel'] = cell.isOcean
    ? 'Floating'
    : cell.isIce || (cell.habitability ?? 0.7) < 0.55 || body.pressureBar < 0.35
      ? 'Domed'
      : 'Open-Air';

  const districtId = pin.districtType ?? mapPinKindToDistrict(pin.kind);
  const def = districtId ? DISTRICTS[districtId] : null;
  const insideActiveDome =
    pin.kind !== 'dome_core' &&
    Boolean(findCoveringActiveDome(pin.localDir, cell, { excludePinId: pin.id }));
  const hab01 = cell.isOcean || isFloatingWaterPinKind(pin.kind) ? 0.72 : computeEffectiveHabitabilityForPin(pin, cell, body);
  const mult = Math.round((0.55 + 0.65 * hab01) * 100) / 100;
  const areaScale = isAreaMeasuredPinKind(pin.kind)
    ? Math.max(0.25, (pin.areaKm2 ?? REFERENCE_DISTRICT_AREA_KM2) / REFERENCE_DISTRICT_AREA_KM2)
    : 1;
  const estR = Math.max(120_000, (body.radiusEarth || 1) * 637_100);
  const domeMetrics =
    pin.kind === 'dome_core'
      ? computeDomeMetrics(pin, cell, body, _state, estR)
      : undefined;
  const domeContents =
    pin.kind === 'dome_core'
      ? findPinsInsideDome(pin, [
          ...(cell.surfacePins ?? []),
          ...buildPregeneratedCityPins(body, cell, _state.seed, estR),
        ]).map((ip) => ({
          id: ip.id,
          label: ip.label ?? SURFACE_PIN_CATALOG[ip.kind].label,
          kind: ip.kind,
        }))
      : undefined;

  const impact = computePinEconomicImpact(pin, cell, body);
  const cityTotalPop = Math.max(1, cityTotals?.population ?? Math.max(impact.population, 100_000));
  const cityTotalJobs = Math.max(1, Math.round(cityTotalPop * 0.48));
  const cityTotalGdpB = Math.max(0.1, cityTotals?.gdpBillions ?? Math.max(impact.potentialGdpBillions, 1));

  const inputs: Partial<ResourceMap> = {};
  const outputs: Partial<ResourceMap> = {};
  const research: Partial<ResearchMap> = {};
  const plantSpec = POWER_PLANT_BUILDING_SPECS[pin.kind];
  if (plantSpec) {
    for (const [k, v] of Object.entries(plantSpec.inputs)) {
      if (typeof v === 'number' && v > 0) inputs[k as GameResourceKey] = Math.round(v * 10) / 10;
    }
    for (const [k, v] of Object.entries(plantSpec.outputs)) {
      if (typeof v === 'number' && v > 0) outputs[k as GameResourceKey] = Math.round(v * mult * 10) / 10;
    }
    for (const [k, v] of Object.entries(plantSpec.research)) {
      if (typeof v === 'number' && v > 0) research[k as keyof ResearchMap] = Math.round(v * mult * 10) / 10;
    }
  } else if (def) {
    for (const [k, v] of Object.entries(def.inputs)) {
      if (typeof v === 'number' && v > 0) inputs[k as GameResourceKey] = Math.round(v * areaScale * 10) / 10;
    }
    for (const [k, v] of Object.entries(def.outputs)) {
      if (typeof v === 'number' && v > 0) outputs[k as GameResourceKey] = Math.round(v * mult * areaScale * 10) / 10;
    }
    for (const [k, v] of Object.entries(def.research)) {
      if (typeof v === 'number' && v > 0) research[k as keyof ResearchMap] = Math.round(v * mult * areaScale * 10) / 10;
    }
  } else if (pin.kind === 'downtown_seed') {
    outputs.money = Math.round((isPregen ? Math.max(2.4, impact.potentialGdpBillions / 14) : 6.0) * 10) / 10;
    outputs.population = Math.round((isPregen ? Math.max(0.5, impact.population / 3_500_000) : 1.0) * 10) / 10;
    inputs.energy = isPregen ? Math.max(1, Math.round((impact.population / 2_500_000) * 10) / 10) : 2;
    inputs.food = isPregen ? Math.max(1, Math.round((impact.population / 2_800_000) * 10) / 10) : 1.5;
  } else if (pin.kind === 'dome_core' && domeMetrics) {
    inputs.energy = domeMetrics.energyUpkeepPerMo;
    if (domeMetrics.oxygenUpkeepPerMo > 0) {
      inputs.oxygen = domeMetrics.oxygenUpkeepPerMo;
    }
  } else if (pin.kind === 'residential_brush') {
    outputs.population = Math.round(0.35 * areaScale * 10) / 10;
    outputs.money = Math.round(1.4 * areaScale * 10) / 10;
  } else if (pin.kind === 'industrial_brush') {
    inputs.metals = Math.round(2.0 * areaScale * 10) / 10;
    inputs.organics = Math.round(1.0 * areaScale * 10) / 10;
    inputs.energy = Math.round(1.5 * areaScale * 10) / 10;
    outputs.alloys = Math.round(2.2 * areaScale * 10) / 10;
    outputs.polymers = Math.round(1.8 * areaScale * 10) / 10;
    outputs.money = Math.round(3.0 * areaScale * 10) / 10;
  }

  applySpecializationModifiers(pin.kind, pin.subVariant, pin.specialization, inputs, outputs, research);

  const pregenForStaff = buildPregeneratedCityPins(body, cell, _state.seed, estR);
  const conn = evaluateTileSpatialConnectivity(
    cell,
    body,
    pregenForStaff,
    estR
  ).byPinId[pin.id];
  const staffingSummary = computeTileStaffingAndMigration(
    cell,
    body,
    cityTotalPop,
    cityTotalPop,
    pregenForStaff
  );
  const pinStaff = staffingSummary.byPinId[pin.id];
  const useStrictStaffing = !body.isHomeworld && cell.population !== undefined;
  const staffRatio = !impact.isOperational
    ? 1.0
    : useStrictStaffing
      ? (pinStaff?.staffingRatio ?? 1.0)
      : 1.0;
  const effMult = (conn?.totalEfficiencyMult ?? 1.0) * staffRatio;
  // Section 8: Built unstaffed buildings pay FULL upkeep (`inputs`), producing strictly 0% output!
  // Under-construction / draft previews keep projected outputs scaled by connectivity.
  if (Math.abs(effMult - 1.0) > 0.001) {
    for (const k of Object.keys(outputs) as GameResourceKey[]) {
      if (typeof outputs[k] === 'number') outputs[k] = Math.round(outputs[k]! * effMult * 10) / 10;
    }
    for (const rk of Object.keys(research) as (keyof ResearchMap)[]) {
      if (typeof research[rk] === 'number') research[rk] = Math.round(research[rk]! * effMult * 10) / 10;
    }
  }

  const staffingPct = !impact.isOperational
    ? 0
    : isPregen || !useStrictStaffing
      ? 100
      : Math.round(staffRatio * 100);
  const civicTier = pin.kind === 'downtown_seed' ? resolveCivicTier(pin, body) : undefined;
  const civicUpgrade =
    pin.kind === 'downtown_seed' && owner && !isPregen
      ? evaluateCivicCoreUpgrade(pin, cell, body, cityTotalPop, owner.resources)
      : undefined;

  const fmtJobs = (n: number) =>
    n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1_000 ? `${Math.round(n / 1_000)}K` : `${n}`;

  const shownGdpB = Math.round((impact.isOperational ? impact.activeGdpBillions : impact.potentialGdpBillions) * effMult * 10) / 10;

  return {
    title: pin.label ?? SURFACE_PIN_CATALOG[pin.kind].label,
    subtitle: def
      ? def.label
      : pin.kind === 'downtown_seed'
        ? 'Urban Metro Core'
        : SURFACE_PIN_CATALOG[pin.kind].label,
    status,
    statusDays: status === 'Constructing' ? remDays : undefined,
    styleLabel,
    tracksPopulation: impact.tracksPopulation,
    population: impact.population,
    populationLabel: impact.tracksPopulation
      ? impact.isOperational
        ? `+${formatPopulation(impact.population)}`
        : `+${formatPopulation(impact.popCap)} cap`
      : '—',
    popCap: impact.popCap,
    popCapLabel: impact.popCap > 0 ? `+${formatPopulation(impact.popCap)}` : '—',
    popShareLabel: impact.tracksPopulation
      ? impact.isOperational
        ? fmtSharePct(impact.population, cityTotalPop)
        : 'Est. when built'
      : undefined,
    employmentJobs: pinStaff?.jobsRequired ?? impact.employmentJobs,
    employmentLabel: `+${fmtJobs(pinStaff?.jobsRequired ?? impact.employmentJobs)}`,
    employmentShareLabel: fmtSharePct(pinStaff?.jobsRequired ?? impact.employmentJobs, cityTotalJobs),
    jobsRequired: pinStaff?.jobsRequired ?? impact.employmentJobs,
    jobsFilled: pinStaff?.jobsFilled ?? 0,
    staffingPct,
    gdpBillions: impact.activeGdpBillions * staffRatio,
    gdpLabel: `+${formatGdpBillions(shownGdpB)}`,
    gdpShareLabel: impact.isOperational ? fmtSharePct(impact.activeGdpBillions * staffRatio, cityTotalGdpB) : 'Est. when built',
    inputs,
    outputs,
    research,
    upkeepPowerMW: domeMetrics
      ? domeMetrics.energyUpkeepPerMo
      : Math.max(0, Math.round(Math.max(0, -pin.deltaMW) * areaScale * 10) / 10),
    upkeepCredits: Math.round(pin.deltaUpkeep * areaScale * 10) / 10,
    upkeepLifeSupport: domeMetrics
      ? domeMetrics.oxygenUpkeepPerMo
      : styleLabel === 'Open-Air' ? 0 : Math.round((1 - hab01) * 3.5 * areaScale * 10) / 10,
    canBulldoze: true,
    connectivity: conn,
    sitingBonusPct: pin.sitingBonusPct,
    sitingBonusReason: pin.sitingBonusReason,
    insideActiveDome,
    domeMetrics,
    domeContents,
    civicTier,
    civicUpgrade,
  };
}

/**
 * Upgrades a tile's single Civic Core (`downtown_seed`) one pop-gated tier:
 *   T1 Initial Outpost -> T2 Colonial Administration -> T3 Civic Center -> T4 Metropolitan Capital
 */
export function upgradeCivicCoreWithEscrow(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  pinId: string
): PlaceEscrowResult {
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  const fIdx = state.factions.findIndex((f) => f.id === factionId);
  if (bIdx < 0 || fIdx < 0) return { state, ok: false, reason: 'Invalid body/faction' };
  const body = state.bodies[bIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return { state, ok: false, reason: 'Invalid tile' };
  const cell = body.voronoiCells[cIdx];
  const pIdx = (cell.surfacePins ?? []).findIndex((p) => p.id === pinId);
  if (pIdx < 0) return { state, ok: false, reason: 'Civic Core not found' };
  const pin = cell.surfacePins![pIdx];
  if (pin.kind !== 'downtown_seed') return { state, ok: false, reason: 'Not a Civic Core' };

  const working: GameState = {
    ...state,
    factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
    bodies: state.bodies.map((b, i) =>
      i !== bIdx
        ? b
        : {
            ...b,
            voronoiCells: b.voronoiCells.map((c) =>
              c.localStockpile ? { ...c, localStockpile: { ...c.localStockpile } } : c
            ),
          }
    ),
  };
  syncExternalFactionResourceDeltaToHomeworld(working, factionId);
  const wBody = working.bodies[bIdx];
  const wCell = wBody.voronoiCells[cIdx];
  const tilePop = Math.max(0, wCell.population ?? (wBody.isHomeworld ? 2_000_000 : pin.deltaPopCap ?? 0));
  const localAvail = canAffordAtTile(working, wBody, wCell, factionId, {});
  void localAvail;
  const evalRes = evaluateCivicCoreUpgrade(pin, wCell, wBody, tilePop, working.factions[fIdx].resources);
  if (!evalRes.canUpgrade || !evalRes.nextTier || !evalRes.cost) {
    return { state, ok: false, reason: evalRes.reason ?? 'Cannot upgrade Civic Core' };
  }
  if (!canAffordAtTile(working, wBody, wCell, factionId, evalRes.cost)) {
    return { state, ok: false, reason: 'Insufficient local resources' };
  }
  spendResourcesAtTile(working, wBody, wCell, factionId, evalRes.cost);

  const nextSpec = CIVIC_CORE_TIERS[evalRes.nextTier];
  const prevSpec = CIVIC_CORE_TIERS[evalRes.currentTier];
  const nextDensity: SurfacePinDensityCap = evalRes.nextTier >= 4 ? 'high' : evalRes.nextTier >= 2 ? 'mid' : 'low';
  const nextLabel =
    !pin.label || pin.label === prevSpec.label || pin.label === SURFACE_PIN_CATALOG.downtown_seed.label
      ? nextSpec.label
      : pin.label;

  const nextBodies = working.bodies.map((b, i) =>
    i !== bIdx
      ? b
      : {
          ...b,
          voronoiCells: b.voronoiCells.map((c, j) =>
            j !== cIdx
              ? c
              : {
                  ...c,
                  surfaceGraphVersion: (c.surfaceGraphVersion ?? 0) + 1,
                  surfacePins: (c.surfacePins ?? []).map((p, k) =>
                    k !== pIdx
                      ? p
                      : {
                          ...p,
                          civicTier: evalRes.nextTier!,
                          label: nextLabel,
                          densityCap: nextDensity,
                          constructionDaysTotal: evalRes.days,
                          constructionDaysRemaining: evalRes.days,
                          paidCost: evalRes.cost!,
                        }
                  ),
                }
          ),
        }
  );

  return {
    state: { ...working, bodies: nextBodies },
    ok: true,
    paidCost: evalRes.cost,
  };
}

/** One-click helper for macro Tile Overview to erect a starting Pressurized Dome on a tile. */
export function placeSingleDomeFromMacro(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string
): PlaceEscrowResult {
  const body = state.bodies.find((b) => b.id === bodyId);
  const cell = body?.voronoiCells.find((c) => c.id === cellId);
  if (!body || !cell) return { state, ok: false, reason: 'Invalid tile' };
  const resolvedR = Math.max(120_000, (body.radiusEarth || 1) * 637_100);
  const radiusRad = 520 / resolvedR;
  return placeSimCityPinWithEscrow(
    state,
    factionId,
    bodyId,
    cellId,
    'dome_core',
    cell.localDir ?? cell.dir,
    radiusRad,
    resolvedR,
    { subVariant: 'surface_dome', domeHeightM: 165 }
  );
}
