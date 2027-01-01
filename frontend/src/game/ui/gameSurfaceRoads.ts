/**
 * Zook Astro: Early Space Age — Game Surface City Sites, Continental Highways & Local Road Graphs
 *
 * Bridges Voronoi colony cells into Zook Astro's `ColonyCitySite` + `RoadSegment` pipeline:
 * - Urban metropolis tiles (`urban_research`, `data_center`) -> kind 4
 * - Industrial & spaceport tiles (`alloys`, `electronics`, `polymers`, `spaceport`) -> kind 5
 * - Rural tiles (`agriculture`, `extraction`, `deep_mining`, `energy`) -> kinds 1..3
 * - Inter-city highways connect built land cells sharing the same `landmassId`
 *   (strictly never crossing oceans or water barriers!).
 */

import type { ColonyCitySite } from '../../core/rendering/webgpu/planetGen';
import {
  generateLocalCityRoads,
  MAX_ROAD_SEGMENTS,
  ROAD_TYPE_HIGHWAY,
  type RoadSegment,
} from '../../core/rendering/webgpu/planetGen/planetCityRoads';
import type { GlobeBadgeOverride } from '../../components/stargen/surface/rendering/SurfaceGlobeCityOverlay';
import { DISTRICTS } from '../sim/catalog';
import { surfacePinsToCityPoints, surfaceRoadStrokeToSegments } from '../sim/surfacePins';
import type { DistrictType, FactionState, VoronoiCell, WorldBody } from '../sim/types';

export type SurfaceZoneKind = 0 | 1 | 2 | 3 | 4 | 5;

