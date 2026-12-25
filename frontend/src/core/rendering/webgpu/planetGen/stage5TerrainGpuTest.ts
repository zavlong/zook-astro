/**
 * Zook Astro — Stage 5 Terrain WGSL Compilation & Point Parity GPU Self-Test
 *
 * Lazily invoked via `window.__runStage5TerrainParityTest()` in headless Chrome.
 * Verifies:
 *   1. Both `terrainSkyDome.wgsl` and `terrainPatch.wgsl` compile cleanly with zero WGSL errors.
 *   2. `samplePlanet(anchorDir, params)` via `createTangentFrameFromLatLon(12.5, 42.0)`
 *      matches `queryPlanetPointGpu(12.5, 42.0, ...)` within `< 1e-5`.
 */

import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import terrainPatchComputeWgsl from './terrainPatchCompute.wgsl?raw';
import terrainPatchWgsl from './terrainPatch.wgsl?raw';
import terrainSkyDomeWgsl from './terrainSkyDome.wgsl?raw';
import terrainTreesWgsl from './terrainTrees.wgsl?raw';
import terrainWaterWgsl from './terrainWater.wgsl?raw';
import { EARTH_LIKE_PLANET_PARAMS, createPlanetParamsBuffer, packPlanetParams } from './planetParams';
import { getSharedPlanetGpu, latLonDegToDir3D } from './sharedPlanetGpu';
import { createTangentFrameFromLatLon } from './terrainFloatingOrigin';

export interface Stage5TerrainParityResult {
  ok: boolean;
  compilationErrors: string[];
  dirDelta: number;
  maxSampleDelta: number;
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
      elevation: 0,
      temperatureK: 0,
      moisture: 0,
      cloudDensity: 0,
    };
  }

  const compilationErrors: string[] = [];
  const checkMod = async (label: string, code: string) => {
    const mod = ctx.device.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    for (const m of info.messages) {
      if (m.type === 'error') {
        compilationErrors.push(`${label} L${m.lineNum}:${m.linePos} ${m.message}`);
      }
    }
  };

  await Promise.all([
    checkMod('stage5SkyDomeCheck', `${samplePlanetWgsl}\n${terrainSkyDomeWgsl}`),
    checkMod('stage5TerrainBakeCheck', `${samplePlanetWgsl}\n${terrainPatchComputeWgsl}`),
    checkMod('stage5TerrainPatchCheck', `${samplePlanetWgsl}\n${terrainPatchWgsl}`),
    checkMod('stage5TreesCheck', `${samplePlanetWgsl}\n${terrainTreesWgsl}`),
    checkMod('stage5WaterCheck', `${samplePlanetWgsl}\n${terrainWaterWgsl}`),
  ]);

  const lat = 12.5;
  const lon = 42.0;
  const dAtlas = latLonDegToDir3D(lat, lon);
  const frame = createTangentFrameFromLatLon(lat, lon);
  const dirDelta = Math.hypot(
    dAtlas[0] - frame.anchorDir[0],
    dAtlas[1] - frame.anchorDir[1],
    dAtlas[2] - frame.anchorDir[2]
  );

  // Evaluate both directions on GPU via the shared point-query pipeline
  const params = { ...EARTH_LIKE_PLANET_PARAMS, planetSeed: 0xdeadbeef };
  const ps = createPlanetParamsBuffer();
  packPlanetParams(params, ps);

  const evalDir = async (dir: readonly [number, number, number]): Promise<Float32Array> => {
    ctx.stagingQueryU32.set(ps.u32, 0);
    ctx.stagingQueryF32[16] = dir[0];
    ctx.stagingQueryF32[17] = dir[1];
    ctx.stagingQueryF32[18] = dir[2];
    ctx.stagingQueryF32[19] = 0;
    ctx.device.queue.writeBuffer(ctx.pointUniformBuf, 0, ctx.stagingQueryBuf);
    const enc = ctx.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(ctx.pointPipeline);
    pass.setBindGroup(0, ctx.pointBindGroup);
    pass.dispatchWorkgroups(1);
    pass.end();
    enc.copyBufferToBuffer(ctx.pointOutBuf, 0, ctx.pointReadBuf, 0, 16);
    ctx.device.queue.submit([enc.finish()]);
    await ctx.pointReadBuf.mapAsync(GPUMapMode.READ);
    const out = new Float32Array(ctx.pointReadBuf.getMappedRange().slice(0));
    ctx.pointReadBuf.unmap();
    return out;
  };

  const sAtlas = await evalDir(dAtlas);
  const sTerrain = await evalDir(frame.anchorDir);
  const maxSampleDelta = Math.max(
    Math.abs(sAtlas[0] - sTerrain[0]),
    Math.abs(sAtlas[1] - sTerrain[1]),
    Math.abs(sAtlas[2] - sTerrain[2]),
    Math.abs(sAtlas[3] - sTerrain[3])
  );

  return {
    ok: compilationErrors.length === 0 && dirDelta < 1e-6 && maxSampleDelta < 1e-5,
    compilationErrors,
    dirDelta,
    maxSampleDelta,
    elevation: sTerrain[0],
    temperatureK: sTerrain[1],
    moisture: sTerrain[2],
    cloudDensity: sTerrain[3],
  };
}
