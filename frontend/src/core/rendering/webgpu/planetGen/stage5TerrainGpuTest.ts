/**
 * Zook Astro — Stage 5 SDF Terrain, Volumetric Cloud & Prop WGSL Parity Self-Test
 *
 * Lazily invoked via `window.__runStage5TerrainParityTest()` in headless Chrome.
 * Verifies:
 *   1. All SDF terrain, volumetric cloud, analytical water, sky dome, and prop WGSL
 *      shaders compile cleanly with zero errors.
 *   2. `samplePlanet(anchorDir, params)` via `createTangentFrameFromLatLon(12.5, 42.0)`
 *      matches `queryPlanetPointGpu(12.5, 42.0, ...)` within `< 1e-5`.
 *   3. Two neighboring tangent-frame anchors (`frameA` and `frameB = advance(+64 m, 0)`)
 *      evaluating the same planet point via `terrainSdfAccel.wgsl` agree in pure radial
 *      height and central-difference slope, and `cs_probe_sdf` produces finite 3D SDF data.
 */

import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import planetCellNoiseWgsl from './planetCellNoise.wgsl?raw';
import terrainGroundMaterialsWgsl from './terrainGroundMaterials.wgsl?raw';
import terrainCityFieldWgsl from './terrainCityField.wgsl?raw';
import terrainSdfFieldWgsl from './terrainSdfField.wgsl?raw';
import terrainCloudFieldWgsl from './terrainCloudField.wgsl?raw';
import terrainSdfAccelWgsl from './terrainSdfAccel.wgsl?raw';
import terrainSdfRaymarchWgsl from './terrainSdfRaymarch.wgsl?raw';
import terrainSkyDomeWgsl from './terrainSkyDome.wgsl?raw';
import terrainVolumetricCloudsWgsl from './terrainVolumetricClouds.wgsl?raw';
import terrainLeafAtlasComputeWgsl from './terrainLeafAtlasCompute.wgsl?raw';
import terrainTreesWgsl from './terrainTrees.wgsl?raw';
import terrainRocksIceWgsl from './terrainRocksIce.wgsl?raw';
import terrainMarineFloraWgsl from './terrainMarineFlora.wgsl?raw';
import terrainShrubsWgsl from './terrainShrubs.wgsl?raw';
import terrainCitiesWgsl from './terrainCities.wgsl?raw';
import terrainWaterWgsl from './terrainWater.wgsl?raw';
import { EARTH_LIKE_PLANET_PARAMS, createPlanetParamsBuffer, packPlanetParams } from './planetParams';
import { SETTLEMENT_BUFFER_BYTE_LENGTH } from './planetCityField';
import { getSharedPlanetGpu, latLonDegToDir3D } from './sharedPlanetGpu';
import {
  SDF_ACCEL_RING_COUNT,
  SDF_ACCEL_STRIDE,
  SDF_ACCEL_TOTAL_VERTS,
  SDF_ACCEL_VERTS_PER_RING,
  SDF_BAKE_UNIFORMS_BYTE_LENGTH,
  SDF_PROBE_BYTE_LENGTH,
  SDF_RING_META_BYTE_LENGTH,
  packSdfBakeUniforms,
  packSdfRingMeta,
  updateSdfAccelRings,
} from './terrainSdfAccel';
import {
  advanceAndRecenterTangentFrame,
  computePlanetCellOrigin,
  createTangentFrameFromLatLon,
  parseSdfProbeReadback,
  type TangentFrame,
} from './terrainFloatingOrigin';

export interface Stage5TerrainParityResult {
  ok: boolean;
  compilationErrors: string[];
  dirDelta: number;
  maxSampleDelta: number;
  tileContinuityHeightDeltaM: number;
  tileContinuitySlopeDelta: number;
  probeFloorFinite: boolean;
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
      probeFloorFinite: false,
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

  const baseHeader = `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainCityFieldWgsl}`;
  const sdfHeader = `${baseHeader}\n${terrainSdfFieldWgsl}`;

