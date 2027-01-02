/**
 * Zook Astro — Race-Free Road Corridor & Urban Plaza Terrain Grading Runner
 *
 * Encapsulates `terrainRoadGrade.wgsl` (`cs_grade_city_terrain`) using 5 storage buffers
 * (strictly `<= 7`) so `terrainPatchCompute.wgsl` stays untouched. Runs right after
 * `cs_bake_normals` whenever a dirty clipmap ring overlaps a colony.
 */

import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import terrainCityFieldWgsl from './terrainCityField.wgsl?raw';
import terrainRoadGradeWgsl from './terrainRoadGrade.wgsl?raw';

const ROAD_GRADE_RING_COUNT = 6;
const ROAD_GRADE_VERTS_PER_RING = 4489;
const ROAD_GRADE_RAW_BYTES = 12 * ROAD_GRADE_VERTS_PER_RING * 16; // 861,888 B

export interface RoadGradePipeline {
  bgl: GPUBindGroupLayout;
  pipeline: GPUComputePipeline;
}

export interface RoadGradeState {
  rawBuf: GPUBuffer;
  bindGroup: GPUBindGroup;
}

const roadGradePipeCache = new WeakMap<GPUDevice, Promise<RoadGradePipeline | null>>();

export function getOrCreateRoadGradePipeline(device: GPUDevice): Promise<RoadGradePipeline | null> {
  const existing = roadGradePipeCache.get(device);
  if (existing) return existing;
  const p = (async (): Promise<RoadGradePipeline | null> => {
    try {
      const mod = device.createShaderModule({
        label: 'terrainRoadGradeMod',
        code: `${samplePlanetWgsl}\n${terrainCityFieldWgsl}\n${terrainRoadGradeWgsl}`,
      });
      const info = await mod.getCompilationInfo();
      const errs = info.messages.filter((m) => m.type === 'error');
      if (errs.length > 0) {
        console.error('[roadGrade] WGSL errors:\n' + errs.map((m) => `L${m.lineNum}: ${m.message}`).join('\n'));
        return null;
      }
      const C = GPUShaderStage.COMPUTE;
      const bgl = device.createBindGroupLayout({
        label: 'terrainRoadGradeBGL',
        entries: [
          { binding: 0, visibility: C, buffer: { type: 'uniform' } },
          { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
          { binding: 2, visibility: C, buffer: { type: 'read-only-storage' } },
          { binding: 3, visibility: C, buffer: { type: 'read-only-storage' } },
          { binding: 4, visibility: C, buffer: { type: 'storage' } },
          { binding: 5, visibility: C, buffer: { type: 'storage' } },
        ],
      });
      const pipeline = await device.createComputePipelineAsync({
        label: 'terrainRoadGradePipeline',
        layout: device.createPipelineLayout({ bindGroupLayouts: [bgl] }),
        compute: { module: mod, entryPoint: 'cs_grade_city_terrain' },
      });
      return { bgl, pipeline };
    } catch (err) {
      console.error('[roadGrade] Failed to compile road grade pipeline:', err);
      return null;
    }
  })();
  roadGradePipeCache.set(device, p);
  return p;
}

export function createRoadGradeState(
  device: GPUDevice,
  pipe: RoadGradePipeline,
  terrainBuf: GPUBuffer,
  ringMetaBuf: GPUBuffer,
  settlementBuf: GPUBuffer,
  bakedSamplesBuf: GPUBuffer,
  bakedNormalsBuf: GPUBuffer
): RoadGradeState {
  const rawBuf = device.createBuffer({
    label: 'terrainBakedSamplesRawBuf',
    size: ROAD_GRADE_RAW_BYTES,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const bindGroup = device.createBindGroup({
    layout: pipe.bgl,
    entries: [
      { binding: 0, resource: { buffer: terrainBuf } },
      { binding: 1, resource: { buffer: ringMetaBuf } },
      { binding: 2, resource: { buffer: settlementBuf } },
      { binding: 3, resource: { buffer: rawBuf } },
      { binding: 4, resource: { buffer: bakedSamplesBuf } },
      { binding: 5, resource: { buffer: bakedNormalsBuf } },
    ],
  });
  return { rawBuf, bindGroup };
}

export function dispatchRoadGrade(
  enc: GPUCommandEncoder,
  pipe: RoadGradePipeline,
  state: RoadGradeState,
  bakedSamplesBuf: GPUBuffer
): void {
  enc.copyBufferToBuffer(bakedSamplesBuf, 0, state.rawBuf, 0, ROAD_GRADE_RAW_BYTES);
  const pass = enc.beginComputePass();
  pass.setPipeline(pipe.pipeline);
  pass.setBindGroup(0, state.bindGroup);
  pass.dispatchWorkgroups(9, 9, ROAD_GRADE_RING_COUNT);
  pass.end();
}

export function destroyRoadGradeState(state: RoadGradeState | null | undefined): void {
  state?.rawBuf.destroy();
}
