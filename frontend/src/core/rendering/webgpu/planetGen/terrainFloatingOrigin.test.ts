import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PATCH_GRID_N,
  DEFAULT_PATCH_OUTER_SPAN_M,
  TERRAIN_ELEVATION_SCALE_M,
  advanceAndRecenterTangentFrame,
  buildLookAtMatrix,
  buildPerspectiveMatrix,
  computeSunDirLocal,
  createTangentFrameFromLatLon,
  createTerrainPatchMesh,
  elevationToGroundMeters,
  invertMat4,
  multiplyMat4,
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

  it('matches Stage 3 elevation-to-meters parity contract', () => {
    expect(elevationToGroundMeters(0.25, 0.5, true, false)).toBe(0);
    expect(elevationToGroundMeters(0.5, 0.5, true, false)).toBe(0);
    expect(elevationToGroundMeters(1.0, 0.5, true, false)).toBeCloseTo(TERRAIN_ELEVATION_SCALE_M, 5);
    expect(elevationToGroundMeters(0.75, 0.5, true, false)).toBeCloseTo(TERRAIN_ELEVATION_SCALE_M * 0.5, 5);
    expect(elevationToGroundMeters(0.8, 0.5, false, true)).toBe(0);
  });

  it('builds a watertight cubic-warped patch mesh and valid WebGPU [0, 1] matrices', () => {
    const mesh = createTerrainPatchMesh(DEFAULT_PATCH_GRID_N);
    expect(mesh.vertexCount).toBe((DEFAULT_PATCH_GRID_N + 1) * (DEFAULT_PATCH_GRID_N + 1));
    expect(mesh.indexCount).toBe(DEFAULT_PATCH_GRID_N * DEFAULT_PATCH_GRID_N * 6);
    expect(mesh.vertices[0]).toBeCloseTo(-DEFAULT_PATCH_OUTER_SPAN_M, 1);
    expect(mesh.vertices[mesh.vertices.length - 1]).toBeCloseTo(DEFAULT_PATCH_OUTER_SPAN_M, 1);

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
});
