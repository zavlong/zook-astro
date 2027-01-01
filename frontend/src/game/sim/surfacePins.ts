/**
 * Zook Astro: Early Space Age — Unified `SurfacePin` Placement & Suitability Engine
 *
 * Pure headless TS (zero React, zero DOM, zero Three.js).
 * Reuses `planetFieldSampler.ts` exclusively — zero duplicated terrain math.
 * One `SurfacePin` data model drives both:
 *   - Auto-Queue (Macro Overview): picks highest-suitability spot avoiding `isManual` pins.
 *   - Manual Design (Direct 3D Terrain Edit View): locks player-placed hubs/brushes (`isManual: true, locked: true`).
 */

import type { CityPoint } from '../../core/rendering/webgpu/planetGen/planetCityField';
import {
  generateLocalCityRoads,
  MAX_ROAD_SEGMENTS,
  ROAD_TYPE_ARTERIAL,
  ROAD_TYPE_DOMED_CORRIDOR,
  ROAD_TYPE_HIGHWAY,
  type RoadSegment,
} from '../../core/rendering/webgpu/planetGen/planetCityRoads';
import { compressSurfaceRadiusM } from '../../core/rendering/webgpu/planetGen/terrainFloatingOrigin';
import {
  createFieldContext,
  dirToLatLonDeg,
  generateFibonacciCapDirs,
  normalizeDir3,
  sampleContinuousPlanetField,
  type FieldContext,
} from './planetFieldSampler';
import type {
  GameState,
  SurfacePin,
  SurfacePinKind,
  SurfaceRoadKind,
  SurfaceRoadStroke,
  VoronoiCell,
  WorldBody,
} from './types';

export interface SurfacePinSpec {
  id: SurfacePinKind;
  label: string;
  shortLabel: string;
  category: 'hub' | 'brush';
  defaultRadiusRad: number;
  defaultRadiusM: number;
  baseMW: number;
  basePopCap: number;
  baseUpkeep: number;
  accentHex: string;
}

export const SURFACE_PIN_CATALOG: Record<SurfacePinKind, SurfacePinSpec> = {
  dome_core: {
    id: 'dome_core',
    label: 'Dome Core',
    shortLabel: 'Dome',
    category: 'hub',
    defaultRadiusRad: 0.022,
    defaultRadiusM: 440,
    baseMW: -8,
    basePopCap: 250_000,
    baseUpkeep: 2.0,
    accentHex: '#38bdf8',
  },
  spaceport: {
    id: 'spaceport',
    label: 'Spaceport',
    shortLabel: 'Port',
    category: 'hub',
    defaultRadiusRad: 0.026,
    defaultRadiusM: 360,
    baseMW: -14,
    basePopCap: 80_000,
    baseUpkeep: 3.5,
    accentHex: '#f5b84c',
  },
  mining_rig: {
    id: 'mining_rig',
    label: 'Mining Rig',
    shortLabel: 'Mine',
    category: 'hub',
    defaultRadiusRad: 0.02,
    defaultRadiusM: 900,
    baseMW: -12,
    basePopCap: 45_000,
    baseUpkeep: 2.2,
    accentHex: '#d99b52',
  },
  downtown_seed: {
    id: 'downtown_seed',
    label: 'Downtown Seed',
    shortLabel: 'Core',
    category: 'hub',
    defaultRadiusRad: 0.028,
    defaultRadiusM: 620,
    baseMW: -18,
    basePopCap: 600_000,
    baseUpkeep: 4.0,
    accentHex: '#e2e8f0',
  },
  suburbs_brush: {
    id: 'suburbs_brush',
    label: 'Suburbs Zone',
    shortLabel: 'Suburb',
    category: 'brush',
    defaultRadiusRad: 0.036,
    defaultRadiusM: 1100,
    baseMW: -6,
    basePopCap: 320_000,
    baseUpkeep: 1.4,
    accentHex: '#94a3b8',
  },
  agriculture_brush: {
    id: 'agriculture_brush',
    label: 'Agriculture Zone',
    shortLabel: 'Agri',
    category: 'brush',
    defaultRadiusRad: 0.04,
    defaultRadiusM: 1350,
    baseMW: -3,
    basePopCap: 60_000,
    baseUpkeep: 0.8,
    accentHex: '#4fd6a2',
  },
  solar_brush: {
    id: 'solar_brush',
    label: 'Solar Array',
    shortLabel: 'Solar',
    category: 'brush',
    defaultRadiusRad: 0.034,
    defaultRadiusM: 1150,
    baseMW: 28,
    basePopCap: 15_000,
    baseUpkeep: 0.6,
    accentHex: '#facc15',
  },
};

