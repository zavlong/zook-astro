import { describe, expect, it } from 'vitest';
import {
  CITY_POINT_FLOATS,
  MAX_COLONY_CITIES,
  MAX_ROAD_SEGMENTS,
  ROAD_SEGMENTS_BYTE_LENGTH,
  ROAD_SEGMENT_FLOATS,
  ROAD_TYPE_ARTERIAL,
  ROAD_TYPE_CANAL,
  ROAD_TYPE_CAUSEWAY,
  ROAD_TYPE_DOMED_CORRIDOR,
  ROAD_TYPE_HIGHWAY,
  ROAD_TYPE_STREET,
  ROAD_TYPE_UNDERWATER_TUBE,
  SETTLEMENT_BUFFER_BYTE_LENGTH,
  buildInterCityCandidatePlan,
  buildPlanetRoadNetworkGpu,
  generateLocalCityRoads,
  packCityPointsStorage,
  packRoadSegmentsStorage,
  selectInterCityEdgesFromSamples,
  type CityPoint,
} from './planetCityField';
import { PLANET_TECTONIC_MODE, type PlanetParams } from './planetParams';

const BASE_PARAMS: PlanetParams = {
  spinAxis: [0, 1, 0],
  gravity: 1.0,
  seaLevel: 0.45,
  obliquity: 0.4,
  rotationBands: 3,
  eqTemp: 292,
  planetSeed: 90210,
  tectonicMode: PLANET_TECTONIC_MODE.TERRESTRIAL_PLATES,
  continentScale: 1.5,
  ridgeStrength: 0.4,
  moistureBias: 0,
  lapseRate: 40,
  craterDensity: 0.1,
  maxElevationMeters: 10000,
};

const BASE_PALETTE = {
  isNoSurface: false,
  isMolten: false,
  hasLiquid: true,
  freezingPointK: 273.15,
};

