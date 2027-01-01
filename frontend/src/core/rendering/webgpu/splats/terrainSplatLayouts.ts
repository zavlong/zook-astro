/**
 * Zook Astro — Explicit WebGPU Bind Group Layouts for Ground Splat Pipelines
 *
 * Keeps `terrainSplatsPipeline.ts` compact and guarantees zero `'auto'` layout
 * mismatches while staying strictly `<= 7` storage buffers per shader stage.
 */

export interface GroundSplatBindGroupLayouts {
  canopyEmitBGL: GPUBindGroupLayout;
  terrainEmitBGL: GPUBindGroupLayout;
  surfaceRenderBGL: GPUBindGroupLayout;
  cloudEmitBGL: GPUBindGroupLayout;
  cloudSortBGL: GPUBindGroupLayout;
  cloudRenderBGL: GPUBindGroupLayout;
}

export function createGroundSplatLayouts(device: GPUDevice): GroundSplatBindGroupLayouts {
  const C = GPUShaderStage.COMPUTE;
  const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const V = GPUShaderStage.VERTEX;

  const canopyEmitBGL = device.createBindGroupLayout({
    label: 'splatCanopyEmitBGL',
    entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: C, buffer: { type: 'uniform' } },
      { binding: 2, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 4, visibility: C, buffer: { type: 'storage' } },
      { binding: 5, visibility: C, buffer: { type: 'storage' } },
      { binding: 6, visibility: C, buffer: { type: 'storage' } },
    ],
  });
  const terrainEmitBGL = device.createBindGroupLayout({
    label: 'splatTerrainEmitBGL',
    entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: C, buffer: { type: 'uniform' } },
      { binding: 2, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 4, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 5, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 6, visibility: C, buffer: { type: 'storage' } },
      { binding: 7, visibility: C, buffer: { type: 'storage' } },
    ],
  });
  const surfaceRenderBGL = device.createBindGroupLayout({
    label: 'splatSurfaceRenderBGL',
    entries: [
      { binding: 0, visibility: VF, buffer: { type: 'uniform' } },
      { binding: 1, visibility: VF, buffer: { type: 'uniform' } },
      { binding: 7, visibility: V, buffer: { type: 'read-only-storage' } },
    ],
  });
  const cloudEmitBGL = device.createBindGroupLayout({
    label: 'splatCloudEmitBGL',
    entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: C, buffer: { type: 'uniform' } },
      { binding: 2, visibility: C, buffer: { type: 'storage' } },
      { binding: 3, visibility: C, buffer: { type: 'storage' } },
      { binding: 4, visibility: C, buffer: { type: 'storage' } },
      { binding: 5, visibility: C, buffer: { type: 'storage' } },
    ],
  });
  const cloudSortBGL = device.createBindGroupLayout({
    label: 'splatCloudSortBGL',
    entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: C, buffer: { type: 'storage' } },
    ],
  });
  const cloudRenderBGL = device.createBindGroupLayout({
    label: 'splatCloudRenderBGL',
    entries: [
      { binding: 0, visibility: VF, buffer: { type: 'uniform' } },
      { binding: 1, visibility: VF, buffer: { type: 'uniform' } },
      { binding: 6, visibility: V, buffer: { type: 'read-only-storage' } },
      { binding: 7, visibility: V, buffer: { type: 'read-only-storage' } },
    ],
  });

  return { canopyEmitBGL, terrainEmitBGL, surfaceRenderBGL, cloudEmitBGL, cloudSortBGL, cloudRenderBGL };
}