export const SURFACE_PIN_LIST: readonly SurfacePinSpec[] = Object.values(SURFACE_PIN_CATALOG);

export interface PinSuitabilityResult {
  score: number;
  suitable: boolean;
  reason: string;
  deltaMW: number;
  deltaPopCap: number;
  deltaUpkeep: number;
}

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function scorePinSuitability(
  dirInput: readonly [number, number, number],
  kind: SurfacePinKind,
  cell: VoronoiCell,
  body: WorldBody,
  fieldCtx?: FieldContext
): PinSuitabilityResult {
  const ctx = fieldCtx ?? createFieldContext(body, 2000);
  const s = sampleContinuousPlanetField(dirInput, ctx);
  const spec = SURFACE_PIN_CATALOG[kind];
  const hab = Math.max(0.05, cell.habitability ?? 0.25);

  let suitable = true;
  let score = 0.5;
  let reason = 'Suitable terrain';

  if (s.isWater) {
    suitable = false;
    score = 0;
    reason = 'Blocked: open water';
  } else if (kind === 'dome_core' || kind === 'spaceport' || kind === 'downtown_seed') {
    if (s.flatness < 0.22) {
      suitable = false;
      score = s.flatness * 0.5;
      reason = `Too steep (flat ${Math.round(s.flatness * 100)}%)`;
    } else {
      score = s.flatness * 0.7 + (s.isIce ? 0.05 : 0.3);
      reason = s.isIce ? 'Flat icecap foundation' : 'Firm ground';
    }
  } else if (kind === 'mining_rig') {
    score = Math.min(1, 0.35 + s.slope * 0.7 + (cell.potentials?.ore ?? 0.4) * 0.4);
    reason = s.slope > 0.14 ? 'High-grade ridge ore' : 'Standard regolith deposit';
  } else if (kind === 'agriculture_brush') {
    if (s.isIce) {
      suitable = false;
      score = 0;
      reason = 'Blocked: frozen ground';
    } else if (s.flatness < 0.20) {
      suitable = false;
      score = 0.1;
      reason = 'Too steep for fields';
    } else {
      score = Math.min(1, s.moisture * 0.5 + hab * 0.4 + s.flatness * 0.2);
      reason = s.moisture > 0.45 ? 'Irrigable fertile basin' : 'Arid — needs hydroponics';
    }
  } else if (kind === 'solar_brush') {
    if (s.flatness < 0.20) {
      suitable = false;
      score = 0.1;
      reason = 'Too rugged for arrays';
    } else {
      score = Math.min(1, s.solarFlux * 0.55 + s.flatness * 0.35 + 0.1);
      reason = `Solar flux ${s.solarFlux.toFixed(2)}×`;
    }
  } else {
    // suburbs_brush
    if (s.flatness < 0.20) {
      suitable = false;
      score = 0.1;
      reason = 'Too steep for sprawl';
    } else {
      score = Math.min(1, s.flatness * 0.65 + hab * 0.35);
      reason = 'Buildable suburban grade';
    }
  }

  const deltaMW =
    kind === 'solar_brush'
      ? Math.round(spec.baseMW * Math.max(0.25, Math.min(2.0, s.solarFlux * 0.85)))
      : spec.baseMW;
  const deltaPopCap = Math.round(spec.basePopCap * (0.65 + hab * 0.7));
  const deltaUpkeep = Math.round(spec.baseUpkeep * (1 + (1 - hab) * 0.8) * 10) / 10;

  return { score, suitable, reason, deltaMW, deltaPopCap, deltaUpkeep };
}

