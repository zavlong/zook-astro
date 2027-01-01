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
import { canAfford, spendResources } from './economyTick';
import { refundResources } from './orderEscrow';
import { createFieldContext, dirToLatLonDeg, normalizeDir3 } from './planetFieldSampler';
import { scorePinSuitability, SURFACE_PIN_CATALOG } from './surfacePins';
import { formatGdpBillions, formatPopulation, getEarthCityAnchorPopM } from './tileOverview';
import type {
  DistrictType,
  FactionState,
  GameResourceKey,
  GameState,
  ResearchMap,
  ResourceMap,
  SurfacePin,
  SurfacePinKind,
  SurfaceRoadKind,
  SurfaceRoadStroke,
  TechId,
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
    inputs: { actinides: 1, water: 1 },
    outputs: { energy: 22, money: 2.0 },
    research: { physics: 1.0 },
  },
  fusion_plant: {
    requiresTech: 'fusion_torch_drives',
    cost: { alloys: 32, electronics: 22, polymers: 16, money: 35 },
    buildDays: 60,
    inputs: { gas: 1 },
    outputs: { energy: 65, money: 5.5 },
    research: { physics: 3.0, engineering: 1.5 },
  },
};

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
    case 'spaceport':
      return 'spaceport';
    case 'dome_core':
    case 'downtown_seed':
    case 'residential_brush':
    case 'industrial_brush':
    case 'fission_plant':
    case 'fusion_plant':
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
  if (kind === 'downtown_seed') return scaleCost(DOWNTOWN_BASE_COST, 1);
  return scaleCost(DOME_BASE_COST, 1);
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
  resolvedRadiusM: number
): { lengthKm: number; cost: Partial<ResourceMap>; days: number } {
  const R = Math.max(1000, resolvedRadiusM);
  let lenRad = 0;
  for (let i = 0; i < points.length - 1; i++) {
    lenRad += angularDistRad(normalizeDir3(points[i]), normalizeDir3(points[i + 1]));
  }
  const lengthKm = Math.max(0.2, Math.round(((lenRad * R) / 1000) * 100) / 100);
  const perKm: Partial<ResourceMap> =
    roadType === 'corridor'
      ? { alloys: 2.5, polymers: 2.0, money: 4.0 }
      : roadType === 'arterial'
        ? { silicates: 2.0, money: 2.5 }
        : { alloys: 1.0, silicates: 3.0, money: 4.0 };
  const cost = scaleCost(perKm, lengthKm);
  const days = Math.max(5, Math.min(45, Math.round(lengthKm * 4)));
  return { lengthKm, cost, days };
}

export interface TileAreaDistrictEntry {
  district: DistrictType;
  areaKm2: number;
  areaFactor: number;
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
  industrialConstructingAreaKm2: number;
  industrialDraftAreaKm2: number;
  completedHubsByDistrict: Partial<Record<DistrictType, number>>;
  completedFissionCount: number;
  completedFusionCount: number;
  completedHubCount: number;
  constructingCount: number;
  draftCount: number;
}

