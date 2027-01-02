/**
 * Zook Astro — 2-Cascade Directional Sun Shadow Map (`CSM`) Matrix & Pass Driver
 *
 * Computes texel-snapped orthographic light-space view-projection matrices in
 * tile-relative camera space (`[0, 1]` WebGPU depth) and encodes depth-only
 * render passes for terrain clipmap Rings 0..3, swaying trees, rocks, icebergs,
 * and colony buildings into `csmShadowDepthArray` (`1024×1024×2`).
 */

import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import planetCellNoiseWgsl from './planetCellNoise.wgsl?raw';
import terrainWindFieldWgsl from '../splats/terrainWindField.wgsl?raw';
import terrainSunShadowWgsl from './terrainSunShadow.wgsl?raw';
import { CSM_SHADOW_RES } from './terrainSkyIbl';
import type { CanvasPropState, SharedPropResources } from './terrainPropPipeline';
import { TREE_ARCHETYPE_COUNT, TREE_VERTEX_STRIDE } from './terrainTreeMesh';
import { ICEBERG_VARIANT_COUNT, PROP_VERTEX_STRIDE, ROCK_VARIANT_COUNT } from './terrainRockIceMesh';
import { CITY_VARIANT_COUNT } from './terrainCityMesh';

export const CSM_CASCADE0_RADIUS_M = 45.0;
export const CSM_CASCADE1_RADIUS_M = 220.0;

export interface CsmMatricesResult {
  vp0: Float32Array;
  vp1: Float32Array;
}

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function cross3(a: readonly [number, number, number], b: readonly [number, number, number]): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function buildTexelSnappedOrthoVp(
  sunDirLocal: readonly [number, number, number],
  camForwardLocal: readonly [number, number, number],
  radiusM: number,
  depthSpanM: number,
  forwardBiasM: number,
  res: number,
  out: Float32Array
): Float32Array {
  const l = normalize3(sunDirLocal[0], Math.max(0.06, sunDirLocal[1]), sunDirLocal[2]);
  const upRef: [number, number, number] = Math.abs(l[1]) > 0.94 ? [0, 0, 1] : [0, 1, 0];
  const right = normalize3(...cross3(upRef, l));
  const up = normalize3(...cross3(l, right));

  // Center cascade slightly ahead of the camera along horizontal view direction
  const fx = camForwardLocal[0];
  const fz = camForwardLocal[2];
  const fLen = Math.hypot(fx, fz);
  const cx = fLen > 1e-3 ? (fx / fLen) * forwardBiasM : 0;
  const cz = fLen > 1e-3 ? (fz / fLen) * forwardBiasM : 0;
  const cy = 0;

  // Snap cascade center in light-space XY to exact shadow texel increments (stops edge crawl!)
  const texelWorld = (radiusM * 2) / res;
  const snapX = Math.round(dot3([cx, cy, cz], right) / texelWorld) * texelWorld;
  const snapY = Math.round(dot3([cx, cy, cz], up) / texelWorld) * texelWorld;
  const snapZ = dot3([cx, cy, cz], l);

  // Light looks from +l toward origin -> forward axis = -l; map [snapZ + depthSpan, snapZ - depthSpan] -> [0, 1]
  const invR = 1 / radiusM;
  const invD = 1 / (depthSpanM * 2);
  const zNear = snapZ + depthSpanM;

  // Column-major matrix M = Ortho * LightView (WebGPU [0, 1] depth)
  out[0] = right[0] * invR;
  out[4] = right[1] * invR;
  out[8] = right[2] * invR;
  out[12] = -snapX * invR;

  out[1] = up[0] * invR;
  out[5] = up[1] * invR;
  out[9] = up[2] * invR;
  out[13] = -snapY * invR;

  out[2] = -l[0] * invD;
  out[6] = -l[1] * invD;
  out[10] = -l[2] * invD;
  out[14] = zNear * invD;

  out[3] = 0;
  out[7] = 0;
  out[11] = 0;
  out[15] = 1;
  return out;
}

export function computeCsmCascadeMatrices(
  sunDirLocal: readonly [number, number, number],
  camForwardLocal: readonly [number, number, number],
  outVp0?: Float32Array,
  outVp1?: Float32Array,
  res = CSM_SHADOW_RES
): CsmMatricesResult {
  const vp0 = outVp0 ?? new Float32Array(16);
  const vp1 = outVp1 ?? new Float32Array(16);
  buildTexelSnappedOrthoVp(sunDirLocal, camForwardLocal, CSM_CASCADE0_RADIUS_M, 240.0, 18.0, res, vp0);
  buildTexelSnappedOrthoVp(sunDirLocal, camForwardLocal, CSM_CASCADE1_RADIUS_M, 520.0, 75.0, res, vp1);
  return { vp0, vp1 };
}

