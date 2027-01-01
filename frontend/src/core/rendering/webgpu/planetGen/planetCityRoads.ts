/**
 * Zook Astro — Step 6: Hyperlane-Style Inter-City Roads & Local Intra-Urban Road Graphs
 *
 * Pure CPU module (zero DOM/React/WebGPU dependencies).
 * Produces a single flat `RoadSegment` array packed into the `SettlementBuffer` storage
 * block (`cities: array<CityPoint, 64>`, `roads: array<RoadSegment, 4096>`).
 *
 * Layout of `roads[0..4095]`:
 *   - Element 0 (header): `aAndWidth = (interCityCount, totalSegCount, resolvedRadiusM, 0)`
 *   - Elements `[1 .. interCityCount]`: inter-city MST + Gabriel/k-NN highway/causeway/tube arcs
 *   - Elements `[city.roadOffset .. city.roadOffset + city.roadCount - 1]`: local intra-urban roads
 */

import type { PlanetParams } from './planetParams';
import type { GpuPlanetPointSample, PlanetVisualPalette } from './planetParamsBuilder';
import { elevationToSignedMeters } from './terrainFloatingOrigin';
import { cityHash01, type CityPoint } from './planetCityField';
import { buildTangentBasis, normalize3 } from './planetCityDistricts';
import type { BatchQueryPointsFn } from './planetCityResolver';

export const MAX_ROAD_SEGMENTS = 4096;
export const MAX_INTER_CITY_ROADS = 384;
export const ROAD_SEGMENT_FLOATS = 8; // 32 bytes = 2 × vec4<f32>
export const ROAD_SEGMENTS_BYTE_LENGTH = MAX_ROAD_SEGMENTS * ROAD_SEGMENT_FLOATS * 4; // 131072 B
export const SETTLEMENT_BUFFER_FLOATS = 64 * 16 + MAX_ROAD_SEGMENTS * ROAD_SEGMENT_FLOATS;
export const SETTLEMENT_BUFFER_BYTE_LENGTH = SETTLEMENT_BUFFER_FLOATS * 4; // 135168 B

export const ROAD_TYPE_HIGHWAY = 0 as const;
export const ROAD_TYPE_ARTERIAL = 1 as const;
export const ROAD_TYPE_STREET = 2 as const;
export const ROAD_TYPE_CAUSEWAY = 3 as const;
export const ROAD_TYPE_DOMED_CORRIDOR = 4 as const;
export const ROAD_TYPE_UNDERWATER_TUBE = 5 as const;
export const ROAD_TYPE_CANAL = 6 as const;
export const ROAD_TYPE_TUNNEL = 7 as const;
export const ROAD_TYPE_POWER_LINE = 8 as const;
export const ROAD_TYPE_OXYGEN_PIPE = 9 as const;
export const ROAD_TYPE_POWER_UNDERGROUND = 10 as const;
export const ROAD_TYPE_OXYGEN_UNDERGROUND = 11 as const;
export const ROAD_TYPE_BRIDGE_ARCH = 12 as const;
export const ROAD_TYPE_BRIDGE_VIADUCT = 13 as const;
export const ROAD_TYPE_BRIDGE_TRUSS = 14 as const;
export const ROAD_TYPE_DIRT = 15 as const;
export const ROAD_TYPE_TILE_BORDER = 16 as const;
export const ROAD_TYPE_TILE_BORDER_ACTIVE = 17 as const;

export type RoadTypeId =
  | typeof ROAD_TYPE_HIGHWAY
  | typeof ROAD_TYPE_ARTERIAL
  | typeof ROAD_TYPE_STREET
  | typeof ROAD_TYPE_CAUSEWAY
  | typeof ROAD_TYPE_DOMED_CORRIDOR
  | typeof ROAD_TYPE_UNDERWATER_TUBE
  | typeof ROAD_TYPE_CANAL
  | typeof ROAD_TYPE_TUNNEL
  | typeof ROAD_TYPE_POWER_LINE
  | typeof ROAD_TYPE_OXYGEN_PIPE
  | typeof ROAD_TYPE_POWER_UNDERGROUND
  | typeof ROAD_TYPE_OXYGEN_UNDERGROUND
  | typeof ROAD_TYPE_BRIDGE_ARCH
  | typeof ROAD_TYPE_BRIDGE_VIADUCT
  | typeof ROAD_TYPE_BRIDGE_TRUSS
  | typeof ROAD_TYPE_DIRT
  | typeof ROAD_TYPE_TILE_BORDER
  | typeof ROAD_TYPE_TILE_BORDER_ACTIVE;

export interface RoadSegment {
  a: [number, number, number];
  b: [number, number, number];
  widthRad: number;
  roadType: RoadTypeId;
}