export function computeTileAreaDistrictRollup(
  cell: VoronoiCell,
  body: Pick<WorldBody, 'radiusEarth'>
): TileAreaDistrictRollup {
  const byDistrict: Partial<Record<DistrictType, TileAreaDistrictEntry>> = {};
  const completedHubsByDistrict: Partial<Record<DistrictType, number>> = {};
  let completedFissionCount = 0;
  let completedFusionCount = 0;
  let totalDistrictAreaKm2 = 0;
  let residentialAreaKm2 = 0;
  let residentialConstructingAreaKm2 = 0;
  let residentialDraftAreaKm2 = 0;
  let industrialAreaKm2 = 0;
  let industrialConstructingAreaKm2 = 0;
  let industrialDraftAreaKm2 = 0;
  let completedHubCount = 0;
  let constructingCount = 0;
  let draftCount = 0;

  const estR = Math.max(120_000, (body.radiusEarth || 1) * 637_100);

  for (const p of cell.surfacePins ?? []) {
    const isDraft = Boolean(p.isDraft);
    const isConstructing = !isDraft && (p.constructionDaysRemaining ?? 0) > 0;
    if (isDraft) draftCount++;
    else if (isConstructing) constructingCount++;

    const areaKm2 = p.areaKm2 ?? computePinAreaKm2(p.radiusRad, estR);
    const mapped = p.districtType ?? mapPinKindToDistrict(p.kind);

    if (p.kind === 'residential_brush') {
      if (isDraft) residentialDraftAreaKm2 += areaKm2;
      else if (isConstructing) residentialConstructingAreaKm2 += areaKm2;
      else {
        residentialAreaKm2 += areaKm2;
        totalDistrictAreaKm2 += areaKm2;
      }
      continue;
    }

    if (p.kind === 'industrial_brush') {
      if (isDraft) industrialDraftAreaKm2 += areaKm2;
      else if (isConstructing) industrialConstructingAreaKm2 += areaKm2;
      else {
        industrialAreaKm2 += areaKm2;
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
          constructingAreaKm2: 0,
          draftAreaKm2: 0,
        });
      if (isDraft) {
        entry.draftAreaKm2 = Math.round((entry.draftAreaKm2 + areaKm2) * 100) / 100;
      } else if (isConstructing) {
        entry.constructingAreaKm2 = Math.round((entry.constructingAreaKm2 + areaKm2) * 100) / 100;
      } else {
        entry.areaKm2 = Math.round((entry.areaKm2 + areaKm2) * 100) / 100;
        entry.areaFactor = Math.round((entry.areaKm2 / REFERENCE_DISTRICT_AREA_KM2) * 100) / 100;
        totalDistrictAreaKm2 += areaKm2;
      }
    } else if (!isDraft && !isConstructing) {
      completedHubCount++;
      if (p.kind === 'fission_plant') completedFissionCount++;
      else if (p.kind === 'fusion_plant') completedFusionCount++;
      else if (mapped) {
        completedHubsByDistrict[mapped] = (completedHubsByDistrict[mapped] ?? 0) + 1;
      }
    }
  }

  for (const r of cell.surfaceRoads ?? []) {
    if (r.isDraft) draftCount++;
    else if ((r.constructionDaysRemaining ?? 0) > 0) constructingCount++;
  }

  return {
    byDistrict,
    totalDistrictAreaKm2: Math.round(totalDistrictAreaKm2 * 100) / 100,
    residentialAreaKm2: Math.round(residentialAreaKm2 * 100) / 100,
    residentialConstructingAreaKm2: Math.round(residentialConstructingAreaKm2 * 100) / 100,
    residentialDraftAreaKm2: Math.round(residentialDraftAreaKm2 * 100) / 100,
    industrialAreaKm2: Math.round(industrialAreaKm2 * 100) / 100,
    industrialConstructingAreaKm2: Math.round(industrialConstructingAreaKm2 * 100) / 100,
    industrialDraftAreaKm2: Math.round(industrialDraftAreaKm2 * 100) / 100,
    completedHubsByDistrict,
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

export function placeSimCityPinWithEscrow(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  kind: SurfacePinKind,
  localDir: readonly [number, number, number],
  radiusRad: number,
  resolvedRadiusM: number,
  opts?: { isDraft?: boolean }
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
  const ev = scorePinSuitability(dir, kind, cell, body, fieldCtx);
  if (!ev.suitable) return { state, ok: false, reason: ev.reason };

  const areaKm2 = computePinAreaKm2(radiusRad, resolvedRadiusM);
  const cost = computeSurfacePinCost(kind, areaKm2);
  const isDraft = Boolean(opts?.isDraft);
  if (!isDraft && !canAfford(faction.resources, cost)) {
    return { state, ok: false, reason: 'Insufficient resources' };
  }

  const days = computePinConstructionDays(kind, areaKm2);
  const { latDeg, lonDeg } = dirToLatLonDeg(dir);
  const pin: SurfacePin = {
    id: `pin-${state.nextEntitySeq}`,
    cellId: cell.id,
    factionId,
    kind,
    localDir: dir,
    lat: Math.round(latDeg * 100) / 100,
    lon: Math.round(lonDeg * 100) / 100,
    radiusRad,
    isManual: true,
    locked: true,
    deltaMW: ev.deltaMW,
    deltaPopCap: ev.deltaPopCap,
    deltaUpkeep: ev.deltaUpkeep,
    label: SURFACE_PIN_CATALOG[kind].label,
    areaKm2,
    districtType: mapPinKindToDistrict(kind) ?? undefined,
    isDraft,
    constructionDaysTotal: days,
    constructionDaysRemaining: isDraft ? days : days,
    paidCost: isDraft ? undefined : cost,
  };

  const nextFactions = isDraft
    ? state.factions
    : state.factions.map((f, i) => {
        if (i !== fIdx) return f;
        const resources = { ...f.resources };
        spendResources(resources, cost);
        return { ...f, resources };
      });
  const nextBodies = state.bodies.map((b, i) =>
    i !== bIdx
      ? b
      : {
          ...b,
          voronoiCells: b.voronoiCells.map((c, j) =>
            j !== cIdx ? c : { ...c, surfacePins: [...(c.surfacePins ?? []), pin] }
          ),
        }
  );

  return {
    state: {
      ...state,
      nextEntitySeq: state.nextEntitySeq + 1,
      factions: nextFactions,
      bodies: nextBodies,
    },
    ok: true,
    paidCost: isDraft ? undefined : cost,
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

  const { lengthKm, cost, days } = computeSurfaceRoadCost(
    points,
    opts.roadType,
    opts.resolvedRadiusM
  );
  const isDraft = Boolean(opts.isDraft);
  if (!isDraft && !canAfford(faction.resources, cost)) {
    return { state, ok: false, reason: 'Insufficient resources' };
  }

  const stroke: SurfaceRoadStroke = {
    id: `road-${state.nextEntitySeq}`,
    cellId,
    factionId,
    points: points.map((pt) => normalizeDir3(pt)),
    roadType: opts.roadType,
    widthM: opts.widthM,
    lengthKm,
    isDraft,
    constructionDaysTotal: days,
    constructionDaysRemaining: days,
    paidCost: isDraft ? undefined : cost,
  };

  const nextFactions = isDraft
    ? state.factions
    : state.factions.map((f, i) => {
        if (i !== fIdx) return f;
        const resources = { ...f.resources };
        spendResources(resources, cost);
        return { ...f, resources };
      });
  const nextBodies = state.bodies.map((b, i) =>
    i !== bIdx
      ? b
      : {
          ...b,
          voronoiCells: b.voronoiCells.map((c, j) =>
            j !== cIdx ? c : { ...c, surfaceRoads: [...(c.surfaceRoads ?? []), stroke] }
          ),
        }
  );

  return {
    state: {
      ...state,
      nextEntitySeq: state.nextEntitySeq + 1,
      factions: nextFactions,
      bodies: nextBodies,
    },
    ok: true,
    paidCost: isDraft ? undefined : cost,
  };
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
    addCostInto(total, computeSurfaceRoadCost(r.points, r.roadType, resolvedRadiusM).cost);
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
  const faction = state.factions[fIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return { state, ok: false, reason: 'Invalid tile' };
  const cell = body.voronoiCells[cIdx];

  const totalCost = computeDraftBlueprintTotalCost(cell, resolvedRadiusM);
  if (Object.keys(totalCost).length === 0) return { state, ok: true };
  if (!canAfford(faction.resources, totalCost)) {
    return { state, ok: false, reason: 'Insufficient resources to commit blueprints' };
  }

  const nextFactions = state.factions.map((f, i) => {
    if (i !== fIdx) return f;
    const resources = { ...f.resources };
    spendResources(resources, totalCost);
    return { ...f, resources };
  });

  const nextBodies = state.bodies.map((b, i) =>
    i !== bIdx
      ? b
      : {
          ...b,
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
              const info = computeSurfaceRoadCost(r.points, r.roadType, resolvedRadiusM);
              return {
                ...r,
                isDraft: false,
                lengthKm: info.lengthKm,
                paidCost: info.cost,
                constructionDaysTotal: info.days,
                constructionDaysRemaining: info.days,
              };
            });
            return { ...c, surfacePins: nextPins, surfaceRoads: nextRoads };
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
  const pin = cell?.surfacePins?.find((p) => p.id === pinId);
  if (!body || !cell || !pin) return state;

  const refund = !pin.isDraft ? pin.paidCost : undefined;
  const nextFactions = refund
    ? state.factions.map((f) => {
        if (f.id !== factionId) return f;
        const resources = { ...f.resources };
        refundResources(resources, refund);
        return { ...f, resources };
      })
    : state.factions;

  const nextBodies = state.bodies.map((b) =>
    b.id !== bodyId
      ? b
      : {
          ...b,
          voronoiCells: b.voronoiCells.map((c) =>
            c.id !== cellId
              ? c
              : { ...c, surfacePins: (c.surfacePins ?? []).filter((p) => p.id !== pinId) }
          ),
        }
  );
  return { ...state, factions: nextFactions, bodies: nextBodies };
}

export function bulldozeSimCityRoad(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  roadId: string
): GameState {
  const body = state.bodies.find((b) => b.id === bodyId);
  const cell = body?.voronoiCells.find((c) => c.id === cellId);
  const road = cell?.surfaceRoads?.find((r) => r.id === roadId);
  if (!body || !cell || !road) return state;

  const refund = !road.isDraft ? road.paidCost : undefined;
  const nextFactions = refund
    ? state.factions.map((f) => {
        if (f.id !== factionId) return f;
        const resources = { ...f.resources };
        refundResources(resources, refund);
        return { ...f, resources };
      })
    : state.factions;

  const nextBodies = state.bodies.map((b) =>
    b.id !== bodyId
      ? b
      : {
          ...b,
          voronoiCells: b.voronoiCells.map((c) =>
            c.id !== cellId
              ? c
              : { ...c, surfaceRoads: (c.surfaceRoads ?? []).filter((r) => r.id !== roadId) }
          ),
        }
  );
  return { ...state, factions: nextFactions, bodies: nextBodies };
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

  // Otherwise hit nearest drawn road segment
  for (const r of cell.surfaceRoads ?? []) {
    for (let i = 0; i < r.points.length; i++) {
      if (angularDistRad(nDir, r.points[i]) <= eraseRadiusRad * 1.15) {
        return bulldozeSimCityRoad(state, factionId, bodyId, cellId, r.id);
      }
    }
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
      if (!hasActivePin && !hasActiveRoad) return c;

      bodyChanged = true;
      changed = true;
      const nextPins = c.surfacePins?.map((p) => {
        if (p.isDraft || (p.constructionDaysRemaining ?? 0) <= 0) return p;
        const nextRem = Math.max(0, (p.constructionDaysRemaining ?? 0) - elapsedDays);
        if (nextRem === 0) completedCount++;
        return { ...p, constructionDaysRemaining: nextRem };
      });
      const nextRoads = c.surfaceRoads?.map((r) => {
        if (r.isDraft || (r.constructionDaysRemaining ?? 0) <= 0) return r;
        const nextRem = Math.max(0, (r.constructionDaysRemaining ?? 0) - elapsedDays);
        if (nextRem === 0) completedCount++;
        return { ...r, constructionDaysRemaining: nextRem };
      });
      return { ...c, surfacePins: nextPins, surfaceRoads: nextRoads };
    });
    return bodyChanged ? { ...b, voronoiCells: nextCells } : b;
  });

  if (!changed) return { state, completedCount: 0 };
  return { state: { ...state, bodies: nextBodies }, completedCount };
}