export function districtToSurfaceZoneKind(d: DistrictType | null): SurfaceZoneKind {
  if (d === 'agriculture') return 1;
  if (d === 'extraction' || d === 'deep_mining') return 2;
  if (d === 'energy') return 3;
  if (d === 'urban_research' || d === 'data_center' || d === 'trade_exchange' || d === 'planetary_capital') return 4;
  if (d === 'alloys' || d === 'electronics' || d === 'polymers' || d === 'spaceport' || d === 'seaport') return 5;
  return 0;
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

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

function slerpCurvePoints(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  steps: number,
  bendAmt: number
): [number, number, number][] {
  const cosT = Math.max(-1, Math.min(1, dot3(a, b)));
  const theta = Math.acos(cosT);
  if (theta < 1e-4) return [[a[0], a[1], a[2]], [b[0], b[1], b[2]]];
  const sinT = Math.sin(theta);
  const rawPerp = cross3(a, b);
  const perp = normalize3(rawPerp[0], rawPerp[1], rawPerp[2]);

  const pts: [number, number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const wa = Math.sin((1 - t) * theta) / sinT;
    const wb = Math.sin(t * theta) / sinT;
    const curve = Math.sin(t * Math.PI) * bendAmt * theta;
    pts.push(
      normalize3(
        a[0] * wa + b[0] * wb + perp[0] * curve,
        a[1] * wa + b[1] * wb + perp[1] * curve,
        a[2] * wa + b[2] * wb + perp[2] * curve
      )
    );
  }
  return pts;
}

export interface BuildGameSurfaceParams {
  body: WorldBody;
  factionById: Record<string, FactionState>;
  selectedCellId: string | null;
  queuedCellIds: ReadonlySet<string>;
  planetSeed: number;
  planetRadiusM: number;
}

export interface BuildGameSurfaceResult {
  citySites: ColonyCitySite[];
  badgeByIndex: (GlobeBadgeOverride | undefined)[];
  roadSegments: RoadSegment[];
  interCityRoadCount: number;
}

export function buildGameSurfaceCitiesAndRoads({
  body,
  factionById,
  selectedCellId,
  queuedCellIds,
  planetSeed,
  planetRadiusM,
}: BuildGameSurfaceParams): BuildGameSurfaceResult {
  if (body.isGasOrIceGiant || body.voronoiCells.length === 0) {
    return { citySites: [], badgeByIndex: [], roadSegments: [], interCityRoadCount: 0 };
  }

  const activeCells = body.voronoiCells.filter(
    (c) =>
      c.ownerFactionId ||
      c.district ||
      c.construction ||
      c.id === selectedCellId ||
      queuedCellIds.has(c.id)
  );
  const list =
    activeCells.length > 0
      ? activeCells
      : body.voronoiCells.filter((c) => !c.isOcean).slice(0, 6);

  const citySites: ColonyCitySite[] = [];
  // Discrete hub building districts only (rural/area districts never show floating pins on Planet View)
  const DISCRETE_HUB_DISTRICTS: ReadonlySet<DistrictType> = new Set([
    'spaceport',
    'urban_research',
    'data_center',
    'trade_exchange',
    'seaport',
    'planetary_capital',
    'alloys',
    'electronics',
    'polymers',
    'deep_mining',
  ]);

  const badgeByIndex: (GlobeBadgeOverride | undefined)[] = [];
  const kinds: SurfaceZoneKind[] = [];

  for (const c of list) {
    const district = c.district ?? c.construction?.item ?? undefined;
    const districtLabel = district ? DISTRICTS[district].label : undefined;
    const owner = c.ownerFactionId ? factionById[c.ownerFactionId] : null;
    const isSel = c.id === selectedCellId;
    const kind = districtToSurfaceZoneKind(c.district);

    const coreRadius =
      kind === 4 ? 0.036 : kind === 5 ? 0.028 : kind >= 1 ? 0.011 : 0.012;
    const suburbRadius =
      kind === 4 ? 0.078 : kind === 5 ? 0.06 : kind >= 1 ? 0.022 : 0.022;
    const population =
      kind === 4 ? 120_000_000 : kind === 5 ? 55_000_000 : kind >= 1 ? 5_000_000 : 1_500_000;

    citySites.push({
      dir: c.dir,
      lat: c.lat,
      lon: c.lon,
      coreRadius,
      suburbRadius,
      radiusRad: suburbRadius,
      seed: c.siteIndex + planetSeed,
      isDomed: !body.isHomeworld || body.pressureBar < 0.25,
      hasSpaceport: c.district === 'spaceport',
      spaceportPos: c.dir,
      spaceportRadius: c.district === 'spaceport' ? 0.014 : undefined,
      name: districtLabel ? `${c.name} · ${districtLabel}` : c.name,
      population,
    });
    kinds.push(kind);
    if (district && DISCRETE_HUB_DISTRICTS.has(district)) {
      badgeByIndex.push({
        district,
        colorHex: owner?.colorHex ?? '#58c4ff',
        label: districtLabel ? `${c.name} · ${districtLabel}` : c.name,
        isSelected: isSel,
        status: c.construction
          ? 'building'
          : queuedCellIds.has(c.id)
            ? 'queued'
            : 'built',
      });
    } else {
      badgeByIndex.push(undefined);
    }
  }

  // Also merge manually placed / auto-placed SurfacePins into globe citySites
  const pinCities = surfacePinsToCityPoints(body, body.voronoiCells);
  for (const pc of pinCities) {
    citySites.push(pc);
    kinds.push(0);
  }

  // 1. Inter-city continental highways (strictly same landmassId -> zero ocean crossings!)
  const builtLandCells: VoronoiCell[] = body.voronoiCells.filter(
    (c) => !c.isOcean && Boolean(c.ownerFactionId || c.district)
  );
  const roads: RoadSegment[] = [];
  const addedEdges = new Set<string>();
  const HIGHWAY_MAX_ANGLE = 0.48;
  const HIGHWAY_STEPS = 5;
  const HIGHWAY_WIDTH_RAD = 0.0022;

  for (let i = 0; i < builtLandCells.length; i++) {
    const a = builtLandCells[i];
    const candidates: Array<{ cell: VoronoiCell; ang: number }> = [];

    for (let j = 0; j < builtLandCells.length; j++) {
      if (i === j) continue;
      const b = builtLandCells[j];
      // Strictly never cross oceans, seas, or island straits
      if (a.landmassId !== b.landmassId) continue;
      const ang = Math.acos(Math.max(-1, Math.min(1, dot3(a.dir, b.dir))));
      const isNeighbor = a.neighbors.includes(b.siteIndex) || b.neighbors.includes(a.siteIndex);
      if (isNeighbor || ang <= HIGHWAY_MAX_ANGLE) {
        candidates.push({ cell: b, ang });
      }
    }

    candidates.sort((x, y) => x.ang - y.ang);
    for (const cand of candidates.slice(0, 3)) {
      const b = cand.cell;
      const key = a.siteIndex < b.siteIndex
        ? `${a.siteIndex}:${b.siteIndex}`
        : `${b.siteIndex}:${a.siteIndex}`;
      if (addedEdges.has(key)) continue;
      addedEdges.add(key);

      const bendSign = ((a.siteIndex * 31 + b.siteIndex * 17) & 1) === 0 ? 1 : -1;
      const pts = slerpCurvePoints(a.dir, b.dir, HIGHWAY_STEPS, bendSign * 0.055);
      for (let s = 0; s < pts.length - 1; s++) {
        if (roads.length >= MAX_ROAD_SEGMENTS - 1) break;
        roads.push({
          a: pts[s],
          b: pts[s + 1],
          widthRad: HIGHWAY_WIDTH_RAD,
          roadType: ROAD_TYPE_HIGHWAY,
        });
      }
    }
  }

  // Also append player-drawn manual surface roads so they show on the 3D globe too
  for (const c of body.voronoiCells) {
    for (const stroke of c.surfaceRoads ?? []) {
      const avail = MAX_ROAD_SEGMENTS - 1 - roads.length;
      if (avail <= 0) break;
      roads.push(...surfaceRoadStrokeToSegments(stroke, planetRadiusM, avail));
    }
  }

  const interCityRoadCount = roads.length;
  const maxUsable = MAX_ROAD_SEGMENTS - 1;
  const urbanCount = kinds.filter((k) => k === 4 || k === 5).length;
  const perCityCap = Math.max(
    40,
    Math.min(84, Math.floor((maxUsable - interCityRoadCount) / Math.max(1, urbanCount)))
  );

  // 2. Local intra-urban radial/ring road graphs for urbanized & industrial cities
  const isDomed = !body.isHomeworld || body.pressureBar < 0.25;
  const archStyleId = isDomed ? 1 : 0;
  for (let i = 0; i < citySites.length; i++) {
    const kind = kinds[i];
    if (kind !== 4 && kind !== 5) continue;
    const avail = maxUsable - roads.length;
    if (avail <= 0) break;

    const site = citySites[i];
    const roadOffset = 1 + roads.length; // 1-based (element 0 is buffer header)
    const local = generateLocalCityRoads(
      site,
      i,
      planetSeed,
      archStyleId,
      planetRadiusM,
      Math.min(perCityCap, avail)
    );
    const kept = local.slice(0, avail);
    roads.push(...kept);
    site.roadOffset = roadOffset;
    site.roadCount = kept.length;
  }

  return { citySites, badgeByIndex, roadSegments: roads, interCityRoadCount };
}
