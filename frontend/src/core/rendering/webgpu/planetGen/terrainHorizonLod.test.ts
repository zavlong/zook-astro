import { describe, expect, it } from 'vitest';
import {
  computeFrustumForwardScatterAnchor,
  evalDualOctavePbrWeightsCpu,
} from './terrainHorizonLod';

describe('terrainHorizonLod', () => {
  it('pushes First-Person scatter center forward (~1.54x ahead, ~0.46x behind)', () => {
    const R = 2000;
    const anchor = computeFrustumForwardScatterAnchor({
      cameraMode: 'first-person',
      camEastM: 100,
      camNorthM: 200,
      orbitTargetEastM: 100,
      orbitTargetNorthM: 200,
      camHeightAboveGroundM: 1.7,
      lookDirLocal: [0, 0, -1], // +north
      orbitPitchRad: 0,
      fovRad: (60 * Math.PI) / 180,
      scatterRadiusM: R,
      snapStepM: 32,
    });

    const ahead = anchor.northM + R - 200;
    const behind = 200 - (anchor.northM - R);
    expect(ahead / R).toBeGreaterThan(1.45);
    expect(behind / R).toBeGreaterThan(0.4);
    expect(anchor.eastM % 32).toBe(0);
    expect(anchor.northM % 32).toBe(0);
  });

  it('places Overview scatter window starting at/before bottom-of-lens ground hit toward horizon', () => {
    const R = 2000;
    const camAlt = 650;
    const orbitPitch = 0.48;
    const fov = (52 * Math.PI) / 180;
    const dNearGround = camAlt / Math.tan(orbitPitch + fov * 0.5);

    const anchor = computeFrustumForwardScatterAnchor({
      cameraMode: 'overview',
      camEastM: 0,
      camNorthM: 0,
      orbitTargetEastM: 0,
      orbitTargetNorthM: 1200,
      camHeightAboveGroundM: camAlt,
      lookDirLocal: [0, -Math.sin(orbitPitch), -Math.cos(orbitPitch)], // looking +north
      orbitPitchRad: orbitPitch,
      fovRad: fov,
      scatterRadiusM: R,
      snapStepM: 32,
    });

    const nearRim = anchor.northM - R;
    const farRim = anchor.northM + R;
    expect(nearRim).toBeLessThanOrEqual(dNearGround + 32);
    expect(farRim).toBeGreaterThan(3000);
    expect(anchor.northM).toBeGreaterThan(1200);
  });

  it('clamps Overview scatter anchor within 2800 m of orbit target', () => {
    const anchor = computeFrustumForwardScatterAnchor({
      cameraMode: 'overview',
      camEastM: 0,
      camNorthM: 0,
      orbitTargetEastM: 0,
      orbitTargetNorthM: 500,
      camHeightAboveGroundM: 8000,
      lookDirLocal: [1, -0.2, 0], // looking +east
      orbitPitchRad: 0.12,
      fovRad: (52 * Math.PI) / 180,
      scatterRadiusM: 2000,
      snapStepM: 32,
    });

    const distFromTarget = Math.hypot(anchor.eastM - 0, anchor.northM - 500);
    expect(distFromTarget).toBeLessThanOrEqual(2832);
  });

  it('keeps dual-octave PBR mip weights continuous from 0 m to 2800 m without dead gaps', () => {
    for (let d = 0; d <= 2800; d += 50) {
      const w = evalDualOctavePbrWeightsCpu(d);
      expect(w.fineMip).toBeGreaterThanOrEqual(0);
      expect(w.fineMip).toBeLessThanOrEqual(8);
      expect(w.macroMip).toBeGreaterThanOrEqual(0);
      expect(w.macroMip).toBeLessThanOrEqual(8);
      if (d <= 1000) {
        expect(w.anyW).toBeGreaterThan(0.9);
      }
    }
    const horizon = evalDualOctavePbrWeightsCpu(3200);
    expect(horizon.fineW).toBe(0);
    expect(horizon.macroW).toBe(0);
    expect(horizon.anyW).toBe(0);
  });
});