export function isResidentialPinKind(kind: SurfacePinKind): boolean {
  return kind === 'residential_brush' || kind === 'dome_core' || kind === 'downtown_seed';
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
  dome_core: 6.5,
  mining_rig: 5.2,
  solar_brush: 4.2,
  agriculture_brush: 3.8,
  residential_brush: 2.4,
  fission_plant: 9.5,
  fusion_plant: 22.0,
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
  const hab01 = cell.isOcean ? 0.72 : Math.max(0.05, cell.habitability ?? 0.65);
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
}

const HUB_BASE_EMPLOYMENT: Partial<Record<SurfacePinKind, number>> = {
  dome_core: 28_000,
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
  const hab01 = cell.isOcean ? 0.72 : Math.max(0.05, cell.habitability ?? 0.65);
  const mult = Math.round((0.55 + 0.65 * hab01) * 100) / 100;
  const areaScale = isAreaMeasuredPinKind(pin.kind)
    ? Math.max(0.25, (pin.areaKm2 ?? REFERENCE_DISTRICT_AREA_KM2) / REFERENCE_DISTRICT_AREA_KM2)
    : 1;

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
  } else if (pin.kind === 'dome_core') {
    inputs.energy = 2;
    inputs.oxygen = 1;
    outputs.population = 0.8;
    outputs.money = 3.2;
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

  const staffingPct =
    !impact.isOperational
      ? 0
      : isPregen
        ? 100
        : Math.max(
            25,
            Math.min(
              100,
              Math.round(((cityTotalJobs + (owner ? 25_000 : 0)) / Math.max(1, impact.employmentJobs)) * 100)
            )
          );

  const fmtJobs = (n: number) =>
    n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1_000 ? `${Math.round(n / 1_000)}K` : `${n}`;

  const shownGdpB = impact.isOperational ? impact.activeGdpBillions : impact.potentialGdpBillions;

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
    employmentJobs: impact.employmentJobs,
    employmentLabel: `+${fmtJobs(impact.employmentJobs)}`,
    employmentShareLabel: fmtSharePct(impact.employmentJobs, cityTotalJobs),
    staffingPct,
    gdpBillions: impact.activeGdpBillions,
    gdpLabel: `+${formatGdpBillions(shownGdpB)}`,
    gdpShareLabel: impact.isOperational ? fmtSharePct(impact.activeGdpBillions, cityTotalGdpB) : 'Est. when built',
    inputs,
    outputs,
    research,
    upkeepPowerMW: Math.max(0, Math.round(Math.max(0, -pin.deltaMW) * areaScale * 10) / 10),
    upkeepCredits: Math.round(pin.deltaUpkeep * areaScale * 10) / 10,
    upkeepLifeSupport: styleLabel === 'Open-Air' ? 0 : Math.round((1 - hab01) * 3.5 * areaScale * 10) / 10,
    canBulldoze: !isPregen,
  };
}