function makePinRecord(
  id: string,
  cellId: string,
  factionId: string,
  kind: SurfacePinKind,
  dir: [number, number, number],
  radiusRad: number,
  isManual: boolean,
  evalRes: PinSuitabilityResult
): SurfacePin {
  const localDir = normalizeDir3(dir);
  const { latDeg, lonDeg } = dirToLatLonDeg(localDir);
  return {
    id,
    cellId,
    factionId,
    kind,
    localDir,
    lat: Math.round(latDeg * 100) / 100,
    lon: Math.round(lonDeg * 100) / 100,
    radiusRad,
    isManual,
    locked: isManual,
    deltaMW: evalRes.deltaMW,
    deltaPopCap: evalRes.deltaPopCap,
    deltaUpkeep: evalRes.deltaUpkeep,
    label: SURFACE_PIN_CATALOG[kind].label,
  };
}

export function autoPlaceSurfacePin(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  kind: SurfacePinKind
): GameState {
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  if (bIdx < 0) return state;
  const body = state.bodies[bIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return state;
  const cell = body.voronoiCells[cIdx];
  const existing = cell.surfacePins ?? [];
  const spec = SURFACE_PIN_CATALOG[kind];
  const fieldCtx = createFieldContext(body, state.seed);
  const center = normalizeDir3(cell.localDir ?? cell.dir);

  const candidates = generateFibonacciCapDirs(center, 0.11, 24);
  let bestDir: [number, number, number] = center;
  let bestEval: PinSuitabilityResult | null = null;

  for (const cand of candidates) {
    // Strictly never overlap/overwrite any manually placed or locked pin
    const hitsLocked = existing.some((p) => {
      if (!p.isManual && !p.locked) return false;
      const cosMin = Math.cos(p.radiusRad + spec.defaultRadiusRad * 0.8);
      return dot3(cand, p.localDir) > cosMin;
    });
    if (hitsLocked) continue;

    // Softly discourage stacking auto-pins right on top of each other
    const overlapsAuto = existing.some((p) => {
      const cosMin = Math.cos((p.radiusRad + spec.defaultRadiusRad) * 0.55);
      return dot3(cand, p.localDir) > cosMin;
    });

    const ev = scorePinSuitability(cand, kind, cell, body, fieldCtx);
    const adjusted = ev.score - (overlapsAuto ? 0.35 : 0);
    if (!bestEval || adjusted > bestEval.score) {
      bestEval = { ...ev, score: adjusted };
      bestDir = cand;
    }
  }

  if (!bestEval) {
    // If every candidate overlapped a locked pin, nudge slightly outward
    bestDir = candidates[candidates.length - 1] ?? center;
    bestEval = scorePinSuitability(bestDir, kind, cell, body, fieldCtx);
  }

  const pinId = `pin-${state.nextEntitySeq}`;
  const pin = makePinRecord(pinId, cell.id, factionId, kind, bestDir, spec.defaultRadiusRad, false, bestEval);
  const nextCells = body.voronoiCells.map((c, i) =>
    i === cIdx ? { ...c, surfacePins: [...existing, pin] } : c
  );
  const nextBodies = state.bodies.map((b, i) =>
    i === bIdx ? { ...b, voronoiCells: nextCells } : b
  );
  return {
    ...state,
    nextEntitySeq: state.nextEntitySeq + 1,
    bodies: nextBodies,
  };
}

export function placeManualSurfacePin(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  kind: SurfacePinKind,
  localDir: readonly [number, number, number],
  radiusRad?: number
): GameState {
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  if (bIdx < 0) return state;
  const body = state.bodies[bIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return state;
  const cell = body.voronoiCells[cIdx];
  const existing = cell.surfacePins ?? [];
  const spec = SURFACE_PIN_CATALOG[kind];
  const dir = normalizeDir3(localDir);
  const ev = scorePinSuitability(dir, kind, cell, body);
  if (!ev.suitable) return state;

  const pin = makePinRecord(
    `pin-${state.nextEntitySeq}`,
    cell.id,
    factionId,
    kind,
    dir,
    radiusRad ?? spec.defaultRadiusRad,
    true,
    ev
  );
  const nextCells = body.voronoiCells.map((c, i) =>
    i === cIdx ? { ...c, surfacePins: [...existing, pin] } : c
  );
  const nextBodies = state.bodies.map((b, i) =>
    i === bIdx ? { ...b, voronoiCells: nextCells } : b
  );
  return {
    ...state,
    nextEntitySeq: state.nextEntitySeq + 1,
    bodies: nextBodies,
  };
}

export function toggleSurfacePinLock(
  state: GameState,
  bodyId: string,
  cellId: string,
  pinId: string
): GameState {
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
                      p.id === pinId ? { ...p, locked: !p.locked, isManual: p.isManual || !p.locked } : p
                    ),
                  }
            ),
          }
    ),
  };
}

