import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  GSL_CLOUD_SHELL_RADII,
  buildGlobeCloudProceduralSplats,
  buildGlobeSurfaceProceduralSplats,
  generateGslGlobeWorkerData,
} from './gslGlobeWorker';

describe('gslGlobeWorker procedural 3DGS generators', () => {
  it('generates deterministic unit-sphere surface surfels oriented tangent to radial normal', () => {
    const a = buildGlobeSurfaceProceduralSplats(240, 1337, 1.0);
    const b = buildGlobeSurfaceProceduralSplats(240, 1337, 1.0);

    expect(a.centers).toEqual(b.centers);
    expect(a.scales).toEqual(b.scales);
    expect(a.quaternions).toEqual(b.quaternions);
    expect(a.opacities).toEqual(b.opacities);
    expect(a.centers.length).toBe(240 * 3);
    expect(a.quaternions.length).toBe(240 * 4);

    const q = new THREE.Quaternion();
    const localZ = new THREE.Vector3();
    const localX = new THREE.Vector3();
    const normal = new THREE.Vector3();

    for (let i = 0; i < 240; i++) {
      normal.set(a.centers[i * 3], a.centers[i * 3 + 1], a.centers[i * 3 + 2]);
      expect(normal.length()).toBeCloseTo(1.0, 4);

      q.set(
        a.quaternions[i * 4],
        a.quaternions[i * 4 + 1],
        a.quaternions[i * 4 + 2],
        a.quaternions[i * 4 + 3]
      );
      expect(q.length()).toBeCloseTo(1.0, 4);

      // Local Z axis must align with outward sphere normal; local X must lie in tangent plane.
      localZ.set(0, 0, 1).applyQuaternion(q);
      localX.set(1, 0, 0).applyQuaternion(q);
      expect(localZ.dot(normal)).toBeGreaterThan(0.999);
      expect(Math.abs(localX.dot(normal))).toBeLessThan(1e-4);

      // Thin pancake disc: tangent scales > normal thickness, opacity = 1.0.
      const sx = a.scales[i * 3];
      const sy = a.scales[i * 3 + 1];
      const sz = a.scales[i * 3 + 2];
      expect(sx).toBeGreaterThan(sz * 4);
      expect(sy).toBeGreaterThan(sz * 4);
      expect(a.opacities[i]).toBe(1.0);
    }
  });

  it('generates 3 stratified Fibonacci volumetric cloud shells with zonal anisotropy', () => {
    const data = generateGslGlobeWorkerData({ kind: 'clouds', count: 300, seed: 42, radius: 1.0 });
    expect(data.centers.length).toBe(300 * 3);
    expect(data.scales.length).toBe(300 * 3);
    expect(data.quaternions.length).toBe(300 * 4);
    expect(data.opacities.length).toBe(300);

    const minR = Math.min(...GSL_CLOUD_SHELL_RADII) - 0.005;
    const maxR = Math.max(...GSL_CLOUD_SHELL_RADII) + 0.005;
    let zonalLongerCount = 0;

    for (let i = 0; i < 300; i++) {
      const r = Math.hypot(data.centers[i * 3], data.centers[i * 3 + 1], data.centers[i * 3 + 2]);
      expect(r).toBeGreaterThanOrEqual(minR);
      expect(r).toBeLessThanOrEqual(maxR);

      const sx = data.scales[i * 3];
      const sy = data.scales[i * 3 + 1];
      const sz = data.scales[i * 3 + 2];
      expect(sx).toBeGreaterThan(sz);
      expect(sy).toBeGreaterThan(sz);
      if (sx > sy) zonalLongerCount++;
      expect(data.opacities[i]).toBeCloseTo(0.85, 5);
    }

    // Majority of trade-wind/cirrus cloud ellipsoids should be zonally elongated (sx > sy).
    expect(zonalLongerCount).toBeGreaterThan(240);

    // Deterministic output for identical seed.
    const dup = buildGlobeCloudProceduralSplats(300, 42, 1.0);
    expect(dup.centers).toEqual(data.centers);
  });
});
