/**
 * Zook Astro — Floating-Origin f64 Precision & Pixel-Diameter LOD Unit Tests
 */

import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SKY_SPHERE_RADIUS,
  OrreryOriginStore,
  classifyBodyLOD,
  computeCameraRelativeF64,
  computePixelDiameter,
  projectToSkySphereF64,
  type BodyLODClassification,
  type CameraRelativeResult,
  type Vec3F64,
} from './orreryFloatingOrigin';

describe('orreryFloatingOrigin f64 math', () => {
  it('preserves 1e-3 relative offset precision at 1e6 world coordinates (unlike f32)', () => {
    const cameraPos: Vec3F64 = { x: 1_000_000, y: -1_000_000, z: 1_000_000 };
    const bodyPos: Vec3F64 = {
      x: 1_000_000 + 0.001,
      y: -1_000_000 - 0.002,
      z: 1_000_000 + 0.003,
    };

    const rel = computeCameraRelativeF64(bodyPos, cameraPos);
    expect(rel.dx).toBeCloseTo(0.001, 10);
    expect(rel.dy).toBeCloseTo(-0.002, 10);
    expect(rel.dz).toBeCloseTo(0.003, 10);
    expect(rel.distance).toBeCloseTo(Math.hypot(0.001, -0.002, 0.003), 10);

    // Contrast: f32 loses the 1e-3 offset entirely at 1e6 magnitude
    const f32Diff = Math.fround(bodyPos.x) - Math.fround(cameraPos.x);
    expect(f32Diff).toBe(0);

    // Supports zero-allocation output reuse
    const scratch: CameraRelativeResult = { dx: 0, dy: 0, dz: 0, distance: 0 };
    const ret = computeCameraRelativeF64(bodyPos, cameraPos, scratch);
    expect(ret).toBe(scratch);
    expect(scratch.dx).toBeCloseTo(0.001, 10);
  });

  it('projects distant bodies onto the Pass 1 sky sphere with exact unit direction * skyRadius', () => {
    const cam: Vec3F64 = { x: 1_000_000, y: 250_000, z: -500_000 };
    const body: Vec3F64 = { x: 1_000_000 + 300, y: 250_000 + 400, z: -500_000 };
    const out: Vec3F64 = { x: 0, y: 0, z: 0 };

    const projected = projectToSkySphereF64(body, cam, DEFAULT_SKY_SPHERE_RADIUS, out);
    expect(projected).toBe(out);
    expect(projected.x).toBeCloseTo(DEFAULT_SKY_SPHERE_RADIUS * 0.6, 10);
    expect(projected.y).toBeCloseTo(DEFAULT_SKY_SPHERE_RADIUS * 0.8, 10);
    expect(projected.z).toBeCloseTo(0, 10);
    expect(Math.hypot(projected.x, projected.y, projected.z)).toBeCloseTo(
      DEFAULT_SKY_SPHERE_RADIUS,
      10
    );

    // Guards degenerate zero distance without NaN
    const zeroProj = projectToSkySphereF64(cam, cam, 400);
    expect(zeroProj).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('computes exact pixelDiameter and guards distanceToCamera <= 1e-12', () => {
    const radius = 0.5;
    const distance = 100;
    const fovDeg = 46;
    const viewportHeight = 1080;
    const expected =
      ((2 * radius) / (distance * Math.tan(((fovDeg * Math.PI) / 180) / 2))) * viewportHeight;

    expect(computePixelDiameter(radius, distance, fovDeg, viewportHeight)).toBeCloseTo(
      expected,
      12
    );

    // Guard against zero / negative / tiny distance
    const zeroDistPx = computePixelDiameter(radius, 0, fovDeg, viewportHeight);
    expect(Number.isFinite(zeroDistPx)).toBe(true);
    expect(zeroDistPx).toBeGreaterThan(1e12);

    const negDistPx = computePixelDiameter(radius, -5, fovDeg, viewportHeight);
    expect(negDistPx).toBe(zeroDistPx);

    // Degenerate zero inputs
    expect(computePixelDiameter(0, 100, fovDeg, viewportHeight)).toBe(0);
    expect(computePixelDiameter(radius, 100, fovDeg, 0)).toBe(0);
  });
});

describe('classifyBodyLOD boundaries', () => {
  it('classifies < 4 px as sky-sprite only', () => {
    for (const px of [-1, 0, 1.5, 3.999]) {
      const lod = classifyBodyLOD(px);
      expect(lod).toEqual({
        tier: 'sky-sprite',
        spriteAlpha: 1,
        meshOpacity: 0,
        simplified: true,
        renderMesh: false,
        enableAtmosphere: false,
        enableRings: false,
        enableDetailTextures: false,
      });
    }
  });

  it('classifies 4 px – 12 px as smoothstep crossfade (boundaries 4, 8, 12)', () => {
    const at4 = classifyBodyLOD(4);
    expect(at4).toEqual({
      tier: 'crossfade',
      spriteAlpha: 1,
      meshOpacity: 0,
      simplified: true,
      renderMesh: true,
      enableAtmosphere: false,
      enableRings: false,
      enableDetailTextures: false,
    });

    const at8 = classifyBodyLOD(8);
    expect(at8.tier).toBe('crossfade');
    expect(at8.spriteAlpha).toBeCloseTo(0.5, 12);
    expect(at8.meshOpacity).toBeCloseTo(0.5, 12);
    expect(at8.simplified).toBe(true);
    expect(at8.renderMesh).toBe(true);
    expect(at8.enableAtmosphere).toBe(false);
    expect(at8.enableRings).toBe(false);
    expect(at8.enableDetailTextures).toBe(false);

    // Quarter-way (6 px): t = smoothstep(0.25) = 0.0625 * 2.5 = 0.15625
    const at6 = classifyBodyLOD(6);
    expect(at6.meshOpacity).toBeCloseTo(0.15625, 12);
    expect(at6.spriteAlpha).toBeCloseTo(1 - 0.15625, 12);

    const at12 = classifyBodyLOD(12);
    expect(at12).toEqual({
      tier: 'crossfade',
      spriteAlpha: 0,
      meshOpacity: 1,
      simplified: true,
      renderMesh: true,
      enableAtmosphere: false,
      enableRings: false,
      enableDetailTextures: false,
    });
  });

  it('classifies > 12 px as full-3d with rings (>=12), atmosphere (>=16), textures (>=44)', () => {
    const at12_1 = classifyBodyLOD(12.1);
    expect(at12_1).toEqual({
      tier: 'full-3d',
      spriteAlpha: 0,
      meshOpacity: 1,
      simplified: false,
      renderMesh: true,
      enableAtmosphere: false,
      enableRings: true,
      enableDetailTextures: false,
    });

    const at15_9 = classifyBodyLOD(15.99);
    expect(at15_9.enableAtmosphere).toBe(false);
    expect(at15_9.enableRings).toBe(true);
    expect(at15_9.enableDetailTextures).toBe(false);

    const at16 = classifyBodyLOD(16);
    expect(at16).toEqual({
      tier: 'full-3d',
      spriteAlpha: 0,
      meshOpacity: 1,
      simplified: false,
      renderMesh: true,
      enableAtmosphere: true,
      enableRings: true,
      enableDetailTextures: false,
    });

    const at43_9 = classifyBodyLOD(43.99);
    expect(at43_9.enableAtmosphere).toBe(true);
    expect(at43_9.enableDetailTextures).toBe(false);

    const at44 = classifyBodyLOD(44);
    expect(at44).toEqual({
      tier: 'full-3d',
      spriteAlpha: 0,
      meshOpacity: 1,
      simplified: false,
      renderMesh: true,
      enableAtmosphere: true,
      enableRings: true,
      enableDetailTextures: true,
    });

    // Supports zero-allocation out reuse
    const scratch: BodyLODClassification = classifyBodyLOD(0);
    const reused = classifyBodyLOD(64, scratch);
    expect(reused).toBe(scratch);
    expect(scratch.tier).toBe('full-3d');
    expect(scratch.enableDetailTextures).toBe(true);
  });
});

describe('OrreryOriginStore', () => {
  it('stores reusable f64 body positions and camera-relative offsets', () => {
    const store = new OrreryOriginStore(8, 400);
    store.setCameraWorldPos(1_000_000, 0, 0);
    const ref1 = store.setBodyWorldPos('p:0:1', 1_000_000.0025, 0, -0.005);
    const ref2 = store.setBodyWorldPos('p:0:1', 1_000_000.005, 0, 0.0025);
    expect(ref2).toBe(ref1);

    const rel = store.getCameraRelative('p:0:1');
    expect(rel).not.toBeNull();
    expect(rel!.dx).toBeCloseTo(0.005, 10);
    expect(rel!.dz).toBeCloseTo(0.0025, 10);
    expect(store.getCameraRelative('missing')).toBeNull();
  });

  it('manages reusable sky-billboard slots in O(1) with swap-remove and alpha<=0 eviction', () => {
    const store = new OrreryOriginStore(4, 400);
    const idxA = store.upsertSkySlot('s:0', 400, 0, 0, 1, 0.9, 0.7, 14, 1, 1);
    const idxB = store.upsertSkySlot('p:0:0', 0, 400, 0, 0.4, 0.7, 1, 4, 0.8, 0);
    expect(idxA).toBe(0);
    expect(idxB).toBe(1);
    expect(store.activeSkySlotCount).toBe(2);

    // Updating an existing key reuses its slot index in place
    expect(store.upsertSkySlot('s:0', 0, 0, 400, 1, 1, 1, 16, 0.9, 1)).toBe(0);
    expect(store.skySlots[0].z).toBe(400);
    expect(store.activeSkySlotCount).toBe(2);

    // Alpha <= 0 removes the slot and compacts active slots
    expect(store.upsertSkySlot('s:0', 0, 0, 400, 1, 1, 1, 16, 0, 1)).toBe(-1);
    expect(store.activeSkySlotCount).toBe(1);
    expect(store.skySlots[0].key).toBe('p:0:0');

    // Reset clears active count without dropping preallocated pool
    store.resetSkySlots();
    expect(store.activeSkySlotCount).toBe(0);
    expect(store.skySlots.length).toBe(4);
  });
});