export function removeSurfacePin(
  state: GameState,
  bodyId: string,
  cellId: string,
  pinId: string
): GameState {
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
                    surfacePins: (c.surfacePins ?? []).filter((p) => p.id !== pinId),
                  }
            ),
          }
    ),
  };
}

function clampPinRad(raw: number | undefined, fallbackM: number, minM: number, maxM: number, R: number): number {
  const val = raw && raw > 0 ? raw : fallbackM / R;
  return Math.max(minM / R, Math.min(maxM / R, val));
}

/** Converts all `SurfacePin`s in the provided cells into `CityPoint[]` for `TerrainViewportCanvas`. */
export function surfacePinsToCityPoints(
  body: WorldBody,
  cells: readonly VoronoiCell[],
  opts?: { resolvedRadiusM?: number }
): CityPoint[] {
  const R =
    opts?.resolvedRadiusM ??
    compressSurfaceRadiusM(Math.max(0.2, body.radiusEarth || 1.0) * 6_371_000);
  const out: CityPoint[] = [];
  for (const cell of cells) {
    const pins = cell.surfacePins ?? [];
    for (let i = 0; i < pins.length; i++) {
      const p = pins[i];
      const baseDomed = Boolean(
        cell.isIce || (cell.habitability ?? 0.25) < 0.55 || body.pressureBar < 0.35
      );
      const seed = 700 + i * 97 + cell.siteIndex * 31;
      const name = p.label ?? SURFACE_PIN_CATALOG[p.kind].label;
      const buildState: CityPoint['buildState'] = p.isDraft
        ? 'blueprint'
        : (p.constructionDaysRemaining ?? 0) > 0
          ? 'constructing'
          : 'complete';

      if (p.kind === 'dome_core') {
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: 440 / R,
          suburbRadius: 960 / R,
          radiusRad: 960 / R,
          seed,
          isDomed: true,
          buildState,
          name,
        });
      } else if (p.kind === 'spaceport') {
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: 220 / R,
          suburbRadius: 720 / R,
          radiusRad: 720 / R,
          seed,
          isDomed: baseDomed,
          hasSpaceport: true,
          spaceportPos: p.localDir,
          spaceportRadius: 360 / R,
          buildState,
          name,
        });
      } else if (p.kind === 'downtown_seed') {
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: 580 / R,
          suburbRadius: 1550 / R,
          radiusRad: 1550 / R,
          seed,
          isDomed: baseDomed,
          buildState,
          name,
        });
      } else if (p.kind === 'suburbs_brush') {
        const subR = clampPinRad(p.radiusRad, 1100, 400, 4500, R);
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: 0,
          suburbRadius: subR,
          radiusRad: subR,
          seed,
          isDomed: baseDomed,
          paintZone: 'suburb',
          buildState,
          name,
        });
      } else if (p.kind === 'agriculture_brush') {
        const rad = clampPinRad(p.radiusRad, 1350, 400, 5000, R);
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: 0,
          suburbRadius: rad,
          radiusRad: rad,
          seed,
          paintZone: 'agri',
          buildState,
          name,
        });
      } else if (p.kind === 'solar_brush') {
        const rad = clampPinRad(p.radiusRad, 1150, 400, 4500, R);
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: 0,
          suburbRadius: rad,
          radiusRad: rad,
          seed,
          paintZone: 'solar',
          buildState,
          name,
        });
      } else {
        // mining_rig
        const rad = clampPinRad(p.radiusRad, 900, 400, 4500, R);
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: 0,
          suburbRadius: rad,
          radiusRad: rad,
          seed,
          paintZone: 'mine',
          buildState,
          name,
        });
      }
    }
  }
  return out;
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