function norm(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

function makeCity(dir: [number, number, number], extra: Partial<CityPoint> = {}): CityPoint {
  const n = norm(dir[0], dir[1], dir[2]);
  return {
    dir: n,
    lat: 0,
    lon: 0,
    coreRadius: 0.006,
    suburbRadius: 0.042,
    radiusRad: 0.042,
    seed: 0.4,
    ...extra,
  };
}

describe('planetCityRoads (Step 6: Hyperlane Inter-City & Local Intra-Urban Road Graphs)', () => {
  it('links same-continent land cities via MST + loops and strictly rejects ocean crossings', () => {
    const a = makeCity([1, 0, 0]);
    const b = makeCity([0.96, 0.28, 0]);
    const c = makeCity([0.96, 0, 0.28]);
    const acrossOcean = makeCity([-0.2, 0, 0.98]);
    const cities = [a, b, c, acrossOcean];

    const plan = buildInterCityCandidatePlan(cities, true, 5);
    // Mark any sample with x < 0.7 as open ocean, land otherwise
    const samples = plan.allDirs.map((d) => ({
      elevation: d[0] < 0.7 ? 0.35 : 0.56,
      temperatureK: 296,
      moisture: 0.5,
      cloudDensity: 0.2,
    }));

    const roads = selectInterCityEdgesFromSamples(cities, plan.edges, samples, BASE_PARAMS, BASE_PALETTE, 637_100, 5);
    expect(roads.length).toBeGreaterThanOrEqual(8); // >= 2 MST edges × 4 sub-segments
    expect(roads.every((r) => r.roadType === ROAD_TYPE_HIGHWAY)).toBe(true);
    // Highway half-width on a 637,100 m planet should be ~8.5 m (17 m total, strictly within 10–20 m)
    const hwHalfM = roads[0].widthRad * 637_100;
    expect(hwHalfM).toBeCloseTo(8.5, 2);
    expect(hwHalfM * 2).toBeGreaterThanOrEqual(10);
    expect(hwHalfM * 2).toBeLessThanOrEqual(20);
    // No highway segment should ever touch the city across the ocean (x < 0.7)
    for (const seg of roads) {
      expect(seg.a[0]).toBeGreaterThan(0.75);
      expect(seg.b[0]).toBeGreaterThan(0.75);
    }
  });

  it('emits causeways between floating cities over open unfrozen ocean and rejects sea ice', () => {
    const f1 = makeCity([1, 0, 0], { isFloating: true });
    const f2 = makeCity([0.95, 0, 0.31], { isFloating: true });
    const fIce = makeCity([0.95, 0.31, 0], { isFloating: true });
    const cities = [f1, f2, fIce];

    const plan = buildInterCityCandidatePlan(cities, true, 5);
    const samples = plan.allDirs.map((d) => ({
      elevation: 0.32,
      temperatureK: d[1] > 0.1 ? 265 : 298, // northern ocean frozen!
      moisture: 0.8,
      cloudDensity: 0.3,
    }));

    const roads = selectInterCityEdgesFromSamples(cities, plan.edges, samples, BASE_PARAMS, BASE_PALETTE, 637_100, 5);
    expect(roads).toHaveLength(4); // only f1 <-> f2
    expect(roads.every((r) => r.roadType === ROAD_TYPE_CAUSEWAY)).toBe(true);
  });

  it('nudges highway interior waypoints toward lower elevation around mountain ridges', () => {
    const a = makeCity([1, 0, 0]);
    const b = makeCity([0.85, 0.526, 0]);
    const plan = buildInterCityCandidatePlan([a, b], true, 5);
    const samples = plan.allDirs.map((d) => ({
      // Mountain peak near z = 0, valley toward z > 0
      elevation: d[2] > 0.005 ? 0.52 : 0.88,
      temperatureK: 295,
      moisture: 0.4,
      cloudDensity: 0.1,
    }));

    const roads = selectInterCityEdgesFromSamples([a, b], plan.edges, samples, BASE_PARAMS, BASE_PALETTE, 637_100, 5);
    expect(roads).toHaveLength(4);
    expect(roads[1].b[2]).toBeGreaterThan(0.005); // midpoint deflected toward lower valley
  });

  it('generates 40-120 local roads per city tailored by Hivemind, Domed, Aquatic, and Standard styles', () => {
    const base = makeCity([1, 0, 0], {
      hasSpaceport: true,
      spaceportPos: norm(1, 0.025, 0),
      hasOceanPort: true,
      oceanPortPos: norm(1, -0.02, 0.02),
    });

    const std = generateLocalCityRoads(base, 0, 12345, 5, 637_100, 104);
    expect(std.length).toBeGreaterThanOrEqual(40);
    expect(std.length).toBeLessThanOrEqual(120);
    expect(std.some((s) => s.roadType === ROAD_TYPE_ARTERIAL)).toBe(true);
    expect(std.some((s) => s.roadType === ROAD_TYPE_STREET)).toBe(true);
    expect(std.some((s) => s.roadType === ROAD_TYPE_CANAL)).toBe(true);

    const hive = generateLocalCityRoads(base, 0, 12345, 0, 637_100, 104);
    expect(hive.length).toBeGreaterThanOrEqual(40);
    expect(hive.length).toBeLessThanOrEqual(120);

    const domed = generateLocalCityRoads({ ...base, isDomed: true }, 0, 12345, 5, 637_100, 104);
    expect(domed.length).toBeGreaterThanOrEqual(40);
    expect(domed.every((s) => s.roadType === ROAD_TYPE_DOMED_CORRIDOR)).toBe(true);

    const aquatic = generateLocalCityRoads({ ...base, isFloating: true }, 0, 12345, 4, 637_100, 104);
    expect(aquatic.length).toBeGreaterThanOrEqual(40);
    expect(aquatic.some((s) => s.roadType === ROAD_TYPE_CAUSEWAY)).toBe(true);
    expect(aquatic.some((s) => s.roadType === ROAD_TYPE_UNDERWATER_TUBE)).toBe(true);
  });

  it('packs SettlementBuffer header, city roadOffset/roadCount bitfield, and RoadSegment array accurately', async () => {
    const c0 = makeCity([1, 0, 0]);
    const c1 = makeCity([0.96, 0.28, 0]);
    const net = await buildPlanetRoadNetworkGpu(
      [c0, c1],
      BASE_PARAMS,
      BASE_PALETTE,
      637_100,
      5,
      async (dirs) => dirs.map(() => ({ elevation: 0.55, temperatureK: 295, moisture: 0.5, cloudDensity: 0.1 }))
    );

    expect(net.interCityCount).toBe(4);
    expect(net.sites[0].roadOffset).toBe(1 + net.interCityCount);
    expect(net.sites[0].roadCount).toBeGreaterThanOrEqual(40);
    expect(net.sites[1].roadOffset).toBe(net.sites[0].roadOffset! + net.sites[0].roadCount!);

    const buf = new Float32Array(MAX_COLONY_CITIES * CITY_POINT_FLOATS + MAX_ROAD_SEGMENTS * ROAD_SEGMENT_FLOATS);
    expect(ROAD_SEGMENTS_BYTE_LENGTH).toBe(131072);
    expect(SETTLEMENT_BUFFER_BYTE_LENGTH).toBe(135168);
    packCityPointsStorage(net.sites, buf, 0);
    const packedCount = packRoadSegmentsStorage(net.roads, net.interCityCount, 637_100, buf, MAX_COLONY_CITIES * CITY_POINT_FLOATS);
    expect(packedCount).toBe(net.roads.length);

    // Decode packed (roadOffset << 8) | roadCount from radiiAndMeta.w
    const packedMeta0 = Math.round(buf[7]);
    expect(packedMeta0 >> 8).toBe(net.sites[0].roadOffset);
    expect(packedMeta0 & 0xff).toBe(net.sites[0].roadCount);

    // Decode header at element 0 of roads[]
    const rBase = MAX_COLONY_CITIES * CITY_POINT_FLOATS;
    expect(buf[rBase + 0]).toBe(net.interCityCount);
    expect(buf[rBase + 1]).toBe(net.roads.length);
    expect(buf[rBase + 2]).toBe(637_100);
    // Element 1 holds first inter-city highway segment
    expect(buf[rBase + ROAD_SEGMENT_FLOATS + 7]).toBe(ROAD_TYPE_HIGHWAY);
  });
});
