/**
 * Zook Astro: Early Space Age — SimCity Phase 3 Spatial Simulation Engine
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * Models:
 *   - Oxygen-grid requirement (`doesTileRequireOxygenGrid`)
 *   - Organic Population/GDP/Tech-driven visual growth (`computeTileGrowthProfile`)
 *   - Ground road slope & water-crossing validation (`validateRoadPath`)
 *   - Road, Power Line & O₂ Pipeline graph connectivity (`evaluateTileSpatialConnectivity`)
 *   - Utility corridor escrow costs (`computeUtilityLineCost`)
 */

import { clamp } from '../../core/math/mathUtils';
import {
  normalizeDir3,
  sampleContinuousPlanetField,
  type FieldContext,
} from './planetFieldSampler';
import type {
  FactionState,
  GameResourceKey,
  GameState,
  ResourceMap,
  SurfacePin,
  SurfacePinKind,
  SurfaceRoadCurveMode,
  SurfaceRoadElevationMode,
  SurfaceRoadKind,
  SurfaceRoadStroke,
  SurfaceUtilityKind,
  SurfaceUtilityLine,
  VoronoiCell,
  WorldBody,
} from './types';

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function angularDistRad(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number {
  return Math.acos(clamp(dot3(a, b), -1, 1));
}

function pointToSegmentAngularDistRad(
  p: readonly [number, number, number],
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number {
  const ab0 = b[0] - a[0];
  const ab1 = b[1] - a[1];
  const ab2 = b[2] - a[2];
  const ab2Len = ab0 * ab0 + ab1 * ab1 + ab2 * ab2;
  if (ab2Len < 1e-12) return angularDistRad(p, a);
  const t = clamp(((p[0] - a[0]) * ab0 + (p[1] - a[1]) * ab1 + (p[2] - a[2]) * ab2) / ab2Len, 0, 1);
  const proj = normalizeDir3([a[0] + ab0 * t, a[1] + ab1 * t, a[2] + ab2 * t]);
  return angularDistRad(p, proj);
}

function polylinesTouch(
  ptsA: readonly [number, number, number][],
  ptsB: readonly [number, number, number][],
  tolRad: number
): boolean {
  for (let i = 0; i < ptsA.length; i++) {
    for (let j = 0; j < ptsB.length - 1; j++) {
      if (pointToSegmentAngularDistRad(ptsA[i], ptsB[j], ptsB[j + 1]) <= tolRad) return true;
    }
  }
  for (let j = 0; j < ptsB.length; j++) {
    for (let i = 0; i < ptsA.length - 1; i++) {
      if (pointToSegmentAngularDistRad(ptsB[j], ptsA[i], ptsA[i + 1]) <= tolRad) return true;
    }
  }
  return false;
}

function pinTouchesPolyline(
  pin: SurfacePin,
  pts: readonly [number, number, number][],
  padRad: number
): boolean {
  const tol = pin.radiusRad + padRad;
  if (pts.length === 1) return angularDistRad(pin.localDir, pts[0]) <= tol;
  for (let i = 0; i < pts.length - 1; i++) {
    if (pointToSegmentAngularDistRad(pin.localDir, pts[i], pts[i + 1]) <= tol) return true;
  }
  return false;
}

/** True on unbreathable, thin-atmosphere, or frozen tiles that require a pressurized O₂ utility grid. */
export function doesTileRequireOxygenGrid(
  cell: Pick<VoronoiCell, 'isIce' | 'habitability'>,
  body: Pick<WorldBody, 'pressureBar' | 'isHomeworld' | 'gases'>
): boolean {
  const o2Fraction = body.gases?.O2 ?? body.gases?.o2 ?? 0;
  const breathable =
    body.pressureBar >= 0.45 &&
    !cell.isIce &&
    (cell.habitability ?? 0) >= 0.55 &&
    (body.isHomeworld || o2Fraction >= 0.12);
  return !breathable;
}

export type GrowthStageLabel =
  | 'Frontier Outpost'
  | 'Growing Settlement'
  | 'Regional Hub'
  | 'Skyscraper Metropolis';

export interface TileGrowthProfile {
  maturity: number;
  effectiveTechLevel: number;
  hubRadiusScale: number;
  stageLabel: GrowthStageLabel;
  popFactor: number;
  gdpFactor: number;
  techFactor: number;
}

/**
 * Computes organic Population / GDP / Tech-driven visual growth maturity.
 * Earth's starting cities begin mature; off-world colonies start as compact
 * low-rise frontier outposts and organically rise into skyscrapers as they grow.
 */
export function computeTileGrowthProfile(
  _cell: VoronoiCell,
  body: WorldBody,
  owner: FactionState | null,
  _state: GameState,
  overview?: { population: number; gdpBillions: number }
): TileGrowthProfile {
  const cell = _cell;
  const techFactor = clamp((owner?.unlockedTechs.length ?? 0) / 14, 0, 1);

  if (body.isHomeworld && !cell.isIce) {
    const maturity = clamp(0.74 + 0.26 * techFactor, 0.74, 1.0);
    return {
      maturity: Math.round(maturity * 100) / 100,
      effectiveTechLevel: Math.round(clamp(0.72 + 0.24 * maturity, 0.72, 0.96) * 100) / 100,
      hubRadiusScale: 1.0,
      stageLabel: maturity >= 0.82 ? 'Skyscraper Metropolis' : 'Regional Hub',
      popFactor: 1.0,
      gdpFactor: 1.0,
      techFactor: Math.round(techFactor * 100) / 100,
    };
  }

  const pop = Math.max(0, overview?.population ?? 0);
  const gdpB = Math.max(0, overview?.gdpBillions ?? 0);
  const popFactor = clamp(Math.log10(Math.max(1, pop) / 25_000) / Math.log10(5_000_000 / 25_000), 0, 1);
  const gdpFactor = clamp(Math.log10(Math.max(1, gdpB + 1)) / Math.log10(250), 0, 1);
  const maturity = clamp(0.45 * popFactor + 0.30 * gdpFactor + 0.25 * techFactor, 0.08, 1.0);
  const effectiveTechLevel = clamp(0.12 + 0.83 * maturity, 0.12, 0.95);
  const hubRadiusScale = Math.round((0.48 + 0.58 * maturity) * 100) / 100;
  const stageLabel: GrowthStageLabel =
    maturity < 0.25
      ? 'Frontier Outpost'
      : maturity < 0.50
        ? 'Growing Settlement'
        : maturity < 0.78
          ? 'Regional Hub'
          : 'Skyscraper Metropolis';

  return {
    maturity: Math.round(maturity * 100) / 100,
    effectiveTechLevel: Math.round(effectiveTechLevel * 100) / 100,
    hubRadiusScale,
    stageLabel,
    popFactor: Math.round(popFactor * 100) / 100,
    gdpFactor: Math.round(gdpFactor * 100) / 100,
    techFactor: Math.round(techFactor * 100) / 100,
  };
}

export interface RoadPathValidation {
  valid: boolean;
  reason?: string;
  maxSlope: number;
  crossesWater: boolean;
}

/** Validates slope and water-crossing constraints for ground roads (Bridges & Tunnels bypass both). */
export function validateRoadPath(
  points: readonly [number, number, number][],
  roadType: SurfaceRoadKind,
  elevationMode: SurfaceRoadElevationMode | undefined,
  cell: VoronoiCell,
  _body: WorldBody,
  fieldCtx: FieldContext,
  _curveMode?: SurfaceRoadCurveMode
): RoadPathValidation {
  const mode: SurfaceRoadElevationMode =
    elevationMode ?? (roadType === 'bridge' ? 'bridge' : 'ground');
  if (mode === 'bridge' || mode === 'tunnel' || points.length < 2) {
    return { valid: true, maxSlope: 0, crossesWater: false };
  }

  let maxSlope = 0;
  let crossesWater = false;
  const samplesPerSpan = 8;

  for (let i = 0; i < points.length - 1; i++) {
    const a = normalizeDir3(points[i]);
    const b = normalizeDir3(points[i + 1]);
    for (let s = 0; s <= samplesPerSpan; s++) {
      const t = s / samplesPerSpan;
      const p = normalizeDir3([
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
      ]);
      const sample = sampleContinuousPlanetField(p, fieldCtx);
      const isFlattened = Boolean(
        cell.terrainFlattens?.some((pad) => angularDistRad(p, pad.localDir) <= pad.radiusRad * 1.1)
      );
      const effSlope = isFlattened ? Math.min(sample.slope, 0.08) : sample.slope;
      if (effSlope > maxSlope) maxSlope = effSlope;

      if (!sample.isIce && sample.isWater && (!fieldCtx.isEarth || !cell.isCoastal)) {
        crossesWater = true;
      }
    }
  }

  if (crossesWater) {
    return {
      valid: false,
      reason: 'Water crossing — switch to Bridge or Tunnel',
      maxSlope: Math.round(maxSlope * 100) / 100,
      crossesWater: true,
    };
  }
  const maxAllowedSlope = roadType === 'dirt' ? 0.30 : 0.24;
  if (maxSlope > maxAllowedSlope) {
    return {
      valid: false,
      reason: `Too steep (${Math.round(maxSlope * 100)}%) — use Bridge, Tunnel, or flatten`,
      maxSlope: Math.round(maxSlope * 100) / 100,
      crossesWater: false,
    };
  }
  return {
    valid: true,
    maxSlope: Math.round(maxSlope * 100) / 100,
    crossesWater: false,
  };
}

export function computeUtilityLineCost(
  points: readonly [number, number, number][],
  kind: SurfaceUtilityKind,
  resolvedRadiusM: number,
  underground = false
): { lengthKm: number; cost: Partial<ResourceMap>; days: number } {
  const R = Math.max(1000, resolvedRadiusM);
  let lenRad = 0;
  for (let i = 0; i < points.length - 1; i++) {
    lenRad += angularDistRad(normalizeDir3(points[i]), normalizeDir3(points[i + 1]));
  }
  const lengthKm = Math.max(0.2, Math.round(((lenRad * R) / 1000) * 100) / 100);
  const perKm: Partial<ResourceMap> =
    kind === 'oxygen_pipe'
      ? { alloys: 1.0, polymers: 1.2, money: 2.4 }
      : { alloys: 0.8, electronics: 0.6, money: 2.0 };
  const costMult = underground ? 1.45 : 1.0;
  const cost: Partial<ResourceMap> = {};
  for (const [k, v] of Object.entries(perKm)) {
    if (typeof v === 'number' && v > 0) {
      cost[k as GameResourceKey] = Math.max(1, Math.round(v * lengthKm * costMult * 10) / 10);
    }
  }
  const baseDays =
    kind === 'oxygen_pipe'
      ? lengthKm * 4
      : lengthKm * 3;
  const days = Math.max(3, Math.min(38, Math.round(baseDays * (underground ? 1.35 : 1.0))));
  return { lengthKm, cost, days };
}

const ANCHOR_KINDS: ReadonlySet<SurfacePinKind> = new Set([
  'downtown_seed',
  'dome_core',
  'landing_pad',
  'spaceport',
  'seaport',
  'planetary_capital',
]);

const MARINE_KINDS: ReadonlySet<SurfacePinKind> = new Set([
  'floating_farm',
  'floating_residence',
  'floating_factory',
  'oil_rig',
  'tidal_platform',
  'seaport',
]);

const POWER_SOURCE_KINDS: ReadonlySet<SurfacePinKind> = new Set([
  'solar_brush',
  'fission_plant',
  'fusion_plant',
  'tidal_platform',
  'planetary_capital',
]);

const OXYGEN_SOURCE_KINDS: ReadonlySet<SurfacePinKind> = new Set([
  'oxygen_plant',
  'agriculture_brush',
  'floating_farm',
  'dome_core',
  'planetary_capital',
]);

export interface PinConnectivityStatus {
  roadConnected: boolean;
  powerConnected: boolean;
  oxygenConnected: boolean;
  connectivityMult: number;
  sitingMult: number;
  totalEfficiencyMult: number;
  badges: string[];
}

export interface TileSpatialConnectivity {
  requiresOxygen: boolean;
  byPinId: Record<string, PinConnectivityStatus>;
  connectedCount: number;
  isolatedCount: number;
  unpoweredCount: number;
  noOxygenCount: number;
  totalPins: number;
}

export interface SurfaceGraph {
  versionKey: string;
  pinIds: string[];
  roadParent: number[];
  powerParent: number[];
  oxygenParent: number[];
  connectivity: TileSpatialConnectivity;
}

class UnionFind {
  parent: number[];
  rank: number[];
  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.rank = new Array<number>(n).fill(0);
  }
  find(x: number): number {
    let r = x;
    while (this.parent[r] !== r) r = this.parent[r];
    let c = x;
    while (this.parent[c] !== r) {
      const next = this.parent[c];
      this.parent[c] = r;
      c = next;
    }
    return r;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    if (this.rank[ra] < this.rank[rb]) this.parent[ra] = rb;
    else if (this.rank[ra] > this.rank[rb]) this.parent[rb] = ra;
    else {
      this.parent[rb] = ra;
      this.rank[ra]++;
    }
  }
}

function buildUnionFindConnectivity(
  pins: readonly SurfacePin[],
  rootIndices: readonly number[],
  edgeLines: readonly { points: readonly [number, number, number][] }[],
  resolvedRadiusM: number,
  allowMarineHop: boolean
): { parent: number[]; reached: Set<number> } {
  const n = pins.length;
  const uf = new UnionFind(n);
  const reached = new Set<number>();
  if (n === 0 || rootIndices.length === 0) return { parent: uf.parent, reached };

  const adjTol = 420 / resolvedRadiusM;
  const marineTol = 1800 / resolvedRadiusM;
  const pinLinePad = 260 / resolvedRadiusM;
  const lineLineTol = 220 / resolvedRadiusM;

  // 1. Direct physical pin adjacency (+ marine ferry hop for floating/seaport)
  for (let i = 0; i < n; i++) {
    const pA = pins[i];
    if (pA.isDraft) continue;
    for (let j = i + 1; j < n; j++) {
      const pB = pins[j];
      if (pB.isDraft) continue;
      const d = angularDistRad(pA.localDir, pB.localDir);
      const touchAdj = d <= pA.radiusRad + pB.radiusRad + adjTol;
      const touchMarine =
        allowMarineHop && MARINE_KINDS.has(pA.kind) && MARINE_KINDS.has(pB.kind) && d <= marineTol;
      if (touchAdj || touchMarine) uf.union(i, j);
    }
  }

  // 2. Union pins linked by road/corridor/utility polylines using Union-Find (NO A*!)
  const activeLines = edgeLines.filter((l) => l.points.length >= 2);
  if (activeLines.length > 0) {
    const lineUf = new UnionFind(activeLines.length);
    for (let i = 0; i < activeLines.length; i++) {
      for (let j = i + 1; j < activeLines.length; j++) {
        if (polylinesTouch(activeLines[i].points, activeLines[j].points, lineLineTol)) {
          lineUf.union(i, j);
        }
      }
    }
    const compAnchorPin = new Map<number, number>();
    for (let li = 0; li < activeLines.length; li++) {
      const pts = activeLines[li].points;
      const comp = lineUf.find(li);
      for (let pi = 0; pi < n; pi++) {
        if (pins[pi].isDraft) continue;
        if (!pinTouchesPolyline(pins[pi], pts, pinLinePad)) continue;
        const prev = compAnchorPin.get(comp);
        if (prev === undefined) compAnchorPin.set(comp, pi);
        else uf.union(prev, pi);
      }
    }
  }

  const rootComponents = new Set<number>();
  for (const r of rootIndices) {
    if (r >= 0 && r < n) rootComponents.add(uf.find(r));
  }
  for (let i = 0; i < n; i++) {
    if (rootComponents.has(uf.find(i))) reached.add(i);
  }
  return { parent: uf.parent, reached };
}

const surfaceGraphWeakCache = new WeakMap<VoronoiCell, { key: string; graph: SurfaceGraph }>();
const surfaceGraphKeyCache = new Map<string, { key: string; graph: SurfaceGraph }>();

function makeSurfaceGraphKey(
  cell: VoronoiCell,
  body: WorldBody,
  pregenPins: readonly SurfacePin[],
  resolvedRadiusM: number
): string {
  const pins = cell.surfacePins ?? [];
  const roads = cell.surfaceRoads ?? [];
  const utils = cell.surfaceUtilities ?? [];
  const draftCount =
    pins.filter((p) => p.isDraft).length +
    roads.filter((r) => r.isDraft).length +
    utils.filter((u) => u.isDraft).length;
  const builtCount =
    pins.filter((p) => (p.constructionDaysRemaining ?? 0) <= 0).length +
    roads.filter((r) => (r.constructionDaysRemaining ?? 0) <= 0).length +
    utils.filter((u) => (u.constructionDaysRemaining ?? 0) <= 0).length;
  const domeCount = pins.filter((p) => p.kind === 'dome_core' && !p.isDraft).length;
  return `${body.id}|${cell.id}|v${cell.surfaceGraphVersion ?? 0}|p${pins.length}|pg${pregenPins.length}|r${roads.length}|u${utils.length}|d${draftCount}|b${builtCount}|dm${domeCount}|R${Math.round(resolvedRadiusM)}|ox${doesTileRequireOxygenGrid(cell, body) ? 1 : 0}`;
}

/**
 * Event-driven cached `SurfaceGraph` built with Union-Find over pin adjacency and
 * road/tube/utility links. Automatically invalidates only on dirty events
 * (`surfaceGraphVersion` bump or structural count changes) — zero per-frame rebuilds.
 */
export function getOrBuildTileSurfaceGraph(
  cell: VoronoiCell,
  body: WorldBody,
  pregenPins: readonly SurfacePin[],
  resolvedRadiusM: number
): SurfaceGraph {
  const key = makeSurfaceGraphKey(cell, body, pregenPins, resolvedRadiusM);
  const weakHit = surfaceGraphWeakCache.get(cell);
  if (weakHit && weakHit.key === key) return weakHit.graph;

  const mapId = `${body.id}:${cell.id}`;
  const keyHit = surfaceGraphKeyCache.get(mapId);
  if (keyHit && keyHit.key === key) {
    surfaceGraphWeakCache.set(cell, keyHit);
    return keyHit.graph;
  }

  const R = Math.max(1000, resolvedRadiusM);
  const requiresOxygen = doesTileRequireOxygenGrid(cell, body);
  const allPins = [...(cell.surfacePins ?? []), ...pregenPins];
  const byPinId: Record<string, PinConnectivityStatus> = {};

  if (allPins.length === 0) {
    const emptyGraph: SurfaceGraph = {
      versionKey: key,
      pinIds: [],
      roadParent: [],
      powerParent: [],
      oxygenParent: [],
      connectivity: {
        requiresOxygen,
        byPinId,
        connectedCount: 0,
        isolatedCount: 0,
        unpoweredCount: 0,
        noOxygenCount: 0,
        totalPins: 0,
      },
    };
    surfaceGraphWeakCache.set(cell, { key, graph: emptyGraph });
    surfaceGraphKeyCache.set(mapId, { key, graph: emptyGraph });
    return emptyGraph;
  }

  const activeRoads: SurfaceRoadStroke[] = (cell.surfaceRoads ?? []).filter((r) => !r.isDraft);
  const corridorRoads = activeRoads.filter((r) => r.roadType === 'corridor');
  const activeUtils: SurfaceUtilityLine[] = (cell.surfaceUtilities ?? []).filter((u) => !u.isDraft);
  const powerLines = [...corridorRoads, ...activeUtils.filter((u) => u.kind === 'power_line')];
  const oxygenLines = [...corridorRoads, ...activeUtils.filter((u) => u.kind === 'oxygen_pipe')];

  const isEarthTile = Boolean(body.isHomeworld && !cell.isIce);

  let roadRoots = allPins
    .map((p, idx) => (!p.isDraft && ANCHOR_KINDS.has(p.kind) ? idx : -1))
    .filter((i) => i >= 0);
  if (roadRoots.length === 0 || allPins.length <= 1) {
    roadRoots = allPins.map((_, idx) => idx);
  }

  const powerRoots = allPins
    .map((p, idx) => {
      if (p.isDraft) return -1;
      if (POWER_SOURCE_KINDS.has(p.kind)) return idx;
      if (isEarthTile && p.kind === 'downtown_seed') return idx;
      if (p.kind === 'dome_core') return idx;
      if (cell.district === 'energy' && ANCHOR_KINDS.has(p.kind)) return idx;
      return -1;
    })
    .filter((i) => i >= 0);

  const oxygenRoots = allPins
    .map((p, idx) => {
      if (p.isDraft) return -1;
      if (OXYGEN_SOURCE_KINDS.has(p.kind)) return idx;
      if (cell.district === 'agriculture' && ANCHOR_KINDS.has(p.kind)) return idx;
      return -1;
    })
    .filter((i) => i >= 0);

  const roadUF = buildUnionFindConnectivity(allPins, roadRoots, activeRoads, R, true);
  const powerUF = buildUnionFindConnectivity(allPins, powerRoots, powerLines, R, false);
  const oxygenUF = !requiresOxygen
    ? { parent: allPins.map((_, i) => i), reached: new Set<number>(allPins.map((_, i) => i)) }
    : buildUnionFindConnectivity(allPins, oxygenRoots, oxygenLines, R, false);

  let connectedCount = 0;
  let isolatedCount = 0;
  let unpoweredCount = 0;
  let noOxygenCount = 0;

  for (let i = 0; i < allPins.length; i++) {
    const pin = allPins[i];
    const roadConnected = roadUF.reached.has(i);
    const powerConnected = powerUF.reached.has(i);
    const oxygenConnected = !requiresOxygen || oxygenUF.reached.has(i);

    let connectivityMult = 1.0;
    const badges: string[] = [];
    if (!roadConnected) {
      connectivityMult *= 0.5;
      badges.push('Unconnected');
      isolatedCount++;
    } else {
      connectedCount++;
    }
    if (!powerConnected) {
      connectivityMult *= 0.7;
      badges.push('No Power');
      unpoweredCount++;
    }
    if (requiresOxygen && !oxygenConnected) {
      connectivityMult *= 0.7;
      badges.push('No O₂');
      noOxygenCount++;
    }
    connectivityMult = Math.max(0.25, Math.round(connectivityMult * 100) / 100);
    const sitingMult = 1 + (pin.sitingBonusPct ?? 0) / 100;
    const totalEfficiencyMult = Math.round(connectivityMult * sitingMult * 100) / 100;

    byPinId[pin.id] = {
      roadConnected,
      powerConnected,
      oxygenConnected,
      connectivityMult,
      sitingMult: Math.round(sitingMult * 100) / 100,
      totalEfficiencyMult,
      badges,
    };
  }

  const graph: SurfaceGraph = {
    versionKey: key,
    pinIds: allPins.map((p) => p.id),
    roadParent: roadUF.parent,
    powerParent: powerUF.parent,
    oxygenParent: oxygenUF.parent,
    connectivity: {
      requiresOxygen,
      byPinId,
      connectedCount,
      isolatedCount,
      unpoweredCount,
      noOxygenCount,
      totalPins: allPins.length,
    },
  };
  const entry = { key, graph };
  surfaceGraphWeakCache.set(cell, entry);
  surfaceGraphKeyCache.set(mapId, entry);
  return graph;
}

/**
 * Evaluates road/logistics, power-line, and pressurized O₂ pipeline connectivity
 * for every pin on a tile via the cached event-driven Union-Find `SurfaceGraph`.
 */
export function evaluateTileSpatialConnectivity(
  cell: VoronoiCell,
  body: WorldBody,
  pregenPins: readonly SurfacePin[],
  resolvedRadiusM: number
): TileSpatialConnectivity {
  return getOrBuildTileSurfaceGraph(cell, body, pregenPins, resolvedRadiusM).connectivity;
}