function slerpCurvePoints(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  steps: number,
  bendAmt: number
): [number, number, number][] {
  const cosT = Math.max(-1, Math.min(1, dot3(a, b)));
  const theta = Math.acos(cosT);
  if (theta < 1e-5) {
    return [[a[0], a[1], a[2]], [b[0], b[1], b[2]]];
  }
  const sinT = Math.sin(theta);
  const perp = normalizeDir3(cross3(a, b));
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const wa = Math.sin((1 - t) * theta) / sinT;
    const wb = Math.sin(t * theta) / sinT;
    const curve = Math.sin(t * Math.PI) * bendAmt * theta;
    pts.push(
      normalizeDir3([
        a[0] * wa + b[0] * wb + perp[0] * curve,
        a[1] * wa + b[1] * wb + perp[1] * curve,
        a[2] * wa + b[2] * wb + perp[2] * curve,
      ])
    );
  }
  return pts;
}

function mapSurfaceRoadKind(kind: SurfaceRoadKind) {
  if (kind === 'arterial') return ROAD_TYPE_ARTERIAL;
  if (kind === 'corridor') return ROAD_TYPE_DOMED_CORRIDOR;
  return ROAD_TYPE_HIGHWAY;
}

export function addManualSurfaceRoad(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  points: readonly [number, number, number][],
  opts?: { roadType?: SurfaceRoadKind; widthM?: number }
): GameState {
  if (points.length < 2) return state;
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  if (bIdx < 0) return state;
  const body = state.bodies[bIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return state;
  const cell = body.voronoiCells[cIdx];

  const roadType: SurfaceRoadKind =
    opts?.roadType ?? (body.pressureBar < 0.35 || cell.isIce ? 'corridor' : 'highway');
  const widthM =
    opts?.widthM ?? (roadType === 'arterial' ? 11 : roadType === 'corridor' ? 15 : 18);

  const normPts: [number, number, number][] = points.map((p) => normalizeDir3(p));
  const stroke: SurfaceRoadStroke = {
    id: `road-${state.nextEntitySeq}`,
    cellId: cell.id,
    factionId,
    points: normPts,
    roadType,
    widthM,
  };
  const existing = cell.surfaceRoads ?? [];
  const nextCells = body.voronoiCells.map((c, i) =>
    i === cIdx ? { ...c, surfaceRoads: [...existing, stroke] } : c
  );
  const nextBodies = state.bodies.map((b, i) =>
    i === bIdx ? { ...b, voronoiCells: nextCells } : b
  );
  return {
    ...state,
    nextEntitySeq: state.nextEntitySeq + 1,
    bodies: nextBodies,
  };
}

export function removeSurfaceRoad(
  state: GameState,
  bodyId: string,
  cellId: string,
  roadId: string
): GameState {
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
                    surfaceRoads: (c.surfaceRoads ?? []).filter((r) => r.id !== roadId),
                  }
            ),
          }
    ),
  };
}