export interface SharedSunShadowResources {
  shadowBGL: GPUBindGroupLayout;
  terrainShadowBGL: GPUBindGroupLayout;
  treeShadowPipe: GPURenderPipeline;
  rockShadowPipe: GPURenderPipeline;
  cityShadowPipe: GPURenderPipeline;
  terrainShadowPipe: GPURenderPipeline;
}

export interface CanvasSunShadowState {
  uniformBufs: [GPUBuffer, GPUBuffer];
  staging: [ArrayBuffer, ArrayBuffer];
  f32: [Float32Array, Float32Array];
  vp0: Float32Array;
  vp1: Float32Array;
  terrainBGs: [GPUBindGroup, GPUBindGroup];
  treeBGs: [GPUBindGroup[], GPUBindGroup[]];
  rockBGs: [GPUBindGroup[], GPUBindGroup[]];
  iceBGs: [GPUBindGroup[], GPUBindGroup[]];
  cityBGs: [GPUBindGroup[], GPUBindGroup[]];
}

const shadowResCache = new WeakMap<GPUDevice, Promise<SharedSunShadowResources | null>>();

export function getOrCreateSharedSunShadowResources(
  device: GPUDevice
): Promise<SharedSunShadowResources | null> {
  const cached = shadowResCache.get(device);
  if (cached) return cached;

  const p = (async (): Promise<SharedSunShadowResources | null> => {
    try {
      const code = `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainWindFieldWgsl}\n${terrainSunShadowWgsl}`;
      const mod = device.createShaderModule({ label: 'terrainSunShadowMod', code });
      const info = await mod.getCompilationInfo();
      const errs = info.messages.filter((m) => m.type === 'error');
      if (errs.length > 0) {
        console.error('[sunShadow] WGSL compile errors:\n' + errs.map((m) => `L${m.lineNum}:${m.linePos} ${m.message}`).join('\n'));
        return null;
      }

      const V = GPUShaderStage.VERTEX;
      const shadowBGL = device.createBindGroupLayout({
        label: 'csmPropShadowBGL',
        entries: [
          { binding: 0, visibility: V, buffer: { type: 'uniform' } },
          { binding: 1, visibility: V, buffer: { type: 'read-only-storage' } },
        ],
      });
      const terrainShadowBGL = device.createBindGroupLayout({
        label: 'csmTerrainShadowBGL',
        entries: [
          { binding: 0, visibility: V, buffer: { type: 'uniform' } },
          { binding: 2, visibility: V, buffer: { type: 'read-only-storage' } },
          { binding: 3, visibility: V, buffer: { type: 'read-only-storage' } },
          { binding: 4, visibility: V, buffer: { type: 'read-only-storage' } },
        ],
      });

      const treeVL: GPUVertexBufferLayout = {
        arrayStride: TREE_VERTEX_STRIDE,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x3' },
          { shaderLocation: 2, offset: 24, format: 'float32x2' },
          { shaderLocation: 3, offset: 32, format: 'float32x2' },
        ],
      };
      const propVL: GPUVertexBufferLayout = {
        arrayStride: PROP_VERTEX_STRIDE,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x3' },
          { shaderLocation: 2, offset: 24, format: 'float32x2' },
        ],
      };
      const depthCfg: GPUDepthStencilState = {
        format: 'depth32float',
        depthWriteEnabled: true,
        depthCompare: 'less',
        depthBias: 2,
        depthBiasSlopeScale: 2.2,
      };
      const propPL = device.createPipelineLayout({ bindGroupLayouts: [shadowBGL] });
      const terrPL = device.createPipelineLayout({ bindGroupLayouts: [terrainShadowBGL] });

      const [treeShadowPipe, rockShadowPipe, cityShadowPipe, terrainShadowPipe] = await Promise.all([
        device.createRenderPipelineAsync({
          label: 'csmTreeShadowPipe', layout: propPL,
          vertex: { module: mod, entryPoint: 'vs_shadow_tree', buffers: [treeVL] },
          primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: depthCfg,
        }),
        device.createRenderPipelineAsync({
          label: 'csmRockShadowPipe', layout: propPL,
          vertex: { module: mod, entryPoint: 'vs_shadow_static_prop', buffers: [propVL] },
          primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'back' }, depthStencil: depthCfg,
        }),
        device.createRenderPipelineAsync({
          label: 'csmCityShadowPipe', layout: propPL,
          vertex: { module: mod, entryPoint: 'vs_shadow_city_prop', buffers: [propVL] },
          primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'back' }, depthStencil: depthCfg,
        }),
        device.createRenderPipelineAsync({
          label: 'csmTerrainShadowPipe', layout: terrPL,
          vertex: { module: mod, entryPoint: 'vs_shadow_terrain' },
          primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'back' }, depthStencil: depthCfg,
        }),
      ]);

      return { shadowBGL, terrainShadowBGL, treeShadowPipe, rockShadowPipe, cityShadowPipe, terrainShadowPipe };
    } catch (err) {
      console.error('[sunShadow] Failed to compile CSM pipelines:', err);
      shadowResCache.delete(device);
      return null;
    }
  })();

  shadowResCache.set(device, p);
  return p;
}

