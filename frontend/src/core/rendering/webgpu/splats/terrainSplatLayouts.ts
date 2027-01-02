/**
 * Zook Astro — Explicit WebGPU Bind Group Layouts for True 3DGS Engine
 *
 * Zero `'auto'` layouts across all emit, EWA projection, 3-pass 8-bit LSD radix
 * sort, and soft premultiplied-alpha render passes. Every stage strictly respects
 * `<= 7` storage buffers (below WebGPU's 8-buffer per-stage minimum limit).
 */

export interface GroundSplatBindGroupLayouts {
  /** Terrain surface, grass, atmo dust & sky cloud emitters (7 storage buffers, bindings 2..8). */
  terrainEmitBGL: GPUBindGroupLayout;
  /** Colony road/plaza/suburb mask baker (`rgba8unorm` storage texture, 1 read-only storage buffer). */
  cityMaskBakeBGL: GPUBindGroupLayout;
  /** Alias for `terrainEmitBGL` used by `terrainAtmoDustAndClouds.wgsl`. */
  atmoEmitBGL: GPUBindGroupLayout;
  /** LOD0/LOD1 branch-tip tree canopy & wood emitters (7 storage buffers, bindings 2..6, 9, 10). */
  canopyEmitBGL: GPUBindGroupLayout;
  /** Boulder collar scree, pebbles, moss & snow fillet emitter (5 storage buffers, bindings 2..6). */
  rockScreeEmitBGL: GPUBindGroupLayout;
  /** Reset, prepare-project, and finalize-projection passes (5 storage buffers, bindings 1..5). */
  ewaResetFinalizeBGL: GPUBindGroupLayout;
  /** EWA 3D-to-2D covariance projection & compaction (7 storage buffers, bindings 2, 6..11). */
  ewaProjectBGL: GPUBindGroupLayout;
  /** Radix sort histogram pass (3 storage buffers, bindings 1..3). */
  radixHistBGL: GPUBindGroupLayout;
  /** Blelloch 512-element prefix scan & block-sum add passes (3 storage buffers, bindings 1, 4, 5). */
  radixScanBGL: GPUBindGroupLayout;
  /** Bank-conflict-free bitmask rank reorder pass (6 storage buffers, bindings 1, 2, 6..9). */
  radixReorderBGL: GPUBindGroupLayout;
  /** Sorted soft premultiplied-alpha Reverse-Z render pass (2 vertex storage buffers). */
  splatRenderBGL: GPUBindGroupLayout;
}

export function createGroundSplatLayouts(device: GPUDevice): GroundSplatBindGroupLayouts {
  const C = GPUShaderStage.COMPUTE;
  const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const V = GPUShaderStage.VERTEX;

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
      { binding: 8, visibility: C, buffer: { type: 'storage' } },
      { binding: 9, visibility: C, texture: { sampleType: 'float' } },
      { binding: 10, visibility: C, sampler: { type: 'filtering' } },
      { binding: 11, visibility: C, texture: { sampleType: 'float' } },
    ],
  });

  const cityMaskBakeBGL = device.createBindGroupLayout({
    label: 'splatCityMaskBakeBGL',
    entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: C, buffer: { type: 'uniform' } },
      { binding: 3, visibility: C, storageTexture: { access: 'write-only', format: 'rgba8unorm' } },
    ],
  });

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
      { binding: 7, visibility: C, texture: { sampleType: 'float' } },
      { binding: 8, visibility: C, sampler: { type: 'filtering' } },
      { binding: 9, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 10, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 11, visibility: C, texture: { sampleType: 'float' } },
    ],
  });

  const rockScreeEmitBGL = device.createBindGroupLayout({
    label: 'splatRockScreeEmitBGL',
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

  const ewaResetFinalizeBGL = device.createBindGroupLayout({
    label: 'splatEwaResetFinalizeBGL',
    entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: C, buffer: { type: 'storage' } },
      { binding: 2, visibility: C, buffer: { type: 'storage' } },
      { binding: 3, visibility: C, buffer: { type: 'storage' } },
      { binding: 4, visibility: C, buffer: { type: 'storage' } },
      { binding: 5, visibility: C, buffer: { type: 'storage' } },
    ],
  });

  const ewaProjectBGL = device.createBindGroupLayout({
    label: 'splatEwaProjectBGL',
    entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 2, visibility: C, buffer: { type: 'storage' } },
      { binding: 6, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 7, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 8, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 9, visibility: C, buffer: { type: 'storage' } },
      { binding: 10, visibility: C, buffer: { type: 'storage' } },
      { binding: 11, visibility: C, buffer: { type: 'storage' } },
    ],
  });

  const radixHistBGL = device.createBindGroupLayout({
    label: 'splatRadixHistBGL',
    entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: C, buffer: { type: 'storage' } },
    ],
  });

  const radixScanBGL = device.createBindGroupLayout({
    label: 'splatRadixScanBGL',
    entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 4, visibility: C, buffer: { type: 'storage' } },
      { binding: 5, visibility: C, buffer: { type: 'storage' } },
    ],
  });

  const radixReorderBGL = device.createBindGroupLayout({
    label: 'splatRadixReorderBGL',
    entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } },
      { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 6, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 7, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 8, visibility: C, buffer: { type: 'storage' } },
      { binding: 9, visibility: C, buffer: { type: 'storage' } },
    ],
  });

  const splatRenderBGL = device.createBindGroupLayout({
    label: 'splatRenderBGL',
    entries: [
      { binding: 0, visibility: VF, buffer: { type: 'uniform' } },
      { binding: 1, visibility: V, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: V, buffer: { type: 'read-only-storage' } },
    ],
  });

  return {
    terrainEmitBGL,
    cityMaskBakeBGL,
    atmoEmitBGL: terrainEmitBGL,
    canopyEmitBGL,
    rockScreeEmitBGL,
    ewaResetFinalizeBGL,
    ewaProjectBGL,
    radixHistBGL,
    radixScanBGL,
    radixReorderBGL,
    splatRenderBGL,
  };
}
