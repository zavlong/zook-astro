import { describe, expect, it, vi } from 'vitest';

vi.mock('./terrainCloudField.wgsl?raw', () => ({ default: '' }));

import terrainSkyDomeWgsl from './terrainSkyDome.wgsl?raw';
import terrainVolumetricCloudsWgsl from './terrainVolumetricClouds.wgsl?raw';
import { EARTH_LIKE_PLANET_PARAMS } from './planetParams';
import {
  buildLookAtMatrix,
  buildReverseZInfinitePerspectiveMatrix,
  multiplyMat4,
} from './terrainFloatingOrigin';
import {
  CLOUD_UNIFORM_BYTE_LENGTH,
  computeCloudShellBoundsCpu,
  createCanvasCloudState,
  destroyCanvasCloudState,
  encodeCloudPasses,
  intersectCloudSlabCpu,
  reconstructReverseZRayDistanceCpu,
  resolveCloudQualityConfig,
  type CloudPassFrameInputs,
  type SharedCloudResources,
} from './terrainCloudPipeline';

describe('Stage 5 volumetric cloud shell intersection (below, inside, above)', () => {
  const R = 637_100;
  const hBase = 1800;
  const hTop = 4800;

  it('intersects accurately from below cloud base looking up and at oblique angles', () => {
    const camAlt = 50;
    const tileRelCam: [number, number, number] = [0, -camAlt, 0];

    // Straight up: exact entry at hBase - camAlt, exit at hTop - camAlt
    const up = intersectCloudSlabCpu(camAlt, [0, 1, 0], tileRelCam, R, hBase, hTop);
    expect(up.count).toBe(1);
    expect(up.t0Near).toBeCloseTo(hBase - camAlt, 3);
    expect(up.t0Far).toBeCloseTo(hTop - camAlt, 3);

    // 30° elevation angle: chord is longer than vertical thickness and strictly positive
    const elev = Math.PI / 6;
    const oblique = intersectCloudSlabCpu(
      camAlt,
      [Math.cos(elev), Math.sin(elev), 0],
      tileRelCam,
      R,
      hBase,
      hTop
    );
    expect(oblique.count).toBe(1);
    expect(oblique.t0Near).toBeGreaterThan(hBase - camAlt);
    expect(oblique.t0Far - oblique.t0Near).toBeGreaterThan(hTop - hBase);

    // Straight down from below cloud base with ocean occlusion -> zero cloud intervals
    const down = intersectCloudSlabCpu(camAlt, [0, -1, 0], tileRelCam, R, hBase, hTop, 1e9, true);
    expect(down.count).toBe(0);
  });

  it('intersects accurately when flying INSIDE the cloud slab (looking up, horizontally, and down)', () => {
    const camAlt = 3000;
    const tileRelCam: [number, number, number] = [0, -camAlt, 0];

    // Looking straight up: starts at t=0, exits at hTop - camAlt = 1800 m
    const up = intersectCloudSlabCpu(camAlt, [0, 1, 0], tileRelCam, R, hBase, hTop);
    expect(up.count).toBe(1);
    expect(up.t0Near).toBe(0);
    expect(up.t0Far).toBeCloseTo(hTop - camAlt, 3);

    // Looking horizontally: starts at t=0 and marches to curved outer shell exit
    const horiz = intersectCloudSlabCpu(camAlt, [1, 0, 0], tileRelCam, R, hBase, hTop);
    expect(horiz.count).toBe(1);
    expect(horiz.t0Near).toBe(0);
    const expectedHoriz = Math.sqrt((hTop - camAlt) * (2 * R + camAlt + hTop));
    expect(horiz.t0Far).toBeCloseTo(expectedHoriz, 1);

    // Looking straight down with ocean occlusion: exits cloud base at camAlt - hBase = 1200 m
    const down = intersectCloudSlabCpu(camAlt, [0, -1, 0], tileRelCam, R, hBase, hTop, 1e9, true);
    expect(down.count).toBe(1);
    expect(down.t0Near).toBe(0);
    expect(down.t0Far).toBeCloseTo(camAlt - hBase, 3);

    // Looking slightly downward grazing under cloud base without hitting planet yields 2 intervals
    const sinTheta = -0.075;
    const cosTheta = Math.sqrt(1 - sinTheta * sinTheta);
    const graze = intersectCloudSlabCpu(
      camAlt,
      [cosTheta, sinTheta, 0],
      tileRelCam,
      R,
      hBase,
      hTop,
      1e9,
      false
    );
    expect(graze.count).toBe(2);
    expect(graze.t0Near).toBe(0);
    expect(graze.t0Far).toBeLessThan(graze.t1Near);
    expect(graze.t1Near).toBeLessThan(graze.t1Far);
  });

  it('intersects accurately from ABOVE cloud top (Overview / tall peaks) including 1- and 2-interval cases', () => {
    const camAlt = 12000;
    const tileRelCam: [number, number, number] = [0, -camAlt, 0];

    // Straight up from above cloud deck -> misses cloud shell completely
    const up = intersectCloudSlabCpu(camAlt, [0, 1, 0], tileRelCam, R, hBase, hTop);
    expect(up.count).toBe(0);

    // Straight down onto cloud deck (ocean occluded at 12000 m): enters at 7200 m, exits at 10200 m
    const down = intersectCloudSlabCpu(camAlt, [0, -1, 0], tileRelCam, R, hBase, hTop, 1e9, true);
    expect(down.count).toBe(1);
    expect(down.t0Near).toBeCloseTo(camAlt - hTop, 3);
    expect(down.t0Far).toBeCloseTo(camAlt - hBase, 3);

    // Grazing chord that skims outer top shell without touching inner base -> single chord interval
    const rCam = R + camAlt;
    const rMid = R + 0.5 * (hBase + hTop);
    const sinSkim = -Math.sqrt(1 - (rMid / rCam) * (rMid / rCam));
    const cosSkim = Math.sqrt(1 - sinSkim * sinSkim);
    const skim = intersectCloudSlabCpu(
      camAlt,
      [cosSkim, sinSkim, 0],
      tileRelCam,
      R,
      hBase,
      hTop,
      1e9,
      true
    );
    expect(skim.count).toBe(1);
    expect(skim.t0Near).toBeGreaterThan(0);
    expect(skim.t0Far).toBeGreaterThan(skim.t0Near);

    // Steep-enough limb graze piercing base sphere while missing ocean sphere -> 2 intervals
    const rBelowBase = R + 600;
    const sinTwo = -Math.sqrt(1 - (rBelowBase / rCam) * (rBelowBase / rCam));
    const cosTwo = Math.sqrt(1 - sinTwo * sinTwo);
    const twoSlab = intersectCloudSlabCpu(
      camAlt,
      [cosTwo, sinTwo, 0],
      tileRelCam,
      R,
      hBase,
      hTop,
      1e9,
      true
    );
    expect(twoSlab.count).toBe(2);
    expect(twoSlab.t0Near).toBeGreaterThan(0);
    expect(twoSlab.t0Far).toBeLessThan(twoSlab.t1Near);
    expect(twoSlab.t1Far).toBeGreaterThan(twoSlab.t1Near);
  });

  it('clamps cloud intervals to scene depth (mountain piercing) and stays cancellation-free at 60,000 km radius', () => {
    // Overview camera at 12 km looking straight down at a 6 km mountain peak (depth = 6000 m < cloud top entry 7200 m)
    const peakOccluded = intersectCloudSlabCpu(12000, [0, -1, 0], [0, -12000, 0], R, hBase, hTop, 6000, false);
    expect(peakOccluded.count).toBe(0);

    // Mountain flank at 3300 m altitude (depth = 8700 m, halfway through cloud slab 7200..10200 m)
    const flankClamped = intersectCloudSlabCpu(12000, [0, -1, 0], [0, -12000, 0], R, hBase, hTop, 8700, false);
    expect(flankClamped.count).toBe(1);
    expect(flankClamped.t0Near).toBeCloseTo(7200, 3);
    expect(flankClamped.t0Far).toBeCloseTo(8700, 3);

    // Giant super-Jupiter radius (60,000,000 m), camera 1 meter below cloud base: zero catastrophic cancellation
    const giantR = 60_000_000;
    const nearBase = intersectCloudSlabCpu(1799, [0, 1, 0], [0, -1799, 0], giantR, 1800, 4800);
    expect(nearBase.count).toBe(1);
    expect(nearBase.t0Near).toBeCloseTo(1.0, 4);
    expect(nearBase.t0Far).toBeCloseTo(3001.0, 3);
  });
});