export interface ColonyRoadNetwork {
  sites: CityPoint[];
  roads: RoadSegment[];
  interCityCount: number;
}

export interface InterCityCandidateEdge {
  u: number;
  v: number;
  arcLen: number;
  isGabriel: boolean;
  isWaterLink: boolean;
  /** Great-circle interior sample dirs (t = 0.1..0.9, 9 pts) */
  arcDirs: [number, number, number][];
  /** Lateral ±perp sample pairs at t = 0.25, 0.50, 0.75 (6 pts) */
  lateralDirs: [number, number, number][];
  /** Starting index in flat batch query array */
  sampleStart: number;
}

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function slerpDir(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number
): [number, number, number] {
  const cosT = Math.max(-1, Math.min(1, dot3(a, b)));
  if (cosT > 0.9995) {
    return normalize3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
  }
  const theta = Math.acos(cosT);
  const sinT = Math.sin(theta);
  const wa = Math.sin((1 - t) * theta) / sinT;
  const wb = Math.sin(t * theta) / sinT;
  return normalize3(a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb);
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function offsetOnTangent(
  center: readonly [number, number, number],
  east: readonly [number, number, number],
  north: readonly [number, number, number],
  dx: number,
  dy: number
): [number, number, number] {
  return normalize3(
    center[0] + east[0] * dx + north[0] * dy,
    center[1] + east[1] * dx + north[1] * dy,
    center[2] + east[2] * dx + north[2] * dy
  );
}

function roadWidthRad(meters: number, resolvedRadiusM: number, lo: number, hi: number): number {
  return clampNum(meters / Math.max(1000, resolvedRadiusM), lo, hi);
}

/**
 * Packs `roads[0..N-1]` into a flat `Float32Array` buffer where element 0 is the metadata header:
 *   `[0].aAndWidth = (interCityCount, totalSegCount, resolvedRadiusM, 0)`
 */
export function packRoadSegmentsStorage(
  roads: readonly RoadSegment[] | undefined,
  interCityCount: number,
  resolvedRadiusM: number,
  target: Float32Array,
  floatOffset = 0
): number {
  const maxUsable = MAX_ROAD_SEGMENTS - 1;
  const count = roads ? Math.min(roads.length, maxUsable) : 0;
  const clampedInter = Math.min(Math.max(0, interCityCount | 0), count);

  // Header at element 0
  target[floatOffset + 0] = clampedInter;
  target[floatOffset + 1] = count;
  target[floatOffset + 2] = Math.max(1000, resolvedRadiusM);
  target[floatOffset + 3] = 0;
  target[floatOffset + 4] = 0;
  target[floatOffset + 5] = 0;
  target[floatOffset + 6] = 0;
  target[floatOffset + 7] = 0;

  for (let i = 0; i < maxUsable; i++) {
    const base = floatOffset + (i + 1) * ROAD_SEGMENT_FLOATS;
    if (i < count && roads) {
      const seg = roads[i];
      target[base + 0] = seg.a[0];
      target[base + 1] = seg.a[1];
      target[base + 2] = seg.a[2];
      target[base + 3] = seg.widthRad;
      target[base + 4] = seg.b[0];
      target[base + 5] = seg.b[1];
      target[base + 6] = seg.b[2];
      target[base + 7] = seg.roadType;
    } else {
      target.fill(0, base, base + ROAD_SEGMENT_FLOATS);
    }
  }
  return count;
}

/**
 * Builds candidate Gabriel + k-NN (`k = 3`) inter-city edges and packs their arc + lateral probe
 * directions into one flat batch list for GPU elevation/ice/ocean validation.
 */
export function buildInterCityCandidatePlan(
  sites: readonly CityPoint[],
  hasOcean: boolean,
  archStyleId: number
): { edges: InterCityCandidateEdge[]; allDirs: [number, number, number][] } {
  const n = sites.length;
  if (n < 2) return { edges: [], allDirs: [] };

  const pairMap = new Map<string, { u: number; v: number; arcLen: number; isGabriel: boolean }>();
  const addPair = (i: number, j: number, arcLen: number, isGabriel: boolean) => {
    const u = Math.min(i, j);
    const v = Math.max(i, j);
    const key = `${u}:${v}`;
    const prev = pairMap.get(key);
    if (!prev) pairMap.set(key, { u, v, arcLen, isGabriel });
    else if (isGabriel) prev.isGabriel = true;
  };

  // k-nearest neighbors (k = 3)
  for (let i = 0; i < n; i++) {
    const dists: Array<{ j: number; arcLen: number }> = [];
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const d = Math.acos(clampNum(dot3(sites[i].dir, sites[j].dir), -1, 1));
      if (d <= 1.65 && d > 1e-4) dists.push({ j, arcLen: d });
    }
    dists.sort((a, b) => a.arcLen - b.arcLen);
    for (let k = 0; k < Math.min(3, dists.length); k++) {
      addPair(i, dists[k].j, dists[k].arcLen, false);
    }
  }

  // Gabriel graph edges (no third city inside spherical diametral disk)
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const arcLen = Math.acos(clampNum(dot3(sites[i].dir, sites[j].dir), -1, 1));
      if (arcLen > 1.65 || arcLen <= 1e-4) continue;
      const mid = normalize3(
        sites[i].dir[0] + sites[j].dir[0],
        sites[i].dir[1] + sites[j].dir[1],
        sites[i].dir[2] + sites[j].dir[2]
      );
      const radCos = Math.cos(arcLen * 0.5);
      let blocked = false;
      for (let k = 0; k < n; k++) {
        if (k === i || k === j) continue;
        if (dot3(sites[k].dir, mid) > radCos + 1e-4) {
          blocked = true;
          break;
        }
      }
      if (!blocked) addPair(i, j, arcLen, true);
    }
  }

  const sorted = Array.from(pairMap.values())
    .sort((a, b) => a.arcLen - b.arcLen)
    .slice(0, 140);

  const edges: InterCityCandidateEdge[] = [];
  const allDirs: [number, number, number][] = [];
  const waypointTs = [0.25, 0.5, 0.75];

  for (const cand of sorted) {
    const cu = sites[cand.u];
    const cv = sites[cand.v];
    const bothFloat = Boolean(cu.isFloating && cv.isFloating);
    const isAquaticLink =
      archStyleId === 4 &&
      hasOcean &&
      Boolean(cu.isFloating || cv.isFloating || cu.hasOceanPort || cv.hasOceanPort);
    const arcDirs: [number, number, number][] = [];
    for (let s = 1; s <= 9; s++) arcDirs.push(slerpDir(cu.dir, cv.dir, s / 10));

    const perpRaw = cross3(cu.dir, cv.dir);
    const pLen = Math.hypot(perpRaw[0], perpRaw[1], perpRaw[2]);
    const perp: [number, number, number] =
      pLen > 1e-5 ? [perpRaw[0] / pLen, perpRaw[1] / pLen, perpRaw[2] / pLen] : buildTangentBasis(cu.dir).north;
    const nudge = Math.min(0.032, cand.arcLen * 0.14);
    const lateralDirs: [number, number, number][] = [];
    for (const wt of waypointTs) {
      const wp = slerpDir(cu.dir, cv.dir, wt);
      lateralDirs.push(
        normalize3(wp[0] + perp[0] * nudge, wp[1] + perp[1] * nudge, wp[2] + perp[2] * nudge),
        normalize3(wp[0] - perp[0] * nudge, wp[1] - perp[1] * nudge, wp[2] - perp[2] * nudge)
      );
    }

    const sampleStart = allDirs.length;
    allDirs.push(...arcDirs, ...lateralDirs);
    edges.push({
      u: cand.u,
      v: cand.v,
      arcLen: cand.arcLen,
      isGabriel: cand.isGabriel,
      isWaterLink: bothFloat || isAquaticLink,
      arcDirs,
      lateralDirs,
      sampleStart,
    });
  }
  return { edges, allDirs };
}