  const [, accelMod] = await Promise.all([
    checkMod('stage5SkyDomeCheck', `${samplePlanetWgsl}\n${terrainSkyDomeWgsl}`),
    checkMod('stage5SdfAccelCheck', `${sdfHeader}\n${terrainSdfAccelWgsl}`),
    checkMod(
      'stage5SdfRaymarchCheck',
      `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainGroundMaterialsWgsl}\n${terrainCityFieldWgsl}\n${terrainSdfFieldWgsl}\n${terrainCloudFieldWgsl}\n${terrainSdfRaymarchWgsl}`
    ),
    checkMod(
      'stage5VolumetricCloudsCheck',
      `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainCloudFieldWgsl}\n${terrainVolumetricCloudsWgsl}`
    ),
    checkMod('stage5LeafAtlasCheck', terrainLeafAtlasComputeWgsl),
    checkMod('stage5TreesCheck', `${sdfHeader}\n${terrainTreesWgsl}`),
    checkMod('stage5RocksIceCheck', `${sdfHeader}\n${terrainRocksIceWgsl}`),
    checkMod('stage5MarineFloraCheck', `${sdfHeader}\n${terrainMarineFloraWgsl}`),
    checkMod('stage5ShrubsCheck', `${sdfHeader}\n${terrainShrubsWgsl}`),
    checkMod('stage5CitiesCheck', `${sdfHeader}\n${terrainCitiesWgsl}`),
    checkMod('stage5WaterCheck', `${sdfHeader}\n${terrainCloudFieldWgsl}\n${terrainWaterWgsl}`),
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

  let tileContinuityHeightDeltaM = Infinity;
  let tileContinuitySlopeDelta = Infinity;
  let probeFloorFinite = false;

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
    const denom = dirA[0] * frameB.anchorDir[0] + dirA[1] * frameB.anchorDir[1] + dirA[2] * frameB.anchorDir[2];
    const tPos: [number, number, number] = [
      dirA[0] * (R / denom) - frameB.anchorDir[0] * R,
      dirA[1] * (R / denom) - frameB.anchorDir[1] * R,
      dirA[2] * (R / denom) - frameB.anchorDir[2] * R,
    ];
    const xzB: [number, number] = [
      tPos[0] * frameB.east[0] + tPos[1] * frameB.east[1] + tPos[2] * frameB.east[2],
      tPos[0] * frameB.north[0] + tPos[1] * frameB.north[1] + tPos[2] * frameB.north[2],
    ];

    const [bakePipe, boundsPipe, probePipe] = await Promise.all([
      ctx.device.createComputePipelineAsync({ label: 'stage5SdfBakeCheckPipe', layout: 'auto', compute: { module: accelMod, entryPoint: 'cs_bake_sdf_accel' } }),
      ctx.device.createComputePipelineAsync({ label: 'stage5SdfBoundsCheckPipe', layout: 'auto', compute: { module: accelMod, entryPoint: 'cs_build_sdf_bounds' } }),
      ctx.device.createComputePipelineAsync({ label: 'stage5SdfProbeCheckPipe', layout: 'auto', compute: { module: accelMod, entryPoint: 'cs_probe_sdf' } }),
    ]);

    const U = GPUBufferUsage;
    const bakeBuf = ctx.device.createBuffer({ size: SDF_BAKE_UNIFORMS_BYTE_LENGTH, usage: U.UNIFORM | U.COPY_DST });
    const ringMetaBuf = ctx.device.createBuffer({ size: SDF_RING_META_BYTE_LENGTH, usage: U.STORAGE | U.COPY_DST });
    const boundsBuf = ctx.device.createBuffer({ size: SDF_ACCEL_TOTAL_VERTS * 16, usage: U.STORAGE | U.COPY_SRC });
    const climateBuf = ctx.device.createBuffer({ size: SDF_ACCEL_TOTAL_VERTS * 16, usage: U.STORAGE });
    const landformBuf = ctx.device.createBuffer({ size: SDF_ACCEL_TOTAL_VERTS * 16, usage: U.STORAGE });
    const scratchBuf = ctx.device.createBuffer({ size: SDF_ACCEL_TOTAL_VERTS * 4, usage: U.STORAGE });
    const settlementBuf = ctx.device.createBuffer({ size: SETTLEMENT_BUFFER_BYTE_LENGTH, usage: U.STORAGE | U.COPY_DST });
    const probeOutBuf = ctx.device.createBuffer({ size: SDF_PROBE_BYTE_LENGTH, usage: U.STORAGE | U.COPY_SRC });
    const readBuf = ctx.device.createBuffer({ size: 16 + SDF_PROBE_BYTE_LENGTH, usage: U.MAP_READ | U.COPY_DST });

    const bakeBG = ctx.device.createBindGroup({
      layout: bakePipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: bakeBuf } },
        { binding: 1, resource: { buffer: ringMetaBuf } },
        { binding: 2, resource: { buffer: boundsBuf } },
        { binding: 3, resource: { buffer: climateBuf } },
        { binding: 4, resource: { buffer: landformBuf } },
        { binding: 5, resource: { buffer: scratchBuf } },
      ],
    });
    const boundsBG = ctx.device.createBindGroup({
      layout: boundsPipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: bakeBuf } },
        { binding: 1, resource: { buffer: ringMetaBuf } },
        { binding: 2, resource: { buffer: boundsBuf } },
        { binding: 3, resource: { buffer: climateBuf } },
        { binding: 5, resource: { buffer: scratchBuf } },
        { binding: 7, resource: { buffer: settlementBuf } },
      ],
    });
    const probeBG = ctx.device.createBindGroup({
      layout: probePipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: bakeBuf } },
        { binding: 1, resource: { buffer: ringMetaBuf } },
        { binding: 2, resource: { buffer: boundsBuf } },
        { binding: 3, resource: { buffer: climateBuf } },
        { binding: 6, resource: { buffer: probeOutBuf } },
      ],
    });

    const centerByteOffset = (32 * SDF_ACCEL_STRIDE + 32) * 16;
    const wg = Math.ceil(SDF_ACCEL_STRIDE / 8);

    const runTap = async (f: TangentFrame, xz: [number, number]): Promise<{ heightM: number; slope: number; probeOk: boolean }> => {
      const staging = new ArrayBuffer(SDF_BAKE_UNIFORMS_BYTE_LENGTH);
      const orig = computePlanetCellOrigin(f.anchorDir, R);
      packSdfBakeUniforms(
        {
          anchorDir: f.anchorDir,
          planetRadiusM: R,
          east: f.east,
          north: f.north,
          colonyIntensity: 0.0,
          freezingK: 273.15,
          hasLiquid: true,
          isNoSurface: false,
          pressureBar: 1.0,
          isMolten: false,
          anchorCell: orig.cell,
          anchorFrac: orig.frac,
          cityCount: 0,
          floatingMode: 0.0,
          camOffsetEastM: xz[0],
          camOffsetNorthM: xz[1],
          currentFeetAltM: 0.0,
          camEyeAltM: 1.7,
          volumetricCaveDistM: 2500.0,
          eyeHeightM: 1.7,
          feetInitialized: false,
        },
        ps.u32,
        new Float32Array(staging),
        new Uint32Array(staging),
        new Int32Array(staging)
      );
      ctx.device.queue.writeBuffer(bakeBuf, 0, staging);

      const metaArr = new ArrayBuffer(SDF_RING_META_BYTE_LENGTH);
      const upd = updateSdfAccelRings(xz[0], xz[1], null, false);
      for (let r = 0; r < SDF_ACCEL_RING_COUNT; r++) {
        upd.rings[r].snapEastM = xz[0];
        upd.rings[r].snapNorthM = xz[1];
        upd.rings[r].dirty = r === 0;
      }
      packSdfRingMeta(upd.rings, new Float32Array(metaArr), new Uint32Array(metaArr));
      ctx.device.queue.writeBuffer(ringMetaBuf, 0, metaArr);

      const enc = ctx.device.createCommandEncoder();
      const p1 = enc.beginComputePass();
      p1.setPipeline(bakePipe);
      p1.setBindGroup(0, bakeBG);
      p1.dispatchWorkgroups(wg, wg, SDF_ACCEL_RING_COUNT);
      p1.end();
      const p2 = enc.beginComputePass();
      p2.setPipeline(boundsPipe);
      p2.setBindGroup(0, boundsBG);
      p2.dispatchWorkgroups(wg, wg, SDF_ACCEL_RING_COUNT);
      p2.end();
      const p3 = enc.beginComputePass();
      p3.setPipeline(probePipe);
      p3.setBindGroup(0, probeBG);
      p3.dispatchWorkgroups(1, 1, 1);
      p3.end();
      enc.copyBufferToBuffer(boundsBuf, centerByteOffset, readBuf, 0, 16);
      enc.copyBufferToBuffer(probeOutBuf, 0, readBuf, 16, SDF_PROBE_BYTE_LENGTH);
      ctx.device.queue.submit([enc.finish()]);
      await readBuf.mapAsync(GPUMapMode.READ);
      const out = new Float32Array(readBuf.getMappedRange().slice(0));
      readBuf.unmap();
      const parsed = parseSdfProbeReadback(out.subarray(4, 40));
      return {
        heightM: out[2],
        slope: out[3],
        probeOk: Number.isFinite(parsed.centerFloorAltM) && Number.isFinite(parsed.ceilingAltM) && SDF_ACCEL_VERTS_PER_RING === 4225,
      };
    };

    const resA = await runTap(frameA, xzA);
    const resB = await runTap(frameB, xzB);
    tileContinuityHeightDeltaM = Math.abs(resA.heightM - resB.heightM);
    tileContinuitySlopeDelta = Math.abs(resA.slope - resB.slope);
    probeFloorFinite = resA.probeOk && resB.probeOk;

    bakeBuf.destroy();
    ringMetaBuf.destroy();
    boundsBuf.destroy();
    climateBuf.destroy();
    landformBuf.destroy();
    scratchBuf.destroy();
    settlementBuf.destroy();
    probeOutBuf.destroy();
    readBuf.destroy();
  }

  return {
    ok:
      compilationErrors.length === 0 &&
      dirDelta < 1e-6 &&
      maxSampleDelta < 1e-5 &&
      tileContinuityHeightDeltaM < 0.05 &&
      tileContinuitySlopeDelta < 0.005 &&
      probeFloorFinite,
    compilationErrors,
    dirDelta,
    maxSampleDelta,
    tileContinuityHeightDeltaM,
    tileContinuitySlopeDelta,
    probeFloorFinite,
    elevation: sTerrain[0],
    temperatureK: sTerrain[1],
    moisture: sTerrain[2],
    cloudDensity: sTerrain[3],
  };
}