describe('Stage 5 Reverse-Z depth reconstruction', () => {
  it('reconstructs exact center and off-axis linear distances from Reverse-Z depth32float', () => {
    const nearM = 0.5;
    const proj = buildReverseZInfinitePerspectiveMatrix((52 * Math.PI) / 180, 16 / 9, nearM);
    const view = buildLookAtMatrix([0, 0, 0], [0, 0, -1], [0, 1, 0]);
    const vp = multiplyMat4(proj, view);

    // Sky clear depth 0.0 (and sub-threshold eps) maps to 1e9
    expect(reconstructReverseZRayDistanceCpu(0, nearM, [0, 0, -1], [0, 0, -1])).toBe(1e9);
    expect(reconstructReverseZRayDistanceCpu(1e-8, nearM, [0, 0, -1], [0, 0, -1])).toBe(1e9);

    // Center ray at 4,250 m
    const zCenter = -4250;
    const rawCenter = (vp[10] * zCenter + vp[14]) / (vp[11] * zCenter + vp[15]);
    expect(reconstructReverseZRayDistanceCpu(rawCenter, nearM, [0, 0, -1], [0, 0, -1])).toBeCloseTo(4250, 3);

    // Off-axis ray (x = 1200, y = 400, z = -3000) -> exact Euclidean distance
    const px = 1200;
    const py = 400;
    const pz = -3000;
    const trueDist = Math.hypot(px, py, pz);
    const ray: [number, number, number] = [px / trueDist, py / trueDist, pz / trueDist];
    const rawOff = (vp[10] * pz + vp[14]) / (vp[11] * pz + vp[15]);
    expect(reconstructReverseZRayDistanceCpu(rawOff, nearM, ray, [0, 0, -1])).toBeCloseTo(trueDist, 3);
  });
});