class UnionFind {
  private parent: Int32Array;
  constructor(n: number) {
    this.parent = new Int32Array(n);
    for (let i = 0; i < n; i++) this.parent[i] = i;
  }
  find(x: number): number {
    let r = x;
    while (this.parent[r] !== r) r = this.parent[r];
    while (this.parent[x] !== r) {
      const nxt = this.parent[x];
      this.parent[x] = r;
      x = nxt;
    }
    return r;
  }
  union(a: number, b: number): boolean {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return false;
    this.parent[ra] = rb;
    return true;
  }
}

/**
 * Pure MST + Gabriel/k-NN loop selector with strict ocean rejection for land highways
 * and lateral elevation/slope waypoint nudging around mountains.
 */
export function selectInterCityEdgesFromSamples(
  sites: readonly CityPoint[],
  edges: readonly InterCityCandidateEdge[],
  samples: readonly GpuPlanetPointSample[],
  params: PlanetParams,
  palette: Pick<PlanetVisualPalette, 'isNoSurface' | 'isMolten' | 'hasLiquid' | 'freezingPointK'>,
  resolvedRadiusM: number,
  archStyleId = 5
): RoadSegment[] {
  if (sites.length < 2 || edges.length === 0 || palette.isNoSurface) return [];
  const hasOcean = palette.hasLiquid && !palette.isMolten && params.seaLevel > 0.001;
  const hasFreeze = palette.freezingPointK > 1 && !palette.isMolten;

  interface ScoredEdge {
    edge: InterCityCandidateEdge;
    weight: number;
    roadType: RoadTypeId;
    waypoints: [number, number, number][];
  }
  const scored: ScoredEdge[] = [];
  const cosMinTurn = Math.cos((22 * Math.PI) / 180);

  for (const edge of edges) {
    const cu = sites[edge.u];
    const cv = sites[edge.v];
    const bothDomed = Boolean(cu.isDomed && cv.isDomed);
    const bothFloat = Boolean(cu.isFloating && cv.isFloating);

    let waterTaps = 0;
    let iceTaps = 0;
    let highAltSum = 0;
    let slopeSum = 0;
    let prevH = 0;
    let valid = true;

    for (let s = 0; s < 9; s++) {
      const tap = samples[edge.sampleStart + s];
      if (!tap) { valid = false; break; }
      const isWater = hasOcean && tap.elevation <= params.seaLevel + 0.005;
      const isIce = hasFreeze && tap.temperatureK <= palette.freezingPointK + 8.0;
      if (isWater) waterTaps++;
      if (isIce) iceTaps++;
      const altNorm =
        params.seaLevel > 0.001
          ? clampNum((tap.elevation - params.seaLevel) / Math.max(0.01, 1 - params.seaLevel), 0, 1)
          : clampNum(tap.elevation, 0, 1);
      highAltSum += Math.max(0, altNorm - 0.35);
      const hM = elevationToSignedMeters(
        tap.elevation, params.seaLevel, palette.hasLiquid, palette.isNoSurface, params.maxElevationMeters
      );
      if (s > 0) slopeSum += Math.abs(hM - prevH) / Math.max(100, (edge.arcLen / 10) * resolvedRadiusM);
      prevH = hM;
    }
    if (!valid) continue;

    let roadType: RoadTypeId = ROAD_TYPE_HIGHWAY;
    if (bothFloat) {
      if (iceTaps > 0) continue;
      roadType = archStyleId === 4 && waterTaps >= 5 ? ROAD_TYPE_UNDERWATER_TUBE : ROAD_TYPE_CAUSEWAY;
    } else if (edge.isWaterLink && waterTaps > 0) {
      if (iceTaps > 0) continue;
      roadType = archStyleId === 4 && waterTaps >= 5 ? ROAD_TYPE_UNDERWATER_TUBE : ROAD_TYPE_CAUSEWAY;
    } else {
      // Standard land highway strictly rejects oceans and non-domed ice
      if (waterTaps > 0) continue;
      if (iceTaps > 0) {
        if (!bothDomed) continue;
        roadType = ROAD_TYPE_DOMED_CORRIDOR;
      }
    }

    const avgHigh = highAltSum / 9;
    const avgSlope = slopeSum / 8;
    const weight = edge.arcLen * (1.0 + 3.5 * avgHigh + 2.5 * avgSlope);

    // Nudge 3 interior waypoints lightly toward lower elevation/slope non-water side
    const waypoints: [number, number, number][] = [cu.dir];
    const wts = [0.25, 0.5, 0.75];
    const centerIdx = [1, 4, 7];
    for (let wi = 0; wi < 3; wi++) {
      const basePt = slerpDir(cu.dir, cv.dir, wts[wi]);
      const cTap = samples[edge.sampleStart + centerIdx[wi]];
      const lTap = samples[edge.sampleStart + 9 + wi * 2];
      const rTap = samples[edge.sampleStart + 9 + wi * 2 + 1];
      let chosen = basePt;
      if (cTap && roadType !== ROAD_TYPE_CAUSEWAY && roadType !== ROAD_TYPE_UNDERWATER_TUBE) {
        let bestE = cTap.elevation;
        const okLat = (t: GpuPlanetPointSample | undefined) =>
          Boolean(
            t &&
              !(hasOcean && t.elevation <= params.seaLevel + 0.006) &&
              (bothDomed || !(hasFreeze && t.temperatureK <= palette.freezingPointK + 8.0))
          );
        if (okLat(lTap) && lTap!.elevation < bestE - 0.006) {
          bestE = lTap!.elevation;
          chosen = slerpDir(basePt, edge.lateralDirs[wi * 2], 0.65);
        }
        if (okLat(rTap) && rTap!.elevation < bestE - 0.006) {
          chosen = slerpDir(basePt, edge.lateralDirs[wi * 2 + 1], 0.65);
        }
      }
      waypoints.push(chosen);
    }
    waypoints.push(cv.dir);
    scored.push({ edge, weight, roadType, waypoints });
  }

  scored.sort((a, b) => a.weight - b.weight);
  const uf = new UnionFind(sites.length);
  const chosenEdges: ScoredEdge[] = [];
  const usedPairs = new Set<string>();
  const adjDirs: [number, number, number][][] = Array.from({ length: sites.length }, () => []);

  const recordEdge = (se: ScoredEdge) => {
    chosenEdges.push(se);
    usedPairs.add(`${se.edge.u}:${se.edge.v}`);
    const du = normalize3(
      se.waypoints[1][0] - se.waypoints[0][0],
      se.waypoints[1][1] - se.waypoints[0][1],
      se.waypoints[1][2] - se.waypoints[0][2]
    );
    const dv = normalize3(
      se.waypoints[3][0] - se.waypoints[4][0],
      se.waypoints[3][1] - se.waypoints[4][1],
      se.waypoints[3][2] - se.waypoints[4][2]
    );
    adjDirs[se.edge.u].push(du);
    adjDirs[se.edge.v].push(dv);
  };

  // Phase 1: Kruskal's MST (connects every reachable land/floating cluster)
  for (const se of scored) {
    if (uf.union(se.edge.u, se.edge.v)) recordEdge(se);
  }

  // Phase 2: Extra Gabriel / short k-NN loop edges avoiding acute <22° duplicates
  const extraCap = Math.min(24, Math.ceil(sites.length * 0.45));
  let extraAdded = 0;
  for (const se of scored) {
    if (extraAdded >= extraCap) break;
    const key = `${se.edge.u}:${se.edge.v}`;
    if (usedPairs.has(key)) continue;
    const du = normalize3(
      se.waypoints[1][0] - se.waypoints[0][0],
      se.waypoints[1][1] - se.waypoints[0][1],
      se.waypoints[1][2] - se.waypoints[0][2]
    );
    const dv = normalize3(
      se.waypoints[3][0] - se.waypoints[4][0],
      se.waypoints[3][1] - se.waypoints[4][1],
      se.waypoints[3][2] - se.waypoints[4][2]
    );
    if (adjDirs[se.edge.u].some((d) => dot3(d, du) > cosMinTurn)) continue;
    if (adjDirs[se.edge.v].some((d) => dot3(d, dv) > cosMinTurn)) continue;
    if (se.edge.isGabriel || se.edge.arcLen < 0.62) {
      recordEdge(se);
      extraAdded++;
    }
  }

  const out: RoadSegment[] = [];
  for (const se of chosenEdges) {
    const wRad =
      se.roadType === ROAD_TYPE_HIGHWAY
        ? roadWidthRad(8.5, resolvedRadiusM, 1e-6, 5.5e-5)
        : se.roadType === ROAD_TYPE_CAUSEWAY || se.roadType === ROAD_TYPE_UNDERWATER_TUBE
          ? roadWidthRad(7.5, resolvedRadiusM, 1e-6, 5.0e-5)
          : roadWidthRad(7.0, resolvedRadiusM, 1e-6, 4.5e-5);
    for (let k = 0; k < 4; k++) {
      if (out.length >= MAX_INTER_CITY_ROADS) break;
      out.push({ a: se.waypoints[k], b: se.waypoints[k + 1], widthRad: wRad, roadType: se.roadType });
    }
  }
  return out;
}

