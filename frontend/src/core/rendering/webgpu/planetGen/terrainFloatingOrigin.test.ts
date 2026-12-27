import { describe, expect, it } from 'vitest';
import {
  TREE_VERTEX_STRIDE,
  createProceduralTreeLod1Mesh,
  createProceduralTreeMesh,
} from './terrainTreeMesh';
import {
  CENTER_HEIGHT_SIDE,
  DEFAULT_PATCH_GRID_N,
  DEFAULT_PATCH_OUTER_SPAN_M,
  DEFAULT_SNAP_THRESHOLD_M,
  MIN_COMPRESSED_SURFACE_RADIUS_M,
  SDF_PROBE_FLOAT_COUNT,
  SDF_PROBE_GRID_SIDE,
  advanceAndRecenterTangentFrame,
  applySdfWallPushOut,
  buildLookAtMatrix,
  buildPerspectiveMatrix,
  buildReverseZInfinitePerspectiveMatrix,
  clampEyeUnderCeiling,
  compressSurfaceRadiusM,
  computeAnchorMetricMod,
  computeAtmoFogDistanceScale,
  computeLocalPressureBar,
  computeLocalSkyOpacity,
  computePlanetCameraState,
  computePlanetCellOrigin,
  computeSunDirLocal,
  computeTerrainReliefBounds,
  createClipmapRingBounds,
  createTangentFrameFromLatLon,
  createTerrainPatchMesh,
  elevationToGroundMeters,
  elevationToSignedMeters,
  invertMat4,
  isBoxInsideFrustum,
  multiplyMat4,
  parallelTransportTangentBasis,
  parseSdfProbeReadback,
  sampleCenterHeightBilinear,
  sampleSdfFloorPatchBilinear,
  stepDampedVelocity,
  stepSmoothGroundFloor,
  tangentFrameToLatLonDeg,
} from './terrainFloatingOrigin';