describe('Stage 5 cloud altitude scaling & quality mapping', () => {
  it('scales cloud shell bounds by planet class, pressure, and gravity', () => {
    // Airless world -> disabled (all zero)
    const airless = computeCloudShellBoundsCpu({ gravity: 0.16, rotationBands: 1.0 }, 0.001, false);
    expect(airless).toEqual({ cloudBaseM: 0, cloudTopM: 0, cirrusAltM: 0, densityScale: 0 });

    // Earth-like 1g, 1 bar
    const earth = computeCloudShellBoundsCpu({ gravity: 1.0, rotationBands: 3.0 }, 1.0, false);
    expect(earth.cloudBaseM).toBeCloseTo(1800, 1);
    expect(earth.cloudTopM).toBeCloseTo(4800, 1);
    expect(earth.cirrusAltM).toBeCloseTo(9200, 1);
    expect(earth.densityScale).toBeCloseTo(1.0, 3);

    // Low-gravity world raises cloud deck (clamped within [1200..6500])
    const lowG = computeCloudShellBoundsCpu({ gravity: 0.35, rotationBands: 3.0 }, 1.0, false);
    expect(lowG.cloudBaseM).toBeGreaterThan(earth.cloudBaseM);
    expect(lowG.cloudTopM).toBeGreaterThan(earth.cloudTopM);
    expect(lowG.cloudTopM).toBeLessThanOrEqual(6500);

    // High-gravity super-Earth compresses cloud deck lower
    const highG = computeCloudShellBoundsCpu({ gravity: 2.5, rotationBands: 3.0 }, 1.0, false);
    expect(highG.cloudBaseM).toBeLessThan(earth.cloudBaseM);
    expect(highG.cloudBaseM).toBeGreaterThanOrEqual(1200);
    expect(highG.cloudTopM).toBeLessThan(earth.cloudTopM);

    // High-pressure stratus (> 3 bar) sits lower and denser
    const stratus = computeCloudShellBoundsCpu({ gravity: 1.0, rotationBands: 3.0 }, 5.0, false);
    expect(stratus.cloudBaseM).toBeLessThan(earth.cloudBaseM);
    expect(stratus.cloudTopM).toBeLessThan(earth.cloudTopM);
    expect(stratus.densityScale).toBeGreaterThan(1.0);

    // Venusian/Titan dense shroud (pressure > 12 bar or dense rotationBands)
    const venus = computeCloudShellBoundsCpu({ gravity: 0.9, rotationBands: -1.0 }, 92.0, false);
    expect(venus.densityScale).toBeCloseTo(1.65, 3);
    expect(venus.cloudTopM).toBeGreaterThan(earth.cloudTopM);

    // Gas / ice giant (`isNoSurface = true`) remains active even at 0 surface pressure parameter
    const giant = computeCloudShellBoundsCpu({ gravity: 1.0, rotationBands: 5.0 }, 0.0, true);
    expect(giant.cloudBaseM).toBeCloseTo(1200, 1);
    expect(giant.cloudTopM).toBeCloseTo(5400, 1);
    expect(giant.densityScale).toBeGreaterThan(1.0);
  });

  it('maps cloudsQuality tiers to exact resolution scales, step budgets, and cirrus toggles', () => {
    expect(resolveCloudQualityConfig('off')).toEqual({
      enabled: false,
      resolutionScale: 0.5,
      marchSteps: 0,
      lightSteps: 0,
      enableCirrus: false,
    });
    expect(resolveCloudQualityConfig('low')).toEqual({
      enabled: true,
      resolutionScale: 0.5,
      marchSteps: 24,
      lightSteps: 3,
      enableCirrus: false,
    });
    expect(resolveCloudQualityConfig('high')).toEqual({
      enabled: true,
      resolutionScale: 0.75,
      marchSteps: 44,
      lightSteps: 4,
      enableCirrus: true,
    });
    expect(resolveCloudQualityConfig('ultra')).toEqual({
      enabled: true,
      resolutionScale: 1.0,
      marchSteps: 64,
      lightSteps: 6,
      enableCirrus: true,
    });
  });
});