/**
 * Pure deterministic local intra-urban road generator emitting 40–120 segments per city
 * strictly inside `suburbRadius` (tailored for Hivemind, Domed, Aquatic, and Standard/Humanoid).
 */
export function generateLocalCityRoads(
  city: CityPoint,
  cityIndex: number,
  planetSeed: number,
  archStyleId: number,
  resolvedRadiusM: number,
  maxPerCity = 104
): RoadSegment[] {
  const segs: RoadSegment[] = [];
  const cap = Math.max(40, Math.min(120, maxPerCity));
  const { east, north } = buildTangentBasis(city.dir);
  const sBase = ((planetSeed >>> 0) ^ Math.imul(cityIndex + 53, 0x9e3779b1)) >>> 0;
  const rng = (k: number) => cityHash01((sBase ^ Math.imul(k + 1, 0x85ebca6b)) >>> 0);

  const wArt = roadWidthRad(6.5, resolvedRadiusM, 1e-6, 4.0e-5);
  const wSt = roadWidthRad(5.0, resolvedRadiusM, 1e-6, 2.6e-5);
  const wLink = roadWidthRad(6.5, resolvedRadiusM, 1e-6, 3.8e-5);
  const coreR = Math.max(0.002, city.coreRadius);
  const subR = Math.max(coreR * 2.2, city.suburbRadius);

  const pushSeg = (a: [number, number, number], b: [number, number, number], w: number, t: RoadTypeId) => {
    if (segs.length >= cap) return;
    if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6) return;
    segs.push({ a, b, widthRad: w, roadType: t });
  };
  const ptAt = (ang: number, r: number) => offsetOnTangent(city.dir, east, north, Math.cos(ang) * r, Math.sin(ang) * r);
  const addPoly = (
    a: [number, number, number],
    b: [number, number, number],
    steps: number,
    bendAmp: number,
    w: number,
    t: RoadTypeId,
    kSeed: number
  ) => {
    let prev = a;
    const perp = cross3(city.dir, normalize3(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    const pl = Math.hypot(perp[0], perp[1], perp[2]) || 1;
    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      const base = slerpDir(a, b, f);
      const latOff = s === steps ? 0 : Math.sin(f * Math.PI) * bendAmp * (rng(kSeed + s) - 0.5) * 2;
      const nxt = normalize3(
        base[0] + (perp[0] / pl) * latOff,
        base[1] + (perp[1] / pl) * latOff,
        base[2] + (perp[2] / pl) * latOff
      );
      pushSeg(prev, nxt, w, t);
      prev = nxt;
    }
  };

  const hasSp = Boolean(city.hasSpaceport && city.spaceportPos);
  const hasOp = Boolean(city.hasOceanPort && city.oceanPortPos);

  if (archStyleId === 0) {
    // Hivemind: 6 straight hexagonal radial spokes + 3 crisp core hex rings + 2 suburb hex rings
    const rot = rng(1) * Math.PI / 3;
    const hexRings = [coreR * 0.38, coreR * 0.68, coreR, Math.min(subR * 0.92, subR * 0.42), subR * 0.72];
    for (let i = 0; i < 6; i++) {
      const ang = rot + (i * Math.PI) / 3;
      addPoly(city.dir, ptAt(ang, subR * 0.88), 3, 0, wArt, ROAD_TYPE_ARTERIAL, 10 + i * 5);
    }
    for (let ri = 0; ri < hexRings.length; ri++) {
      const r = hexRings[ri];
      const w = ri < 3 ? wArt * 0.85 : wSt;
      for (let i = 0; i < 6; i++) {
        const a0 = rot + (i * Math.PI) / 3;
        const a1 = rot + ((i + 1) * Math.PI) / 3;
        pushSeg(ptAt(a0, r), ptAt(a1, r), w, ri < 3 ? ROAD_TYPE_ARTERIAL : ROAD_TYPE_STREET);
      }
    }
    if (hasSp) addPoly(city.dir, city.spaceportPos!, 2, 0, wLink, ROAD_TYPE_ARTERIAL, 90);
    if (hasOp) addPoly(city.dir, city.oceanPortPos!, 2, 0, wLink, ROAD_TYPE_ARTERIAL, 95);
    return segs;
  }

  if (city.isDomed && !city.isFloating) {
    // Domed cities: tight interior corridors strictly inside ~1 km domeR + reinforced supply links to ports
    const domeR = clampNum(
      coreR * 1.08,
      220 / Math.max(1000, resolvedRadiusM),
      580 / Math.max(1000, resolvedRadiusM)
    );
    const spokes = 6 + Math.floor(rng(2) * 3);
    const rot = rng(3) * Math.PI * 2;
    for (let i = 0; i < spokes; i++) {
      const ang = rot + (i / spokes) * Math.PI * 2;
      addPoly(city.dir, ptAt(ang, domeR * 0.96), 2, 0, wArt * 0.9, ROAD_TYPE_DOMED_CORRIDOR, 20 + i * 4);
    }
    for (const frac of [0.36, 0.66, 0.92]) {
      const r = domeR * frac;
      for (let i = 0; i < 8; i++) {
        const a0 = rot + (i / 8) * Math.PI * 2;
        const a1 = rot + ((i + 1) / 8) * Math.PI * 2;
        pushSeg(ptAt(a0, r), ptAt(a1, r), frac > 0.8 ? wArt : wSt, ROAD_TYPE_DOMED_CORRIDOR);
      }
    }
    if (hasSp) addPoly(ptAt(0, domeR * 0.5), city.spaceportPos!, 3, subR * 0.03, wLink, ROAD_TYPE_DOMED_CORRIDOR, 140);
    if (hasOp) addPoly(ptAt(Math.PI, domeR * 0.5), city.oceanPortPos!, 3, subR * 0.03, wLink, ROAD_TYPE_DOMED_CORRIDOR, 150);
    return segs;
  }

  if (archStyleId === 4 || city.isFloating) {
    // Aquatic / Floating: causeway deck spokes & rings + optional faint underwater transit tubes
    const spokes = 6;
    const rot = rng(4) * Math.PI * 2;
    for (let i = 0; i < spokes; i++) {
      const ang = rot + (i / spokes) * Math.PI * 2;
      const rEnd = city.isFloating ? subR * 0.78 : Math.min(subR * 0.55, coreR * 2.4);
      addPoly(city.dir, ptAt(ang, rEnd), 2, rEnd * 0.04, wArt, ROAD_TYPE_CAUSEWAY, 30 + i * 4);
    }
    for (const r of [coreR * 0.62, coreR * 1.15, subR * 0.52]) {
      for (let i = 0; i < 8; i++) {
        const a0 = rot + (i / 8) * Math.PI * 2;
        const a1 = rot + ((i + 1) / 8) * Math.PI * 2;
        pushSeg(ptAt(a0, r), ptAt(a1, r), wArt * 0.85, ROAD_TYPE_CAUSEWAY);
      }
    }
    if (hasSp) addPoly(city.dir, city.spaceportPos!, 2, subR * 0.02, wLink, ROAD_TYPE_CAUSEWAY, 170);
    if (hasOp) addPoly(city.dir, city.oceanPortPos!, 2, subR * 0.02, wLink, ROAD_TYPE_CAUSEWAY, 180);
    // Faint underwater transit tubes extending outward across open sea
    for (let i = 0; i < 4; i++) {
      const ang = rot + (i * Math.PI) / 2 + 0.35;
      addPoly(ptAt(ang, subR * 0.52), ptAt(ang, subR * 0.96), 2, subR * 0.04, wSt, ROAD_TYPE_UNDERWATER_TUBE, 210 + i * 6);
    }
    return segs;
  }

  // Standard / Humanoid: 4–8 curved radial arterials (incl. ports) + 2–3 broken concentric rings + random collectors
  const radialCount = 4 + Math.floor(rng(5) * 5);
  const rot = rng(6) * Math.PI * 2;
  const radAngles: number[] = [];
  for (let i = 0; i < radialCount; i++) {
    const ang = rot + (i / radialCount) * Math.PI * 2 + (rng(10 + i) - 0.5) * 0.34;
    radAngles.push(ang);
    const rLen = subR * (0.68 + rng(30 + i) * 0.28);
    addPoly(city.dir, ptAt(ang, rLen), 3, subR * 0.065, wArt, ROAD_TYPE_ARTERIAL, 100 + i * 7);
  }
  if (hasSp) addPoly(city.dir, city.spaceportPos!, 3, subR * 0.045, wLink, ROAD_TYPE_ARTERIAL, 260);
  if (hasOp) addPoly(city.dir, city.oceanPortPos!, 3, subR * 0.045, wLink, ROAD_TYPE_ARTERIAL, 270);

  // 2–3 broken concentric ring arcs
  const ringRadii = [coreR * 1.18, subR * 0.48, subR * 0.76];
  const ringCount = 2 + (rng(7) > 0.35 ? 1 : 0);
  for (let ri = 0; ri < ringCount; ri++) {
    const r = Math.min(subR * 0.92, ringRadii[ri]);
    const arcSteps = 12;
    for (let i = 0; i < arcSteps; i++) {
      if (rng(300 + ri * 20 + i) < 0.28) continue; // Organic broken ring gaps
      const a0 = rot + (i / arcSteps) * Math.PI * 2;
      const a1 = rot + ((i + 1) / arcSteps) * Math.PI * 2;
      pushSeg(ptAt(a0, r), ptAt(a1, r), ri === 0 ? wArt * 0.85 : wSt, ri === 0 ? ROAD_TYPE_ARTERIAL : ROAD_TYPE_STREET);
    }
  }

  const appendCoastalCanals = () => {
    if (!hasOp || city.isFloating || !city.oceanPortPos) return;
    const opPos = city.oceanPortPos;
    const toCity = [
      city.dir[0] - opPos[0],
      city.dir[1] - opPos[1],
      city.dir[2] - opPos[2],
    ];
    const distToCity = Math.hypot(toCity[0], toCity[1], toCity[2]);
    if (distToCity < 1e-5) return;
    const inDir = normalize3(toCity[0], toCity[1], toCity[2]);
    const perpRaw = cross3(opPos, inDir);
    const perpDir = normalize3(perpRaw[0], perpRaw[1], perpRaw[2]);
    const R = Math.max(1000, resolvedRadiusM);
    const mainLen = Math.min(distToCity * 0.45, 950 / R);
    const slipLen = (240 + rng(901) * 180) / R;
    const wMain = roadWidthRad(18, R, 1e-6, 6e-5);
    const wSlip = roadWidthRad(13, R, 1e-6, 4.5e-5);

    const pMid = normalize3(opPos[0] + inDir[0] * (mainLen * 0.5), opPos[1] + inDir[1] * (mainLen * 0.5), opPos[2] + inDir[2] * (mainLen * 0.5));
    const pEnd = normalize3(opPos[0] + inDir[0] * mainLen, opPos[1] + inDir[1] * mainLen, opPos[2] + inDir[2] * mainLen);
    // Main shipping canal (2 segments from shoreline inland toward city core)
    pushSeg(opPos, pMid, wMain, ROAD_TYPE_CANAL);
    pushSeg(pMid, pEnd, wMain, ROAD_TYPE_CANAL);

    // 2–3 perpendicular dock basins / branch slips lining the harbor quay
    const slipCount = rng(902) > 0.35 ? 3 : 2;
    const slipFracs = slipCount === 3 ? [0.22, 0.55, 0.88] : [0.35, 0.80];
    for (let si = 0; si < slipCount; si++) {
      const f = slipFracs[si];
      const base = normalize3(opPos[0] + inDir[0] * (mainLen * f), opPos[1] + inDir[1] * (mainLen * f), opPos[2] + inDir[2] * (mainLen * f));
      const side = si % 2 === 0 ? 1 : -1;
      const tip = normalize3(base[0] + perpDir[0] * slipLen * side, base[1] + perpDir[1] * slipLen * side, base[2] + perpDir[2] * slipLen * side);
      pushSeg(base, tip, wSlip, ROAD_TYPE_CANAL);
    }
  };

  // Emit generated harbor canals first so they are never dropped by the local segment cap.
  if (hasOp && !city.isFloating && !city.isDomed) {
    appendCoastalCanals();
  }

  // Random offset collector streets branching perpendicularly off radials/rings
  let k = 0;
  while (segs.length < Math.min(cap, 88) && k < 48) {
    const ang = radAngles[k % radAngles.length] + (rng(500 + k) - 0.5) * 0.45;
    const r0 = coreR * 0.85 + rng(600 + k) * (subR * 0.75 - coreR * 0.85);
    const len = subR * (0.10 + rng(700 + k) * 0.14);
    const side = rng(800 + k) > 0.5 ? 1 : -1;
    const p0 = ptAt(ang, r0);
    const tangAng = ang + side * Math.PI * 0.5;
    const p1 = offsetOnTangent(p0, east, north, Math.cos(tangAng) * len, Math.sin(tangAng) * len);
    if (Math.hypot(p1[0] - city.dir[0], p1[1] - city.dir[1], p1[2] - city.dir[2]) < subR * 0.96) {
      pushSeg(p0, p1, wSt, ROAD_TYPE_STREET);
    }
    k++;
  }
  return segs;
}

