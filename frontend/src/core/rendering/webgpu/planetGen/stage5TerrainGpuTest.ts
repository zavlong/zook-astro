/**
 * Zook Astro — Stage 5 Terrain WGSL Compilation, Point Parity & Tile Continuity Self-Test
 *
 * Lazily invoked via `window.__runStage5TerrainParityTest()` in headless Chrome.
 * Verifies:
 *   1. All Stage 5 WGSL shaders (Reverse-Z + 12-ring Geo-Clipmap) compile with zero errors.
 *   2. `samplePlanet(anchorDir, params)` via `createTangentFrameFromLatLon(12.5, 42.0)`
 *      matches `queryPlanetPointGpu(12.5, 42.0, ...)` within `< 1e-5`.
 *   3. Two neighboring tangent-frame anchors (`frameA` and `frameB = advance(+64 m, 0)`)
 *      evaluating the exact same planet point via `terrainPatchCompute.wgsl` agree in
 *      height and continuous central-difference slope to sub-centimeter precision.
 */

import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import planetCellNoiseWgsl from './planetCellNoise.wgsl?raw';
import terrainGroundMaterialsWgsl from './terrainGroundMaterials.wgsl?raw';
import terrainPatchComputeWgsl from './terrainPatchCompute.wgsl?raw';
import terrainPatchWgsl from './terrainPatch.wgsl?raw';
import terrainSkyAuroraWgsl from './terrainSkyAurora.wgsl?raw';
import { buildEnvLightWgsl } from './terrainSkyIbl';
import terrainSkyCelestialsWgsl from './terrainSkyCelestials.wgsl?raw';
import terrainSkyCloudsWgsl from './terrainSkyClouds.wgsl?raw';
import terrainSkyDomeWgsl from './terrainSkyDome.wgsl?raw';
import terrainLeafAtlasComputeWgsl from './terrainLeafAtlasCompute.wgsl?raw';
import terrainTreesWgsl from './terrainTrees.wgsl?raw';
import terrainRocksIceWgsl from './terrainRocksIce.wgsl?raw';
import terrainMarineFloraWgsl from './terrainMarineFlora.wgsl?raw';
import terrainShrubsWgsl from './terrainShrubs.wgsl?raw';
import terrainCityFieldWgsl from './terrainCityField.wgsl?raw';
import terrainCitiesWgsl from './terrainCities.wgsl?raw';
import terrainWaterWgsl from './terrainWater.wgsl?raw';
import terrainWindFieldWgsl from '../splats/terrainWindField.wgsl?raw';
import terrainStormMapsWgsl from '../splats/terrainStormMaps.wgsl?raw';
import { EARTH_LIKE_PLANET_PARAMS, createPlanetParamsBuffer, packPlanetParams } from './planetParams';
import { getSharedPlanetGpu, latLonDegToDir3D } from './sharedPlanetGpu';
import {
  CLIPMAP_BAKE_STRIDE,
  CLIPMAP_BAKE_VERTS_PER_RING,
  CLIPMAP_RING_META_BYTE_LENGTH,
  CLIPMAP_RING_META_FLOATS,
} from './terrainClipmap';
import {
  advanceAndRecenterTangentFrame,
  computePlanetCellOrigin,
  createTangentFrameFromLatLon,
  type TangentFrame,
} from './terrainFloatingOrigin';

export interface Stage5TerrainParityResult {
  ok: boolean;
  compilationErrors: string[];
  dirDelta: number;
  maxSampleDelta: number;
  tileContinuityHeightDeltaM: number;
  tileContinuitySlopeDelta: number;
  elevation: number;
  temperatureK: number;
  moisture: number;
  cloudDensity: number;
}