function dot(a: readonly number[], b: readonly number[]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function len(a: readonly number[]): number {
  return Math.hypot(a[0], a[1], a[2]);
}

describe('Stage 5 floating-origin tangent frame & terrain patch mesh', () => {
  it('maintains orthonormal tangent bases across equator, poles, and antimeridian', () => {
    const coords = [
      [0, 0],
      [12.5, 42],
      [-45, -179.5],
      [89.5, 110],
      [-89.5, -25],
    ];
    for (const [lat, lon] of coords) {
      const f = createTangentFrameFromLatLon(lat, lon);
      expect(len(f.up)).toBeCloseTo(1, 6);
      expect(len(f.east)).toBeCloseTo(1, 6);
      expect(len(f.north)).toBeCloseTo(1, 6);
      expect(dot(f.up, f.east)).toBeCloseTo(0, 6);
      expect(dot(f.up, f.north)).toBeCloseTo(0, 6);
      expect(dot(f.east, f.north)).toBeCloseTo(0, 6);

      const rt = tangentFrameToLatLonDeg(f, 6_371_000);
      expect(rt.lat).toBeCloseTo(lat, 3);
      expect(rt.lon).toBeCloseTo(lon, 3);
    }
  });

  it('re-centers anchorDir on 64 m snap thresholds over a 10 km walk without jitter or drift', () => {
    const radiusM = 6_371_000;
    let frame = createTangentFrameFromLatLon(0, 0);
    let recenterCount = 0;

    for (let i = 0; i < 500; i++) {
      const step = advanceAndRecenterTangentFrame(frame, 20, 0, radiusM, 64);
      frame = step.frame;
      if (step.recentered) recenterCount += 1;
      expect(Math.hypot(frame.camOffsetEastM, frame.camOffsetNorthM)).toBeLessThan(64);
      expect(len(frame.anchorDir)).toBeCloseTo(1, 6);
      expect(dot(frame.east, frame.up)).toBeCloseTo(0, 6);
    }

    expect(recenterCount).toBeGreaterThan(100);
    const ll = tangentFrameToLatLonDeg(frame, radiusM);
    // 10 km east on Earth equator ≈ 0.0899° longitude
    expect(ll.lat).toBeCloseTo(0, 4);
    expect(ll.lon).toBeCloseTo((10_000 / radiusM) * (180 / Math.PI), 4);
  });

  it('applies upper-tail power elevation scaling so average 1g planets reach ~10 km peaks and low-g worlds reach 25–42 km', () => {
    expect(elevationToGroundMeters(0.25, 0.5, true, false)).toBe(0);
    expect(elevationToGroundMeters(0.5, 0.5, true, false)).toBe(0);
    expect(elevationToGroundMeters(1.0, 0.5, true, false, 10500)).toBeCloseTo(10500, 3);
    expect(elevationToGroundMeters(1.0, 0.0, false, false, 25000)).toBeCloseTo(25000, 3);
    expect(elevationToGroundMeters(1.0, 0.0, false, false, 40000)).toBeCloseTo(40000, 3);

    // Gentle plains stay modest while real mountain peaks (altNorm ≈ 0.82) hit ~9+ km on average 1g planets
    expect(elevationToGroundMeters(0.25, 0.0, false, false, 10500)).toBeLessThan(1200);
    expect(elevationToGroundMeters(0.82, 0.0, false, false, 10500)).toBeGreaterThan(8500);
    expect(elevationToGroundMeters(0.30, 0.0, false, false, 25000)).toBeCloseTo(1140, 2);
    expect(elevationToGroundMeters(0.85, 0.0, false, false, 25000)).toBeGreaterThan(20000);
    // Gentle C² coastal shelf on liquid worlds: altNorm = 0.05 stays under 100 m
    const beachH = elevationToGroundMeters(0.525, 0.5, true, false, 10500);
    expect(beachH).toBeGreaterThan(0);
    expect(beachH).toBeLessThan(100);

    // Strictly monotonic with smooth bounded second differences across 50 uniform steps
    const steps = 50;
    const samples: number[] = [];
    for (let i = 0; i <= steps; i++) {
      samples.push(elevationToGroundMeters(0.5 + (i / steps) * 0.5, 0.5, true, false, 10500));
    }
    for (let i = 1; i <= steps; i++) {
      expect(samples[i]).toBeGreaterThan(samples[i - 1]);
    }
    for (let i = 1; i < steps; i++) {
      const d2 = Math.abs(samples[i + 1] - 2 * samples[i] + samples[i - 1]);
      expect(d2).toBeLessThan(125);
    }

    expect(elevationToGroundMeters(0.8, 0.5, false, true)).toBe(0);
    // Signed field elevation: positive land, 0 shoreline, relief-scaled negative bathymetry
    expect(elevationToSignedMeters(0.5, 0.5, true, false, 10500)).toBe(0);
    expect(elevationToSignedMeters(0.75, 0.5, true, false, 10500)).toBeCloseTo(
      elevationToGroundMeters(0.75, 0.5, true, false, 10500),
      5
    );
    const shallowBed = elevationToSignedMeters(0.45, 0.5, true, false, 10500);
    const deepBed = elevationToSignedMeters(0.0, 0.5, true, false, 10500);
    expect(shallowBed).toBeLessThan(0);
    expect(deepBed).toBeCloseTo(-10500, 3);
    expect(deepBed).toBeLessThan(shallowBed);
    expect(elevationToSignedMeters(0.3, 0.5, false, true)).toBe(0);
  });

  it('scales atmospheric fog distances monotonically from thin Mars-like air to dense Venusian skies', () => {
    expect(computeAtmoFogDistanceScale(0)).toBe(0);
    expect(computeAtmoFogDistanceScale(0.002)).toBe(0);
    const thin = computeAtmoFogDistanceScale(0.05);
    const earth = computeAtmoFogDistanceScale(1.0);
    const thick = computeAtmoFogDistanceScale(6.0);
    const venus = computeAtmoFogDistanceScale(60.0);
    expect(thin).toBeGreaterThan(earth);
    expect(earth).toBeGreaterThan(thick);
    expect(thick).toBeGreaterThan(venus);
    expect(venus).toBeLessThan(0.1);
    const venusBounds = computeTerrainReliefBounds(10500, DEFAULT_PATCH_OUTER_SPAN_M, 60.0);
    const earthBounds = computeTerrainReliefBounds(10500, DEFAULT_PATCH_OUTER_SPAN_M, 1.0);
    expect(venusBounds.fogMaxDistFpM).toBeLessThan(earthBounds.fogMaxDistFpM * 0.15);
  });

  it('scales clipmap ring bounds, skirts, far planes, and frustum culling to reliefScale', () => {
    const earthBounds = computeTerrainReliefBounds(10500);
    const marsBounds = computeTerrainReliefBounds(30000);
    expect(marsBounds.reliefScale).toBeGreaterThan(2.5);
    expect(marsBounds.maxHeightM).toBeGreaterThan(35000);
    expect(marsBounds.skirtDropM).toBeGreaterThan(earthBounds.skirtDropM);
    expect(marsBounds.overviewFarM).toBeGreaterThanOrEqual(earthBounds.overviewFarM);
    expect(marsBounds.maxOrbitDistM).toBeGreaterThan(earthBounds.maxOrbitDistM);

    const rings = createClipmapRingBounds([500, 2000, 10000], 35000);
    expect(rings).toHaveLength(3);
    expect(rings[2].max[1]).toBe(computeTerrainReliefBounds(35000).maxHeightM);
    expect(rings[2].min[1]).toBeLessThan(-10000);

    // 40 km tall peak ahead of camera stays inside frustum; behind-camera box culls
    const proj = buildPerspectiveMatrix((52 * Math.PI) / 180, 16 / 9, 0.5, 320000);
    const view = buildLookAtMatrix([0, 0, 0], [0, 0, -1], [0, 1, 0]);
    const vp = multiplyMat4(proj, view);
    expect(isBoxInsideFrustum([-5000, 0, -80000], [5000, 40000, -70000], vp)).toBe(true);
    expect(isBoxInsideFrustum([-5000, 0, 5000], [5000, 40000, 15000], vp)).toBe(false);
  });

  it('tracks cumulative worldOriginEastM/worldOriginNorthM across anchor snaps', () => {
    let frame = createTangentFrameFromLatLon(0, 0);
    expect(frame.worldOriginEastM).toBe(0);
    expect(frame.worldOriginNorthM).toBe(0);
    for (let i = 0; i < 10; i++) {
      frame = advanceAndRecenterTangentFrame(frame, 10, -4, 6_371_000, 16).frame;
    }
    expect(frame.worldOriginEastM + frame.camOffsetEastM).toBeCloseTo(100, 4);
    expect(frame.worldOriginNorthM + frame.camOffsetNorthM).toBeCloseTo(-40, 4);
  });

  it('compresses close-up planetary surface radius 10:1 with a safe moon curvature floor', () => {
    expect(compressSurfaceRadiusM(6_371_000)).toBe(637_100);
    expect(compressSurfaceRadiusM(1_000_000)).toBe(MIN_COMPRESSED_SURFACE_RADIUS_M);
    expect(compressSurfaceRadiusM(300_000)).toBe(MIN_COMPRESSED_SURFACE_RADIUS_M);
  });

  it('builds valid unit-height LOD0 and ultra-light LOD1 procedural tree meshes with matching layout', () => {
    const validateMesh = (tree: ReturnType<typeof createProceduralTreeMesh>) => {
      const floatsPerVert = TREE_VERTEX_STRIDE / 4;
      expect(tree.vertexCount).toBeGreaterThan(10);
      expect(tree.indexCount).toBeGreaterThan(10);
      expect(tree.indexCount % 3).toBe(0);
      for (let i = 0; i < tree.indexCount; i++) {
        expect(tree.indices[i]).toBeLessThan(tree.vertexCount);
      }
      let hasTrunk = false;
      let hasCanopy = false;
      for (let v = 0; v < tree.vertexCount; v++) {
        const base = v * floatsPerVert;
        const y = tree.vertices[base + 1];
        const nLen = Math.hypot(tree.vertices[base + 3], tree.vertices[base + 4], tree.vertices[base + 5]);
        const part = tree.vertices[base + 6];
        expect(y).toBeGreaterThanOrEqual(-1e-5);
        expect(y).toBeLessThanOrEqual(1.00001);
        expect(nLen).toBeCloseTo(1, 4);
        if (part === 0) hasTrunk = true;
        if (part === 1) hasCanopy = true;
      }
      expect(hasTrunk).toBe(true);
      expect(hasCanopy).toBe(true);
    };
    const lod0 = createProceduralTreeMesh();
    const lod1 = createProceduralTreeLod1Mesh();
    validateMesh(lod0);
    validateMesh(lod1);
    expect(lod1.indexCount).toBeLessThan(lod0.indexCount / 4);
  });

  it('builds a watertight C∞ radial disc patch mesh with ~4 m near spacing and valid WebGPU [0, 1] matrices', () => {
    const mesh = createTerrainPatchMesh(DEFAULT_PATCH_GRID_N);
    expect(mesh.vertexCount).toBe((DEFAULT_PATCH_GRID_N + 1) * (DEFAULT_PATCH_GRID_N + 1));
    expect(mesh.indexCount).toBe(DEFAULT_PATCH_GRID_N * DEFAULT_PATCH_GRID_N * 6);
    // Circular outer rim radius equals DEFAULT_PATCH_OUTER_SPAN_M everywhere
    expect(Math.hypot(mesh.vertices[0], mesh.vertices[1])).toBeCloseTo(DEFAULT_PATCH_OUTER_SPAN_M, 1);
    const lastBase = mesh.vertices.length - 2;
    expect(Math.hypot(mesh.vertices[lastBase], mesh.vertices[lastBase + 1])).toBeCloseTo(
      DEFAULT_PATCH_OUTER_SPAN_M,
      1
    );
    const stride = DEFAULT_PATCH_GRID_N + 1;
    const edgeMidIdx = Math.floor(DEFAULT_PATCH_GRID_N / 2) * stride * 2;
    expect(mesh.vertices[edgeMidIdx]).toBeCloseTo(-DEFAULT_PATCH_OUTER_SPAN_M, 1);

    expect(mesh.centerGridCoords.length).toBe(CENTER_HEIGHT_SIDE);
    const midIdx = Math.floor(CENTER_HEIGHT_SIDE / 2);
    const innerCellSpacing = mesh.centerGridCoords[midIdx + 1] - mesh.centerGridCoords[midIdx];
    expect(innerCellSpacing).toBeLessThan(5.0);
    expect(mesh.centerGridCoords[CENTER_HEIGHT_SIDE - 1]).toBeGreaterThan(DEFAULT_SNAP_THRESHOLD_M);
    expect(mesh.centerGridCoords[0]).toBeLessThan(-DEFAULT_SNAP_THRESHOLD_M);

    // Confirm isotropic spacing far from origin along X=0 (no needle slivers)
    const izFar = Math.round(DEFAULT_PATCH_GRID_N * 0.9); // tz = 0.8
    const ixCenter = Math.floor(DEFAULT_PATCH_GRID_N / 2); // tx = 0.0
    const farDx = Math.abs(
      mesh.vertices[(izFar * stride + ixCenter + 1) * 2] -
        mesh.vertices[(izFar * stride + ixCenter) * 2]
    );
    expect(farDx).toBeGreaterThan(200.0);

    // Outer perimeter ring (0 / n) shares exact rim XZ with its inner neighbor (1 / n-1) for vertical skirts
    expect(mesh.vertices[0]).toBeCloseTo(mesh.vertices[(stride + 1) * 2], 4);
    expect(mesh.vertices[1]).toBeCloseTo(mesh.vertices[(stride + 1) * 2 + 1], 4);

    const proj = buildPerspectiveMatrix((52 * Math.PI) / 180, 16 / 9, 0.5, 220000);
    const view = buildLookAtMatrix([0, 0, 0], [0, 0, -1], [0, 1, 0]);
    const vp = multiplyMat4(proj, view);
    const inv = invertMat4(vp);
    const id = multiplyMat4(vp, inv);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        expect(id[c * 4 + r]).toBeCloseTo(r === c ? 1 : 0, 4);
      }
    }

    const sunNoon = computeSunDirLocal(90);
    expect(sunNoon[1]).toBeGreaterThan(0.7);
  });

  it('bilinearly interpolates linear center height planes and clamps safely at bounds', () => {
    const coords = new Float32Array([-20, -10, 0, 10, 20]);
    const side = coords.length;
    const heights = new Float32Array(side * side);
    for (let iz = 0; iz < side; iz++) {
      for (let ix = 0; ix < side; ix++) {
        heights[iz * side + ix] = 100 + coords[ix] * 1.5 - coords[iz] * 0.75;
      }
    }

    expect(sampleCenterHeightBilinear(heights, coords, 0, 0)).toBeCloseTo(100, 5);
    expect(sampleCenterHeightBilinear(heights, coords, 4.5, -12.5)).toBeCloseTo(100 + 4.5 * 1.5 + 12.5 * 0.75, 5);
    expect(sampleCenterHeightBilinear(heights, coords, -999, 999)).toBeCloseTo(100 + -20 * 1.5 - 20 * 0.75, 5);
  });

  it('keeps anchor metric mod cleanly in [0, periodM) across large radii and negative axes', () => {
    const mod = computeAnchorMetricMod([-0.57735, 0.57735, -0.57735], 12_742_000, 1024);
    for (const v of mod) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1024);
    }
    const modBig = computeAnchorMetricMod([-0.123456, 0.876543, -0.465123], 30_000_000, 1024);
    for (const v of modBig) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1024);
    }
  });

  it('computes exact planet-space integer cell origins and sub-mm agreement across neighboring tiles', () => {
    const radii = [240_000, 6_371_000, 30_000_000];
    const dirs: Array<[number, number, number]> = [
      [0.577350269, 0.577350269, 0.577350269],
      [-0.577350269, -0.577350269, 0.577350269],
      [-0.123456789, 0.87654321, -0.465123456],
    ];
    for (const R of radii) {
      for (const d of dirs) {
        const l = Math.hypot(d[0], d[1], d[2]);
        const unit: [number, number, number] = [d[0] / l, d[1] / l, d[2] / l];
        const origin = computePlanetCellOrigin(unit, R);
        for (let i = 0; i < 3; i++) {
          expect(Number.isInteger(origin.cell[i])).toBe(true);
          expect(origin.frac[i]).toBeGreaterThanOrEqual(0);
          expect(origin.frac[i]).toBeLessThan(1);
          expect(origin.cell[i] + origin.frac[i]).toBeCloseTo(unit[i] * R, 6);
        }
      }
    }

    // Mirror WGSL splitPlanetCell in TS and confirm two anchors 64 m apart agree to sub-mm across shifts 0..11
    const splitCell = (
      anchorCell: [number, number, number],
      anchorFrac: [number, number, number],
      localOffset: [number, number, number],
      shift: number
    ) => {
      const cell: [number, number, number] = [0, 0, 0];
      const frac: [number, number, number] = [0, 0, 0];
      const scale = 1 << shift;
      const mask = scale - 1;
      for (let i = 0; i < 3; i++) {
        const locFloor = Math.floor(localOffset[i]);
        const locFrac = localOffset[i] - locFloor;
        const sumFrac = Math.fround(anchorFrac[i]) + Math.fround(locFrac);
        const carry = Math.floor(sumFrac);
        const mCell = anchorCell[i] + locFloor + carry;
        const mFrac = sumFrac - carry;
        cell[i] = mCell >> shift;
        frac[i] = ((mCell & mask) + mFrac) / scale;
      }
      return { cell, frac };
    };

    const R = 6_371_000;
    const frameA = createTangentFrameFromLatLon(12.5, 42.0);
    const frameB = advanceAndRecenterTangentFrame(frameA, 64, 0, R, 16).frame;
    const origA = computePlanetCellOrigin(frameA.anchorDir, R);
    const origB = computePlanetCellOrigin(frameB.anchorDir, R);
    const offsetA: [number, number, number] = [
      frameA.east[0] * 32,
      frameA.east[1] * 32,
      frameA.east[2] * 32,
    ];
    const targetF64: [number, number, number] = [
      origA.planetPosF64[0] + offsetA[0],
      origA.planetPosF64[1] + offsetA[1],
      origA.planetPosF64[2] + offsetA[2],
    ];
    const offsetB: [number, number, number] = [
      targetF64[0] - origB.planetPosF64[0],
      targetF64[1] - origB.planetPosF64[1],
      targetF64[2] - origB.planetPosF64[2],
    ];
    for (let shift = 0; shift <= 11; shift++) {
      const a = splitCell(origA.cell, origA.frac, offsetA, shift);
      const b = splitCell(origB.cell, origB.frac, offsetB, shift);
      const scale = 1 << shift;
      for (let i = 0; i < 3; i++) {
        const diffM = ((a.cell[i] - b.cell[i]) + (a.frac[i] - b.frac[i])) * scale;
        expect(Math.abs(diffM)).toBeLessThan(1e-4);
      }
    }
  });

  it('subtracts camera origin in f64 before casting tileRelCam to f32 in overview and first-person', () => {
    const R = 30_000_000;
    const frame = advanceAndRecenterTangentFrame(
      createTangentFrameFromLatLon(34.2, -118.4),
      7.25,
      -5.5,
      R,
      64
    ).frame;

    const ov = computePlanetCameraState(frame, R, 120, 'overview', 0.65, 0.56, 7500, 0, 0, 1.7);
    const cp = Math.cos(0.56);
    const sp = Math.sin(0.56);
    const expOvE = frame.camOffsetEastM - Math.sin(0.65) * cp * 7500;
    const expOvN = frame.camOffsetNorthM - Math.cos(0.65) * cp * 7500;
    const expOvUp = 120 + sp * 7500;
    expect(ov.tileRelCam[0]).toBeCloseTo(-expOvE, 3);
    expect(ov.tileRelCam[1]).toBeCloseTo(-expOvUp, 3);
    expect(ov.tileRelCam[2]).toBeCloseTo(expOvN, 3);

    const fp = computePlanetCameraState(frame, R, 120, 'first-person', 0, 0, 0, 0.3, -0.05, 1.7);
    expect(fp.tileRelCam[0]).toBeCloseTo(-frame.camOffsetEastM, 4);
    expect(fp.tileRelCam[1]).toBeCloseTo(-(120 + 1.7), 4);
    expect(fp.tileRelCam[2]).toBeCloseTo(frame.camOffsetNorthM, 4);
    expect(len(fp.camPosPlanetF64)).toBeCloseTo(R + 121.7, 2);
  });

  it('builds a valid Reverse-Z infinite-far perspective matrix and parallel-transports smoothly across the pole', () => {
    const near = 0.25;
    const revProj = buildReverseZInfinitePerspectiveMatrix((52 * Math.PI) / 180, 16 / 9, near);
    const view = buildLookAtMatrix([0, 0, 0], [0, 0, -1], [0, 1, 0]);
    const vp = multiplyMat4(revProj, view);
    const inv = invertMat4(vp);
    const id = multiplyMat4(vp, inv);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        expect(id[c * 4 + r]).toBeCloseTo(r === c ? 1 : 0, 4);
      }
    }

    const projectZ = (vz: number) => {
      const zc = vp[10] * vz + vp[14];
      const wc = vp[11] * vz + vp[15];
      return zc / wc;
    };
    expect(projectZ(-near)).toBeCloseTo(1.0, 5);
    expect(projectZ(-100000)).toBeCloseTo(near / 100000, 7);
    expect(projectZ(-100000)).toBeGreaterThan(0);

    // 40 km tall peak at 200 km ahead stays inside Reverse-Z infinite frustum; behind camera culls
    expect(isBoxInsideFrustum([-5000, 0, -205000], [5000, 40000, -195000], vp)).toBe(true);
    expect(isBoxInsideFrustum([-5000, 0, 5000], [5000, 40000, 15000], vp)).toBe(false);

    // Parallel-transport cleanly across the North Pole without 180° gimbal flip
    const b0 = parallelTransportTangentBasis([0, 1, 0], [1, 0, 0], [0.002, 0.999998, 0]);
    const b1 = parallelTransportTangentBasis(b0.up, b0.east, [-0.002, 0.999998, 0]);
    expect(dot(b0.east, b1.east)).toBeGreaterThan(0.999);
    expect(len(b1.north)).toBeCloseTo(1, 6);
    expect(dot(b1.up, b1.east)).toBeCloseTo(0, 6);
    expect(dot(b1.up, b1.north)).toBeCloseTo(0, 6);
  });

  it('computes barometric local pressure and couples fog visibility to altitude', () => {
    expect(computeLocalPressureBar(1.0, 0, 1.0, true)).toBeCloseTo(1.0, 6);
    expect(computeLocalPressureBar(1.0, 8400, 1.0, true)).toBeCloseTo(1 / Math.E, 5);
    expect(computeLocalPressureBar(0, 2000, 1.0, false)).toBe(0);

    // Dry basin (-4 km) increases local pressure; liquid ocean clamps at sea level (0 m)
    expect(computeLocalPressureBar(1.0, -4000, 1.0, false)).toBeGreaterThan(1.4);
    expect(computeLocalPressureBar(1.0, -4000, 1.0, true)).toBeCloseTo(1.0, 6);

    // Higher peak (10 km, ~0.30 bar) yields noticeably longer fog visibility than sea level (1.0 bar)
    const seaBounds = computeTerrainReliefBounds(10500, DEFAULT_PATCH_OUTER_SPAN_M, computeLocalPressureBar(1.0, 0, 1.0, true));
    const peakBounds = computeTerrainReliefBounds(10500, DEFAULT_PATCH_OUTER_SPAN_M, computeLocalPressureBar(1.0, 10000, 1.0, true));
    expect(peakBounds.fogMaxDistFpM).toBeGreaterThan(seaBounds.fogMaxDistFpM * 1.2);

    // Local-pressure sky opacity darkens monotonically with altitude toward starry space
    expect(computeLocalSkyOpacity(0, false)).toBe(0);
    expect(computeLocalSkyOpacity(1.0, false)).toBeGreaterThan(0.85);
    expect(computeLocalSkyOpacity(computeLocalPressureBar(1.0, 10000, 1.0, true), false)).toBeLessThan(0.70);
    expect(computeLocalSkyOpacity(computeLocalPressureBar(1.0, 28000, 1.0, true), false)).toBeLessThan(0.30);
    expect(computeLocalSkyOpacity(0.01, false)).toBeLessThan(computeLocalSkyOpacity(0.1, false));
    expect(computeLocalSkyOpacity(0.1, false)).toBeLessThan(computeLocalSkyOpacity(0.3, false));
    expect(computeLocalSkyOpacity(0.3, false)).toBeLessThan(computeLocalSkyOpacity(1.0, false));
    expect(computeLocalSkyOpacity(1.0, false)).toBeLessThan(computeLocalSkyOpacity(10.0, false));
  });

  it('smooths First-Person velocity monotonically and frame-rate-independently', () => {
    // 1 step of 0.1s vs 10 steps of 0.01s must produce the exact same velocity
    const oneStep = stepDampedVelocity(0, 0, 10, -5, 0.1, 12);
    let ve = 0;
    let vn = 0;
    let prevMag = 0;
    for (let i = 0; i < 10; i++) {
      [ve, vn] = stepDampedVelocity(ve, vn, 10, -5, 0.01, 12);
      const mag = Math.hypot(ve, vn);
      expect(mag).toBeGreaterThan(prevMag);
      prevMag = mag;
    }
    expect(ve).toBeCloseTo(oneStep[0], 6);
    expect(vn).toBeCloseTo(oneStep[1], 6);

    // Smooth deceleration back toward zero
    const [de, dn] = stepDampedVelocity(ve, vn, 0, 0, 0.1, 12);
    expect(Math.hypot(de, dn)).toBeLessThan(Math.hypot(ve, vn));
    expect(Math.hypot(de, dn)).toBeGreaterThan(0);
  });

  it('smooths First-Person ground floor with uphill anti-clip clamping', () => {
    // Gentle slope rises smoothly and frame-rate-independently
    const oneStep = stepSmoothGroundFloor(0, 0.5, 0.1, 1.7, 16);
    let f = 0;
    for (let i = 0; i < 10; i++) {
      f = stepSmoothGroundFloor(f, 0.5, 0.01, 1.7, 16);
    }
    expect(f).toBeCloseTo(oneStep, 6);
    expect(f).toBeGreaterThan(0);
    expect(f).toBeLessThan(0.5);

    // Steep sudden uphill cliff clamps so eye never clips deeply below terrain
    const cliffClamped = stepSmoothGroundFloor(0, 5.0, 0.016, 1.7, 16);
    expect(cliffClamped).toBeGreaterThanOrEqual(5.0 - Math.max(0.35, 1.7 * 0.35) - 1e-6);

    // Downhill settles smoothly without snapping immediately
    const downhill = stepSmoothGroundFloor(5.0, 0.0, 0.016, 1.7, 16);
    expect(downhill).toBeLessThan(5.0);
    expect(downhill).toBeGreaterThan(3.0);
  });

  it('samples widened 25×25 center height window smoothly across ±24 m', () => {
    expect(CENTER_HEIGHT_SIDE).toBe(25);
    const coords = new Float32Array(CENTER_HEIGHT_SIDE);
    for (let i = 0; i < CENTER_HEIGHT_SIDE; i++) coords[i] = (i - 12) * 2.0;
    const heights = new Float32Array(CENTER_HEIGHT_SIDE * CENTER_HEIGHT_SIDE);
    for (let iz = 0; iz < CENTER_HEIGHT_SIDE; iz++) {
      for (let ix = 0; ix < CENTER_HEIGHT_SIDE; ix++) {
        // Linear ramp h = 0.25 * east - 0.15 * north + 10
        heights[iz * CENTER_HEIGHT_SIDE + ix] = 10 + 0.25 * coords[ix] - 0.15 * coords[iz];
      }
    }
    expect(sampleCenterHeightBilinear(heights, coords, -20.5, 15.25)).toBeCloseTo(
      10 + 0.25 * -20.5 - 0.15 * 15.25,
      5
    );
    expect(sampleCenterHeightBilinear(heights, coords, 23.0, -23.0)).toBeCloseTo(
      10 + 0.25 * 23.0 - 0.15 * -23.0,
      5
    );
  });

  it('parses 36-float 3D SDF probe readback and bilinearly samples cave-safe 5×5 floor patch', () => {
    expect(SDF_PROBE_GRID_SIDE).toBe(5);
    expect(SDF_PROBE_FLOAT_COUNT).toBe(36);

    const raw = new Float32Array(SDF_PROBE_FLOAT_COUNT);
    // Linear cave floor ramp: h(e, n) = 142.0 + 0.4 * e - 0.25 * n at [-4, -2, 0, +2, +4]
    for (let iz = 0; iz < 5; iz++) {
      const nM = (iz - 2) * 2.0;
      for (let ix = 0; ix < 5; ix++) {
        const eM = (ix - 2) * 2.0;
        raw[iz * 5 + ix] = 142.0 + 0.4 * eM - 0.25 * nM;
      }
    }
    raw[25] = 142.0; // centerFloorAltM
    raw[26] = 145.2; // ceilingAltM (cave arch 3.2 m above floor)
    raw[27] = 0.65;  // camSdfDistM
    raw[28] = 0.82;  // caveMask
    raw[29] = 0.6;   // wallNx (unnormalized intentionally)
    raw[30] = 0.0;   // wallNy
    raw[31] = 0.8;   // wallNz (+Z = south -> outward normal points east + south)
    raw[32] = 0.20;  // pushOutM

    const parsed = parseSdfProbeReadback(raw);
    expect(parsed.floorPatch25.length).toBe(25);
    expect(parsed.centerFloorAltM).toBeCloseTo(142.0, 5);
    expect(parsed.ceilingAltM).toBeCloseTo(145.2, 5);
    expect(parsed.camSdfDistM).toBeCloseTo(0.65, 5);
    expect(parsed.caveMask).toBeCloseTo(0.82, 5);
    expect(len(parsed.wallNormal)).toBeCloseTo(1.0, 5);
    expect(parsed.wallNormal[0]).toBeCloseTo(0.6, 5);
    expect(parsed.wallNormal[2]).toBeCloseTo(0.8, 5);
    expect(parsed.pushOutM).toBeCloseTo(0.20, 5);

    // Exact bilinear interpolation inside [-4, +4] m and safe boundary clamping
    expect(sampleSdfFloorPatchBilinear(parsed.floorPatch25, 0, 0)).toBeCloseTo(142.0, 4);
    expect(sampleSdfFloorPatchBilinear(parsed.floorPatch25, 1.5, -2.5)).toBeCloseTo(
      142.0 + 0.4 * 1.5 - 0.25 * -2.5,
      4
    );
    expect(sampleSdfFloorPatchBilinear(parsed.floorPatch25, -12.0, 18.0)).toBeCloseTo(
      142.0 + 0.4 * -4.0 - 0.25 * 4.0,
      4
    );

    // Sanitizes NaN/Infinity values cleanly
    const corrupt = new Float32Array(36);
    corrupt.fill(Number.NaN);
    corrupt[25] = 55.0;
    const safe = parseSdfProbeReadback(corrupt);
    expect(safe.centerFloorAltM).toBe(55.0);
    expect(safe.floorPatch25[12]).toBe(55.0);
    expect(safe.ceilingAltM).toBeGreaterThan(1e5);
    expect(safe.caveMask).toBe(0);
    expect(safe.wallNormal).toEqual([0, 1, 0]);
  });

  it('clamps First-Person eye height cleanly under cave ceilings and rock arches', () => {
    // Open sky: preserves target eye height exactly
    expect(clampEyeUnderCeiling(120, 1.7, 1e6, 0.45)).toBeCloseTo(1.7, 5);
    expect(clampEyeUnderCeiling(120, 1.7, 130, 0.45)).toBeCloseTo(1.7, 5);

    // Low arch / cave ceiling: crouches smoothly with exact headroom margin
    expect(clampEyeUnderCeiling(120, 1.7, 121.6, 0.45)).toBeCloseTo(1.15, 5);
    expect(clampEyeUnderCeiling(120, 1.7, 121.0, 0.45)).toBeCloseTo(0.55, 5);

    // Very tight crawlspace: stays strictly between floor and ceiling
    const tightEye = clampEyeUnderCeiling(120, 1.7, 120.5, 0.45);
    expect(tightEye).toBeGreaterThan(0);
    expect(tightEye).toBeLessThan(0.5);

    // Invalid/below-feet ceiling sentinel is ignored safely
    expect(clampEyeUnderCeiling(120, 1.7, 0, 0.45)).toBeCloseTo(1.7, 5);
    expect(clampEyeUnderCeiling(120, 1.7, Number.NaN, 0.45)).toBeCloseTo(1.7, 5);
  });

  it('resolves 3D SDF wall push-out collision and slides smoothly along walls without floor jitter', () => {
    // No collision when clear of walls
    const clear = applySdfWallPushOut(5, 3, 2.5, [1, 0, 0], 0, 0.85);
    expect(clear.collided).toBe(false);
    expect(clear.velE).toBe(5);
    expect(clear.velN).toBe(3);
    expect(clear.pushE).toBe(0);
    expect(clear.pushN).toBe(0);

    // Wall to the North (-Z in render frame): outward normal points South (+Z => [0, 0, +1])
    // Walking NE (+4 east, +6 north) into the north wall cancels northward component, slides east, pushes south
    const hitNorthWall = applySdfWallPushOut(4, 6, 0.55, [0, 0, 1], 0.30, 0.85);
    expect(hitNorthWall.collided).toBe(true);
    expect(hitNorthWall.velE).toBeCloseTo(4, 5);
    expect(hitNorthWall.velN).toBeCloseTo(0, 5);
    expect(hitNorthWall.pushE).toBeCloseTo(0, 5);
    expect(hitNorthWall.pushN).toBeCloseTo(-0.30, 5);

    // Moving AWAY from the north wall (walking south, velN = -5) keeps velocity intact while still pushing clear
    const leaveWall = applySdfWallPushOut(2, -5, 0.60, [0, 0, 1], 0.25, 0.85);
    expect(leaveWall.collided).toBe(true);
    expect(leaveWall.velE).toBeCloseTo(2, 5);
    expect(leaveWall.velN).toBeCloseTo(-5, 5);
    expect(leaveWall.pushN).toBeCloseTo(-0.25, 5);

    // Diagonal cliff wall (outward normal pointing SE in render frame: +X=east, +Z=south)
    const diagN: [number, number, number] = [Math.SQRT1_2, 0.1, Math.SQRT1_2];
    const hitDiag = applySdfWallPushOut(-4, 4, 0.45, diagN, 0, 0.85);
    expect(hitDiag.collided).toBe(true);
    expect(hitDiag.pushE).toBeGreaterThan(0);
    expect(hitDiag.pushN).toBeLessThan(0);
    // Outward push magnitude equals minClearanceM - camSdfDistM = 0.40 m
    expect(Math.hypot(hitDiag.pushE, hitDiag.pushN)).toBeCloseTo(0.40, 5);
    // Remaining velocity has zero inward component
    expect(hitDiag.velE * Math.SQRT1_2 + hitDiag.velN * -Math.SQRT1_2).toBeGreaterThanOrEqual(-1e-6);

    // Flat floor/ceiling normal ([0, ±1, 0]) never causes bogus lateral shove
    const flatFloor = applySdfWallPushOut(5, 5, 0.2, [0, 1, 0], 0.5, 0.85);
    expect(flatFloor.collided).toBe(false);
    expect(flatFloor.pushE).toBe(0);
    expect(flatFloor.pushN).toBe(0);
  });

  it('guarantees zero-jitter convergence for stepDampedVelocity and stepSmoothGroundFloor across tiny and zero dt', () => {
    // Zero and non-finite dt are exact no-ops
    expect(stepDampedVelocity(3.5, -2.2, 10, 10, 0)).toEqual([3.5, -2.2]);
    expect(stepDampedVelocity(3.5, -2.2, 10, 10, Number.NaN)).toEqual([3.5, -2.2]);
    expect(stepSmoothGroundFloor(42.5, 50.0, 0, 1.7)).toBe(42.5);
    expect(stepSmoothGroundFloor(42.5, 50.0, Number.NaN, 1.7)).toBe(42.5);

    // Steady flat floor produces zero oscillation/jitter over 60 frames
    let floor = 100.0;
    for (let i = 0; i < 60; i++) {
      floor = stepSmoothGroundFloor(floor, 100.0, 1 / 60, 1.7, 16.0);
      expect(floor).toBe(100.0);
    }

    // Converging to a new floor altitude stays monotonic without overshoot
    let f = 100.0;
    let prev = f;
    for (let i = 0; i < 120; i++) {
      f = stepSmoothGroundFloor(f, 102.0, 1 / 60, 1.7, 16.0);
      expect(f).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(f).toBeLessThanOrEqual(102.0 + 1e-9);
      prev = f;
    }
    expect(f).toBeCloseTo(102.0, 4);
  });
});