export function surfaceRoadStrokeToSegments(
  stroke: {
    points: readonly [number, number, number][];
    roadType: SurfaceRoadKind;
    widthM: number;
  },
  resolvedRadiusM: number,
  maxSegments = MAX_ROAD_SEGMENTS - 1
): RoadSegment[] {
  const R = Math.max(1000, resolvedRadiusM);
  const segs: RoadSegment[] = [];
  const roadType = mapSurfaceRoadKind(stroke.roadType);
  const widthRad = stroke.widthM / R;

  for (let k = 0; k < stroke.points.length - 1; k++) {
    const a = normalizeDir3(stroke.points[k]);
    const b = normalizeDir3(stroke.points[k + 1]);
    const pts = slerpCurvePoints(a, b, 4, 0);
    for (let s = 0; s < pts.length - 1; s++) {
      if (segs.length >= maxSegments) return segs;
      segs.push({ a: pts[s], b: pts[s + 1], widthRad, roadType });
    }
  }
  return segs;
}

/**
 * Builds the 3D surface road buffer from **player-drawn** `cell.surfaceRoads`
 * (plus an optional live `previewRoad` while actively laying waypoints) and
 * compact intra-urban street grids inside placed hubs. No unasked-for auto
 * inter-city spiderweb highways are emitted.
 */
export function buildSurfacePinRoadNetwork(
  body: WorldBody,
  cell: VoronoiCell,
  citySites: readonly CityPoint[],
  resolvedRadiusM: number,
  planetSeed: number,
  previewRoad?: {
    points: readonly [number, number, number][];
    roadType: SurfaceRoadKind;
    widthM: number;
  } | null
): {
  citySites: CityPoint[];
  roadSegments: RoadSegment[];
  interCityRoadCount: number;
} {
  const R = Math.max(1000, resolvedRadiusM);
  const sites: CityPoint[] = citySites.map((s) => ({ ...s, dir: [...s.dir] as [number, number, number] }));
  const roadSegments: RoadSegment[] = [];
  const isDomedWorld = Boolean(body.pressureBar < 0.35 || cell.isIce);
  const maxUsable = MAX_ROAD_SEGMENTS - 1;

  // 1. Manually drawn player road strokes
  for (const stroke of cell.surfaceRoads ?? []) {
    const avail = maxUsable - roadSegments.length;
    if (avail <= 0) break;
    roadSegments.push(...surfaceRoadStrokeToSegments(stroke, R, avail));
  }

  // 2. Optional live preview road stretching to the cursor while actively drawing
  if (previewRoad && previewRoad.points.length >= 2) {
    const avail = maxUsable - roadSegments.length;
    if (avail > 0) {
      roadSegments.push(...surfaceRoadStrokeToSegments(previewRoad, R, avail));
    }
  }

  const interCityRoadCount = roadSegments.length;

  // 3. Compact local intra-urban street grids strictly inside hubs (never crossing open plains)
  for (let i = 0; i < sites.length; i++) {
    const site = sites[i];
    if (site.paintZone) continue;
    const avail = maxUsable - roadSegments.length;
    if (avail <= 0) break;

    const roadOffset = 1 + roadSegments.length;
    const local = generateLocalCityRoads(
      site,
      i,
      planetSeed,
      isDomedWorld ? 1 : 0,
      R,
      Math.min(32, avail)
    );
    const kept = local.slice(0, avail);
    roadSegments.push(...kept);
    site.roadOffset = roadOffset;
    site.roadCount = kept.length;
  }

  return { citySites: sites, roadSegments, interCityRoadCount };
}
