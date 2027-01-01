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

  it('generates silky 5-deck volumetric cloud shells (1.009..1.032 Rp) with low opacity (0.08..0.17) and curl-sheared filaments', () => {
    expect(GSL_CLOUD_SHELL_RADII).toEqual([1.009, 1.014, 1.019, 1.025, 1.032]);

    const count = 500;
    const data = generateGslGlobeWorkerData({ kind: 'clouds', count, seed: 42, radius: 1.0 });
    expect(data.centers.length).toBe(count * 3);
    expect(data.scales.length).toBe(count * 3);
    expect(data.quaternions.length).toBe(count * 4);
    expect(data.opacities.length).toBe(count);

    const shellCounts = [0, 0, 0, 0, 0];
    const shellAspectSums = [0, 0, 0, 0, 0];
    const shellOpacitySums = [0, 0, 0, 0, 0];
    const q = new THREE.Quaternion();
    const localZ = new THREE.Vector3();
    const radial = new THREE.Vector3();
    let zonalLongerCount = 0;

    for (let i = 0; i < count; i++) {
      const shellIdx = i % 5;
      const expectedR = GSL_CLOUD_SHELL_RADII[shellIdx];
      const cx = data.centers[i * 3];
      const cy = data.centers[i * 3 + 1];
      const cz = data.centers[i * 3 + 2];
      const r = Math.hypot(cx, cy, cz);

      // Each puff stays tightly inside its own altitude deck (no inter-shell bleed).
      expect(Math.abs(r - expectedR)).toBeLessThanOrEqual(0.0014);
      shellCounts[shellIdx]++;

      q.set(
        data.quaternions[i * 4],
        data.quaternions[i * 4 + 1],
        data.quaternions[i * 4 + 2],
        data.quaternions[i * 4 + 3]
      );
      expect(q.length()).toBeCloseTo(1.0, 4);

      radial.set(cx / r, cy / r, cz / r);
      localZ.set(0, 0, 1).applyQuaternion(q);
      expect(localZ.dot(radial)).toBeGreaterThan(0.999);

      const sx = data.scales[i * 3];
      const sy = data.scales[i * 3 + 1];
      const sz = data.scales[i * 3 + 2];
      expect(sx).toBeGreaterThan(sz * 2);
      expect(sy).toBeGreaterThan(sz * 1.5);
      if (sx > sy) zonalLongerCount++;
      shellAspectSums[shellIdx] += sx / Math.max(1e-6, sy);

      // Silky low per-splat opacity in [0.08, 0.17].
      const alpha = data.opacities[i];
      expect(alpha).toBeGreaterThanOrEqual(0.08 - 1e-5);
      expect(alpha).toBeLessThanOrEqual(0.17 + 1e-5);
      shellOpacitySums[shellIdx] += alpha;
    }

    // All 5 decks evenly populated (100 puffs per deck).
    expect(shellCounts).toEqual([100, 100, 100, 100, 100]);

    // Vast majority of trade-wind/cyclone/cirrus filaments are elongated along flow.
    expect(zonalLongerCount).toBeGreaterThan(460);

    // Upper cirrus veils (shell 4) have noticeably higher stretch anisotropy and lower opacity than low cumulus (shell 0).
    const lowCumulusAspect = shellAspectSums[0] / shellCounts[0];
    const upperCirrusAspect = shellAspectSums[4] / shellCounts[4];
    expect(upperCirrusAspect).toBeGreaterThan(lowCumulusAspect * 2.2);

    const lowDeckAlpha = shellOpacitySums[0] / shellCounts[0];
    const topDeckAlpha = shellOpacitySums[4] / shellCounts[4];
    expect(lowDeckAlpha).toBeCloseTo(0.17, 4);
    expect(topDeckAlpha).toBeCloseTo(0.08, 4);

    // High-density scaling shrinks individual puffs smoothly for silky 450k orbital weather systems.
    const med = buildGlobeCloudProceduralSplats(80_000, 42, 1.0);
    const maxSilky = buildGlobeCloudProceduralSplats(450_000, 42, 1.0);
    expect(maxSilky.centers.length).toBe(450_000 * 3);
    let medAvgScale = 0;
    let maxAvgScale = 0;
    for (let i = 0; i < 1000; i++) {
      medAvgScale += med.scales[i * 3];
      maxAvgScale += maxSilky.scales[i * 3];
    }
    expect(maxAvgScale).toBeLessThan(medAvgScale * 0.55);

    // Deterministic output for identical seed.
    const dup = buildGlobeCloudProceduralSplats(count, 42, 1.0);
    expect(dup.centers).toEqual(data.centers);
    expect(dup.scales).toEqual(data.scales);
    expect(dup.quaternions).toEqual(data.quaternions);
  });
});