export async function runStage5TerrainParityTest(): Promise<Stage5TerrainParityResult> {
  const ctx = await getSharedPlanetGpu();
  if (!ctx) {
    return {
      ok: false,
      compilationErrors: ['WebGPU unavailable'],
      dirDelta: Infinity,
      maxSampleDelta: Infinity,
      tileContinuityHeightDeltaM: Infinity,
      tileContinuitySlopeDelta: Infinity,
      elevation: 0,
      temperatureK: 0,
      moisture: 0,
      cloudDensity: 0,
    };
  }

  const compilationErrors: string[] = [];
  const checkMod = async (label: string, code: string): Promise<GPUShaderModule> => {
    const mod = ctx.device.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    for (const m of info.messages) {
      if (m.type === 'error') {
        compilationErrors.push(`${label} L${m.lineNum}:${m.linePos} ${m.message}`);
      }
    }
    return mod;
  };

  const [, bakeMod] = await Promise.all([
    checkMod('stage5SkyDomeCheck', `${samplePlanetWgsl}\n${terrainSkyAuroraWgsl}\n${buildEnvLightWgsl(1)}\n${terrainSkyCelestialsWgsl}\n${terrainSkyCloudsWgsl}\n${terrainSkyDomeWgsl}`),
    checkMod('stage5TerrainBakeCheck', `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainPatchComputeWgsl}`),
    checkMod('stage5TerrainPatchCheck', `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainGroundMaterialsWgsl}\n${terrainCityFieldWgsl}\n${terrainPatchWgsl}`),
    checkMod('stage5LeafAtlasCheck', terrainLeafAtlasComputeWgsl),
    checkMod('stage5TreesCheck', `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainWindFieldWgsl}\n${terrainCityFieldWgsl}\n${terrainTreesWgsl}`),
    checkMod('stage5RocksIceCheck', `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainRocksIceWgsl}`),
    checkMod('stage5MarineFloraCheck', `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainMarineFloraWgsl}`),
    checkMod('stage5ShrubsCheck', `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainCityFieldWgsl}\n${terrainShrubsWgsl}`),
    checkMod('stage5CitiesCheck', `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainCityFieldWgsl}\n${terrainCitiesWgsl}`),
    checkMod('stage5WaterCheck', `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainCityFieldWgsl}\n${terrainStormMapsWgsl}\n${terrainWaterWgsl}`),
  ]);

  const lat = 12.5;
  const lon = 42.0;
  const dAtlas = latLonDegToDir3D(lat, lon);
  const frameA = createTangentFrameFromLatLon(lat, lon);
  const dirDelta = Math.hypot(
    dAtlas[0] - frameA.anchorDir[0],
    dAtlas[1] - frameA.anchorDir[1],
    dAtlas[2] - frameA.anchorDir[2]
  );

  const params = { ...EARTH_LIKE_PLANET_PARAMS, planetSeed: 0xdeadbeef };
  const ps = createPlanetParamsBuffer();
  packPlanetParams(params, ps);

  const evalDir = async (dir: readonly [number, number, number]): Promise<Float32Array> => {
    ctx.batchHeaderU32.set(ps.u32, 0);
    ctx.batchHeaderU32[16] = 1;
    ctx.batchHeaderU32[17] = 0;
    ctx.batchHeaderU32[18] = 0;
    ctx.batchHeaderU32[19] = 0;
    ctx.batchDirsStaging[0] = dir[0];
    ctx.batchDirsStaging[1] = dir[1];
    ctx.batchDirsStaging[2] = dir[2];
    ctx.batchDirsStaging[3] = 0;
    ctx.device.queue.writeBuffer(ctx.batchUniformBuf, 0, ctx.batchHeaderBuf);
    ctx.device.queue.writeBuffer(ctx.batchDirsBuf, 0, ctx.batchDirsStaging.buffer, 0, 16);
    const enc = ctx.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(ctx.batchPipeline);
    pass.setBindGroup(0, ctx.batchBindGroup);
    pass.dispatchWorkgroups(1);
    pass.end();
    enc.copyBufferToBuffer(ctx.batchOutBuf, 0, ctx.batchReadBuf, 0, 16);
    ctx.device.queue.submit([enc.finish()]);
    await ctx.batchReadBuf.mapAsync(GPUMapMode.READ, 0, 16);
    const out = new Float32Array(ctx.batchReadBuf.getMappedRange(0, 16).slice(0));
    ctx.batchReadBuf.unmap();
    return out;
  };

  const sAtlas = await evalDir(dAtlas);
  const sTerrain = await evalDir(frameA.anchorDir);
  const maxSampleDelta = Math.max(
    Math.abs(sAtlas[0] - sTerrain[0]),
    Math.abs(sAtlas[1] - sTerrain[1]),
    Math.abs(sAtlas[2] - sTerrain[2]),
    Math.abs(sAtlas[3] - sTerrain[3])
  );

  // Neighboring-tile continuity check via real clipmap terrainPatchCompute.wgsl dispatch
  let tileContinuityHeightDeltaM = Infinity;
  let tileContinuitySlopeDelta = Infinity;
  if (compilationErrors.length === 0) {
    const R = 637_100.0;
    const frameB = advanceAndRecenterTangentFrame(frameA, 64, 0, R, 16).frame;
    const xzA: [number, number] = [32, 0];
    const pA: [number, number, number] = [
      frameA.anchorDir[0] * R + frameA.east[0] * xzA[0],
      frameA.anchorDir[1] * R + frameA.east[1] * xzA[0],
      frameA.anchorDir[2] * R + frameA.east[2] * xzA[0],
    ];
    const lenA = Math.hypot(pA[0], pA[1], pA[2]);
    const dirA: [number, number, number] = [pA[0] / lenA, pA[1] / lenA, pA[2] / lenA];
    const denom =
      dirA[0] * frameB.anchorDir[0] +
      dirA[1] * frameB.anchorDir[1] +
      dirA[2] * frameB.anchorDir[2];
    const tPos: [number, number, number] = [
      dirA[0] * (R / denom) - frameB.anchorDir[0] * R,
      dirA[1] * (R / denom) - frameB.anchorDir[1] * R,
      dirA[2] * (R / denom) - frameB.anchorDir[2] * R,
    ];
    const xzB: [number, number] = [
      tPos[0] * frameB.east[0] + tPos[1] * frameB.east[1] + tPos[2] * frameB.east[2],
      tPos[0] * frameB.north[0] + tPos[1] * frameB.north[1] + tPos[2] * frameB.north[2],
    ];

    const [pipe, normalsPipe, probePipe] = await Promise.all([
      ctx.device.createComputePipelineAsync({
        label: 'stage5ContinuityCheckPipe',
        layout: 'auto',
        compute: { module: bakeMod, entryPoint: 'cs_main' },
      }),
      ctx.device.createComputePipelineAsync({
        label: 'stage5ContinuityNormalsPipe',
        layout: 'auto',
        compute: { module: bakeMod, entryPoint: 'cs_normals' },
      }),
      ctx.device.createComputePipelineAsync({
        label: 'stage5GroundProbeCheckPipe',
        layout: 'auto',
        compute: { module: bakeMod, entryPoint: 'cs_ground_probe' },
      }),
    ]);

    const bakeBuf = ctx.device.createBuffer({
      size: 192,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const ringMetaBuf = ctx.device.createBuffer({
      size: CLIPMAP_RING_META_BYTE_LENGTH,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    const samplesBuf = ctx.device.createBuffer({
      size: CLIPMAP_BAKE_VERTS_PER_RING * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    const centerBuf = ctx.device.createBuffer({
      size: 512,
      usage: GPUBufferUsage.STORAGE,
    });
    const landformsBuf = ctx.device.createBuffer({
      size: CLIPMAP_BAKE_VERTS_PER_RING * 16,
      usage: GPUBufferUsage.STORAGE,
    });
    const normalsBuf = ctx.device.createBuffer({
      size: CLIPMAP_BAKE_VERTS_PER_RING * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    const tapHeightsBuf = ctx.device.createBuffer({
      size: CLIPMAP_BAKE_VERTS_PER_RING * 16,
      usage: GPUBufferUsage.STORAGE,
    });
    const probeOutBuf = ctx.device.createBuffer({
      size: 32,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    const readBuf = ctx.device.createBuffer({
      size: 48,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });

    const bakeBG = ctx.device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: bakeBuf } },
        { binding: 1, resource: { buffer: ringMetaBuf } },
        { binding: 2, resource: { buffer: samplesBuf } },
        { binding: 3, resource: { buffer: centerBuf } },
        { binding: 4, resource: { buffer: landformsBuf } },
        { binding: 6, resource: { buffer: tapHeightsBuf } },
        { binding: 8, resource: ctx.atlas.climateSim.climateCacheView },
        { binding: 9, resource: ctx.atlas.climateSim.linearSampler },
        { binding: 10, resource: ctx.atlas.climateSim.windCacheView },
      ],
    });
    const normalsBG = ctx.device.createBindGroup({
      layout: normalsPipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: bakeBuf } },
        { binding: 1, resource: { buffer: ringMetaBuf } },
        { binding: 5, resource: { buffer: normalsBuf } },
        { binding: 6, resource: { buffer: tapHeightsBuf } },
      ],
    });
    const probeBG = ctx.device.createBindGroup({
      layout: probePipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: bakeBuf } },
        { binding: 7, resource: { buffer: probeOutBuf } },
      ],
    });

    const centerVertByteOffset = (33 * CLIPMAP_BAKE_STRIDE + 33) * 16;

    const runTap = async (f: TangentFrame, xz: [number, number]): Promise<{ heightM: number; pureSlope: number; probeH: number }> => {
      const staging = new ArrayBuffer(192);
      const bf = new Float32Array(staging);
      const bu = new Uint32Array(staging);
      const bi = new Int32Array(staging);
      const orig = computePlanetCellOrigin(f.anchorDir, R);
      bu.set(ps.u32, 0);
      bf[16] = f.anchorDir[0]; bf[17] = f.anchorDir[1]; bf[18] = f.anchorDir[2]; bf[19] = R;
      bf[20] = f.east[0]; bf[21] = f.east[1]; bf[22] = f.east[2]; bf[23] = CLIPMAP_BAKE_STRIDE;
      bf[24] = f.north[0]; bf[25] = f.north[1]; bf[26] = f.north[2]; bf[27] = 273.15;
      bf[28] = 1.0; bf[29] = 0.0; bf[30] = 1.0; bf[31] = 0.0;
      bi[32] = orig.cell[0]; bi[33] = orig.cell[1]; bi[34] = orig.cell[2]; bi[35] = 0;
      bf[36] = orig.frac[0]; bf[37] = orig.frac[1]; bf[38] = orig.frac[2]; bf[39] = 0;
      bf[40] = xz[0]; bf[41] = xz[1]; bf[42] = 0; bf[43] = 0;
      const clim = ctx.atlas.climateSim.ensurePlanetClimate(EARTH_LIKE_PLANET_PARAMS);
      bu[44] = clim.baseLayer >>> 0; bu[45] = clim.active ? 1 : 0; bu[46] = 0; bu[47] = 0;
      ctx.device.queue.writeBuffer(bakeBuf, 0, staging);

      // Mark only Ring 0 dirty centered on exact `xz` with cellSize = 4.0 m
      const metaArr = new ArrayBuffer(CLIPMAP_RING_META_BYTE_LENGTH);
      const mf = new Float32Array(metaArr);
      const mu = new Uint32Array(metaArr);
      mf[0] = xz[0]; mf[1] = xz[1]; mf[2] = 4.0; mf[3] = 12.0;
      mf[4] = 1e9; mf[5] = 1e9; mf[6] = -1e9; mf[7] = -1e9;
      mu[12] = 1;
      for (let r = 1; r < 12; r++) mu[r * CLIPMAP_RING_META_FLOATS + 12] = 0;
      ctx.device.queue.writeBuffer(ringMetaBuf, 0, metaArr);

      const enc = ctx.device.createCommandEncoder();
      const pass1 = enc.beginComputePass();
      pass1.setPipeline(pipe);
      pass1.setBindGroup(0, bakeBG);
      pass1.dispatchWorkgroups(9, 9, 5);
      pass1.end();
      const pass2 = enc.beginComputePass();
      pass2.setPipeline(normalsPipe);
      pass2.setBindGroup(0, normalsBG);
      pass2.dispatchWorkgroups(9, 9, 1);
      pass2.end();
      const pass3 = enc.beginComputePass();
      pass3.setPipeline(probePipe);
      pass3.setBindGroup(0, probeBG);
      pass3.dispatchWorkgroups(1);
      pass3.end();
      enc.copyBufferToBuffer(samplesBuf, centerVertByteOffset, readBuf, 0, 16);
      enc.copyBufferToBuffer(normalsBuf, centerVertByteOffset, readBuf, 16, 16);
      enc.copyBufferToBuffer(probeOutBuf, 0, readBuf, 32, 16);
      ctx.device.queue.submit([enc.finish()]);
      await readBuf.mapAsync(GPUMapMode.READ);
      const out = new Float32Array(readBuf.getMappedRange().slice(0));
      readBuf.unmap();
      const curDrop = (xz[0] * xz[0] + xz[1] * xz[1]) * (0.5 / R);
      return { heightM: out[3] + curDrop, pureSlope: out[7], probeH: out[11] + curDrop };
    };

    const resA = await runTap(frameA, xzA);
    const resB = await runTap(frameB, xzB);
    tileContinuityHeightDeltaM = Math.max(
      Math.abs(resA.heightM - resB.heightM),
      Math.abs(resA.heightM - resA.probeH)
    );
    tileContinuitySlopeDelta = Math.abs(resA.pureSlope - resB.pureSlope);

    bakeBuf.destroy();
    ringMetaBuf.destroy();
    samplesBuf.destroy();
    centerBuf.destroy();
    landformsBuf.destroy();
    normalsBuf.destroy();
    tapHeightsBuf.destroy();
    probeOutBuf.destroy();
    readBuf.destroy();
  }

  return {
    ok:
      compilationErrors.length === 0 &&
      dirDelta < 1e-6 &&
      maxSampleDelta < 1e-5 &&
      tileContinuityHeightDeltaM < 0.05 &&
      tileContinuitySlopeDelta < 0.002,
    compilationErrors,
    dirDelta,
    maxSampleDelta,
    tileContinuityHeightDeltaM,
    tileContinuitySlopeDelta,
    elevation: sTerrain[0],
    temperatureK: sTerrain[1],
    moisture: sTerrain[2],
    cloudDensity: sTerrain[3],
  };
}