export function createCanvasSunShadowState(
  device: GPUDevice,
  res: SharedSunShadowResources,
  propState: CanvasPropState,
  ringVertsBuf: GPUBuffer,
  bakedSamplesBuf: GPUBuffer,
  ringMetaBuf: GPUBuffer
): CanvasSunShadowState {
  const mkU = () => device.createBuffer({ size: 112, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const uniformBufs: [GPUBuffer, GPUBuffer] = [mkU(), mkU()];
  const staging: [ArrayBuffer, ArrayBuffer] = [new ArrayBuffer(112), new ArrayBuffer(112)];

  const mkSliceBGs = (buf: GPUBuffer, count: number, sliceBytes: number, uBuf: GPUBuffer): GPUBindGroup[] => {
    const out: GPUBindGroup[] = [];
    for (let i = 0; i < count; i++) {
      out.push(device.createBindGroup({
        layout: res.shadowBGL,
        entries: [
          { binding: 0, resource: { buffer: uBuf } },
          { binding: 1, resource: { buffer: buf, offset: i * sliceBytes, size: sliceBytes } },
        ],
      }));
    }
    return out;
  };
  const treeSlice = Math.max(256, Math.floor(propState.treeInstancesBuf.size / TREE_ARCHETYPE_COUNT));
  const rockSlice = Math.max(256, Math.floor(propState.rockInstancesBuf.size / ROCK_VARIANT_COUNT));
  const iceSlice = Math.max(256, Math.floor(propState.iceInstancesBuf.size / ICEBERG_VARIANT_COUNT));
  const citySlice = Math.max(256, Math.floor(propState.cityInstancesBuf.size / CITY_VARIANT_COUNT));

  const mkTerrBG = (uBuf: GPUBuffer) => device.createBindGroup({
    layout: res.terrainShadowBGL,
    entries: [
      { binding: 0, resource: { buffer: uBuf } },
      { binding: 2, resource: { buffer: ringVertsBuf } },
      { binding: 3, resource: { buffer: bakedSamplesBuf } },
      { binding: 4, resource: { buffer: ringMetaBuf } },
    ],
  });

  return {
    uniformBufs,
    staging,
    f32: [new Float32Array(staging[0]), new Float32Array(staging[1])],
    vp0: new Float32Array(16),
    vp1: new Float32Array(16),
    terrainBGs: [mkTerrBG(uniformBufs[0]), mkTerrBG(uniformBufs[1])],
    treeBGs: [
      mkSliceBGs(propState.treeInstancesBuf, TREE_ARCHETYPE_COUNT, treeSlice, uniformBufs[0]),
      mkSliceBGs(propState.treeInstancesBuf, TREE_ARCHETYPE_COUNT, treeSlice, uniformBufs[1]),
    ],
    rockBGs: [
      mkSliceBGs(propState.rockInstancesBuf, ROCK_VARIANT_COUNT, rockSlice, uniformBufs[0]),
      mkSliceBGs(propState.rockInstancesBuf, ROCK_VARIANT_COUNT, rockSlice, uniformBufs[1]),
    ],
    iceBGs: [
      mkSliceBGs(propState.iceInstancesBuf, ICEBERG_VARIANT_COUNT, iceSlice, uniformBufs[0]),
      mkSliceBGs(propState.iceInstancesBuf, ICEBERG_VARIANT_COUNT, iceSlice, uniformBufs[1]),
    ],
    cityBGs: [
      mkSliceBGs(propState.cityInstancesBuf, CITY_VARIANT_COUNT, citySlice, uniformBufs[0]),
      mkSliceBGs(propState.cityInstancesBuf, CITY_VARIANT_COUNT, citySlice, uniformBufs[1]),
    ],
  };
}

export interface DispatchSunShadowArgs {
  cascadeViews: [GPUTextureView, GPUTextureView];
  tileRelCam: readonly [number, number, number];
  sunDirLocal: readonly [number, number, number];
  timeSec: number;
  atmoOpacity: number;
  windStrength: number;
  planetSeed: number;
  gustTime0: number;
  drawTrees: boolean;
  drawRocks: boolean;
  drawIcebergs: boolean;
  drawCities: boolean;
  solidIndexBuf: GPUBuffer;
  hollowIndexBuf: GPUBuffer;
  solidIndexCount: number;
  hollowIndexCount: number;
}

export function encodeSunShadowPasses(
  device: GPUDevice,
  enc: GPUCommandEncoder,
  res: SharedSunShadowResources,
  state: CanvasSunShadowState,
  propRes: SharedPropResources,
  propState: CanvasPropState,
  args: DispatchSunShadowArgs
): void {
  const vps = [state.vp0, state.vp1] as const;
  for (let c = 0; c < 2; c++) {
    const f = state.f32[c];
    f.set(vps[c], 0);
    f[16] = args.tileRelCam[0]; f[17] = args.tileRelCam[1]; f[18] = args.tileRelCam[2]; f[19] = 0;
    f[20] = args.timeSec; f[21] = args.atmoOpacity; f[22] = args.windStrength; f[23] = args.planetSeed & 0xffff;
    f[24] = args.gustTime0; f[25] = 1.0; f[26] = 0; f[27] = 0;
    device.queue.writeBuffer(state.uniformBufs[c], 0, state.staging[c]);

    const rp = enc.beginRenderPass({
      label: `csmCascade_${c}`,
      colorAttachments: [],
      depthStencilAttachment: {
        view: args.cascadeViews[c],
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    });

    // Terrain clipmap rings 0..3 cast real local hill/cliff/crater shadows
    rp.setPipeline(res.terrainShadowPipe);
    rp.setBindGroup(0, state.terrainBGs[c]);
    rp.setIndexBuffer(args.solidIndexBuf, 'uint32');
    rp.drawIndexed(args.solidIndexCount, 1, 0, 0, 0);
    rp.setIndexBuffer(args.hollowIndexBuf, 'uint32');
    const maxRing = c === 0 ? 2 : 4;
    for (let L = 1; L < maxRing; L++) {
      rp.drawIndexed(args.hollowIndexCount, 1, 0, 0, L);
    }

    if (args.drawRocks) {
      rp.setPipeline(res.rockShadowPipe);
      rp.setVertexBuffer(0, propRes.rockLod0VBuf);
      rp.setIndexBuffer(propRes.rockLod0IBuf, 'uint32');
      for (let v = 0; v < ROCK_VARIANT_COUNT; v++) {
        rp.setBindGroup(0, state.rockBGs[c][v]);
        rp.drawIndexedIndirect(propState.rockIndirectBuf, v * 20);
      }
    }
    if (args.drawIcebergs) {
      rp.setPipeline(res.rockShadowPipe);
      rp.setVertexBuffer(0, propRes.iceLod0VBuf);
      rp.setIndexBuffer(propRes.iceLod0IBuf, 'uint32');
      for (let v = 0; v < ICEBERG_VARIANT_COUNT; v++) {
        rp.setBindGroup(0, state.iceBGs[c][v]);
        rp.drawIndexedIndirect(propState.iceIndirectBuf, v * 20);
      }
    }
    if (args.drawTrees) {
      rp.setPipeline(res.treeShadowPipe);
      rp.setVertexBuffer(0, propRes.treeLod0VBuf);
      rp.setIndexBuffer(propRes.treeLod0IBuf, 'uint32');
      for (let a = 0; a < TREE_ARCHETYPE_COUNT; a++) {
        rp.setBindGroup(0, state.treeBGs[c][a]);
        rp.drawIndexedIndirect(propState.treeIndirectBuf, a * 20);
      }
    }
    if (args.drawCities) {
      rp.setPipeline(res.cityShadowPipe);
      rp.setVertexBuffer(0, propRes.cityLod0VBuf);
      rp.setIndexBuffer(propRes.cityLod0IBuf, 'uint32');
      for (let v = 0; v < CITY_VARIANT_COUNT; v++) {
        rp.setBindGroup(0, state.cityBGs[c][v]);
        rp.drawIndexedIndirect(propState.cityIndirectBuf, v * 20);
      }
    }
    rp.end();
  }
}

export function destroyCanvasSunShadowState(state: CanvasSunShadowState | null): void {
  if (!state) return;
  state.uniformBufs[0].destroy();
  state.uniformBufs[1].destroy();
}