/**
 * Full Step 6 road builder: single batched GPU query for inter-city MST + Gabriel loops,
 * followed by deterministic per-city local road graphs populating `roadOffset` & `roadCount`.
 */
export async function buildPlanetRoadNetworkGpu(
  sites: readonly CityPoint[],
  params: PlanetParams,
  palette: Pick<PlanetVisualPalette, 'isNoSurface' | 'isMolten' | 'hasLiquid' | 'freezingPointK'>,
  resolvedRadiusM: number,
  archStyleId: number,
  batchQueryFn: BatchQueryPointsFn
): Promise<ColonyRoadNetwork> {
  if (sites.length === 0) return { sites: [], roads: [], interCityCount: 0 };

  let interCityRoads: RoadSegment[] = [];
  if (sites.length >= 2 && !palette.isNoSurface && !palette.isMolten) {
    const hasOcean = palette.hasLiquid && params.seaLevel > 0.001;
    const plan = buildInterCityCandidatePlan(sites, hasOcean, archStyleId);
    if (plan.allDirs.length > 0) {
      const samples = await batchQueryFn(plan.allDirs, params);
      if (samples && samples.length >= plan.allDirs.length) {
        interCityRoads = selectInterCityEdgesFromSamples(
          sites, plan.edges, samples, params, palette, resolvedRadiusM, archStyleId
        );
      }
    }
  }

  const roads: RoadSegment[] = [...interCityRoads];
  const interCityCount = interCityRoads.length;
  const maxUsable = MAX_ROAD_SEGMENTS - 1;
  const perCityCap = Math.max(
    40,
    Math.min(112, Math.floor((maxUsable - interCityCount) / Math.max(1, sites.length)))
  );

  const enrichedSites: CityPoint[] = sites.map((s, ci) => {
    const roadOffset = 1 + roads.length; // 1-based because element 0 is header
    const local = palette.isNoSurface
      ? []
      : generateLocalCityRoads(s, ci, params.planetSeed, archStyleId, resolvedRadiusM, perCityCap);
    const avail = Math.max(0, maxUsable - roads.length);
    const kept = local.slice(0, avail);
    roads.push(...kept);
    return { ...s, roadOffset, roadCount: kept.length };
  });

  return { sites: enrichedSites, roads, interCityCount };
}