describe('Stage 5 sky dome cloud stripping & pipeline gating/caching', () => {
  it('strips all skybox-baked clouds from terrainSkyDome.wgsl while keeping sky/stars/nebula/underwater', () => {
    expect(terrainSkyDomeWgsl).not.toContain('intersectCloudShell');
    expect(terrainSkyDomeWgsl).not.toContain('sampleCumulusDensity');
    expect(terrainSkyDomeWgsl).not.toContain('samplePlanetCloudField');
    expect(terrainSkyDomeWgsl).toContain('struct SkyDomeUniforms');
    expect(terrainSkyDomeWgsl).toContain('fn vs_main');
    expect(terrainSkyDomeWgsl).toContain('fn fs_main');
    expect(terrainSkyDomeWgsl).toContain('underwaterColor');
    expect(terrainSkyDomeWgsl).toContain('nebulaInner');

    expect(terrainVolumetricCloudsWgsl).toContain('fn vs_cloud_quad');
    expect(terrainVolumetricCloudsWgsl).toContain('fn fs_cloud_march');
    expect(terrainVolumetricCloudsWgsl).toContain('fn fs_cloud_composite');
    expect(terrainVolumetricCloudsWgsl).toContain('computeCloudShellBoundsM');
    expect(terrainVolumetricCloudsWgsl).toContain('sampleVolumetricCloudMacroField');
    expect(terrainVolumetricCloudsWgsl).toContain('evalVolumetricCloudDensityFromBase');
    // FXC/Tint compile-time guard: exactly 1 macro weather field call site, zero direct `samplePlanetCloudField(` or `evalVolumetricCloudDensity(` wrappers
    const macroFieldCalls = terrainVolumetricCloudsWgsl.match(/\bsampleVolumetricCloudMacroField\s*\(/g) ?? [];
    expect(macroFieldCalls).toHaveLength(1);
    const rawCloudFieldCalls = terrainVolumetricCloudsWgsl.match(/\bsamplePlanetCloudField\s*\(/g) ?? [];
    expect(rawCloudFieldCalls).toHaveLength(0);
    const wrappedDensityCalls = terrainVolumetricCloudsWgsl.match(/\bevalVolumetricCloudDensity\s*\(/g) ?? [];
    expect(wrappedDensityCalls).toHaveLength(0);
  });

  it('skips cleanly when off/underwater/airless/clear and caches offscreen texture across steady frames', () => {
    vi.stubGlobal('GPUBufferUsage', { UNIFORM: 0x40, COPY_DST: 0x08 });
    vi.stubGlobal('GPUTextureUsage', { RENDER_ATTACHMENT: 0x10, TEXTURE_BINDING: 0x04 });
    try {
    let createdTextures = 0;
    let destroyedTextures = 0;
    let createdBindGroups = 0;
    let renderPasses = 0;

    const mockDevice = {
      createBuffer: vi.fn((desc: GPUBufferDescriptor) => ({
        size: desc.size,
        destroy: vi.fn(),
      })),
      createTexture: vi.fn(() => {
        createdTextures += 1;
        return {
          createView: () => ({ id: createdTextures }) as unknown as GPUTextureView,
          destroy: () => {
            destroyedTextures += 1;
          },
        } as unknown as GPUTexture;
      }),
      createBindGroup: vi.fn(() => {
        createdBindGroups += 1;
        return { id: createdBindGroups } as unknown as GPUBindGroup;
      }),
      queue: {
        writeBuffer: vi.fn(),
      },
    } as unknown as GPUDevice;

    const mockRes = {
      marchPipeline: { getBindGroupLayout: () => ({}) },
      compositePipeline: { getBindGroupLayout: () => ({}) },
    } as unknown as SharedCloudResources;

    const mockEnc = {
      beginRenderPass: vi.fn(() => {
        renderPasses += 1;
        return {
          setPipeline: vi.fn(),
          setBindGroup: vi.fn(),
          draw: vi.fn(),
          end: vi.fn(),
        };
      }),
    } as unknown as GPUCommandEncoder;

    const state = createCanvasCloudState(mockDevice, mockRes);
    expect(state.uniformStaging.byteLength).toBe(CLOUD_UNIFORM_BYTE_LENGTH);

    const swapView = { tag: 'swap' } as unknown as GPUTextureView;
    const depthView = { tag: 'depth-1' } as unknown as GPUTextureView;
    const baseInputs: CloudPassFrameInputs = {
      invViewProj: new Float32Array(16),
      params: EARTH_LIKE_PLANET_PARAMS,
      anchorDir: [0, 1, 0],
      east: [1, 0, 0],
      north: [0, 0, 1],
      planetRadiusM: 637_100,
      anchorCell: [0, 637100, 0],
      anchorFrac: [0, 0, 0],
      tileRelCam: [0, -100, 0],
      camForwardLocal: [0, 0, -1],
      camAltExactM: 100,
      nearM: 0.5,
      sunDirLocal: [0.4, 0.7, 0.5],
      timeSec: 12.5,
      pressureBar: 1.0,
      atmoOpacity: 0.9,
      cloudCoverage: 0.55,
      hasLiquid: true,
      isNoSurface: false,
      isUnderwater: false,
      cloudHex: '#ffffff',
      atmoHex: '#66aaff',
      starColorHex: '#fff5e4',
      skyZenithHex: '#183d82',
      skyHorizonHex: '#9ac4f8',
      cloudsQuality: 'high',
    };

    // Skipped conditions
    expect(encodeCloudPasses(mockEnc, mockRes, state, swapView, depthView, 1280, 720, { ...baseInputs, cloudsQuality: 'off' })).toBe(false);
    expect(encodeCloudPasses(mockEnc, mockRes, state, swapView, depthView, 1280, 720, { ...baseInputs, isUnderwater: true })).toBe(false);
    expect(encodeCloudPasses(mockEnc, mockRes, state, swapView, depthView, 1280, 720, { ...baseInputs, pressureBar: 0.005 })).toBe(false);
    expect(encodeCloudPasses(mockEnc, mockRes, state, swapView, depthView, 1280, 720, { ...baseInputs, cloudCoverage: 0.004 })).toBe(false);
    expect(createdTextures).toBe(0);
    expect(renderPasses).toBe(0);

    // Frame 1 at High (0.75x): allocates 1 texture + 2 bind groups + encodes 2 render passes
    expect(encodeCloudPasses(mockEnc, mockRes, state, swapView, depthView, 1280, 720, baseInputs)).toBe(true);
    expect(createdTextures).toBe(1);
    expect(createdBindGroups).toBe(2);
    expect(renderPasses).toBe(2);
    expect(state.cloudW).toBe(960);
    expect(state.cloudH).toBe(540);

    // Frame 2 with identical dimensions & depthView: zero new textures or bind groups
    expect(encodeCloudPasses(mockEnc, mockRes, state, swapView, depthView, 1280, 720, baseInputs)).toBe(true);
    expect(createdTextures).toBe(1);
    expect(createdBindGroups).toBe(2);
    expect(renderPasses).toBe(4);

    // Frame 3 switching quality to Ultra (1.0x): recreates texture & bind groups cleanly
    expect(
      encodeCloudPasses(mockEnc, mockRes, state, swapView, depthView, 1280, 720, {
        ...baseInputs,
        cloudsQuality: 'ultra',
      })
    ).toBe(true);
    expect(createdTextures).toBe(2);
    expect(destroyedTextures).toBe(1);
    expect(createdBindGroups).toBe(4);
    expect(state.cloudW).toBe(1280);
    expect(state.cloudH).toBe(720);

    destroyCanvasCloudState(state);
    expect(destroyedTextures).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
