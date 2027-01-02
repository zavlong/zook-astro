/**
 * Zook Astro — Stage 5 GPU-Driven Prop Pipeline (Trees, Rocks, Icebergs)
 *
 * Encapsulates cached startup resources (1-shot 512×512 procedural leaf atlas,
 * 10 Reverse-Z compute/render pipelines, static mesh atlases) and per-canvas
 * GPU-indirect buffers (zero CPU readbacks).
 */

import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import planetCellNoiseWgsl from './planetCellNoise.wgsl?raw';
import terrainWindFieldWgsl from '../splats/terrainWindField.wgsl?raw';
import terrainLeafAtlasComputeWgsl from './terrainLeafAtlasCompute.wgsl?raw';
import terrainTreesWgsl from './terrainTrees.wgsl?raw';
import terrainRocksIceWgsl from './terrainRocksIce.wgsl?raw';
import terrainMarineFloraWgsl from './terrainMarineFlora.wgsl?raw';
import terrainShrubsWgsl from './terrainShrubs.wgsl?raw';
import terrainCityFieldWgsl from './terrainCityField.wgsl?raw';
import terrainCitiesWgsl from './terrainCities.wgsl?raw';
import terrainDomeShellWgsl from './terrainDomeShell.wgsl?raw';
import { getOrCreateCityPbr, type CityPbrResources } from './cityPbrTextures';
import { getOrCreatePlanetaryPbr, type PlanetaryPbrResources } from './planetaryPbrTextures';
import { buildEnvLightWgsl, getOrCreateSharedEnvLightingResources, type SharedEnvLightingResources } from './terrainSkyIbl';
import type { SharedPlanetGpuDevice } from './sharedPlanetGpu';
import {
  CITY_INSTANCE_STRIDE,
  CITY_MAX_PER_VARIANT,
  CITY_VARIANT_COUNT,
  DOME_MAX_INSTANCES,
  createProceduralCityAtlasMeshes,
  createTranslucentDomeShellMeshes,
} from './terrainCityMesh';
import {
  SHRUB_INSTANCE_STRIDE,
  SHRUB_MAX_PER_VARIANT,
  SHRUB_VARIANT_COUNT,
  createProceduralShrubAtlasMeshes,
} from './terrainShrubMesh';
import {
  MARINE_INSTANCE_STRIDE,
  MARINE_MAX_PER_VARIANT,
  MARINE_VARIANT_COUNT,
  createProceduralMarineFloraAtlasMeshes,
} from './terrainMarineFloraMesh';
import {
  TREE_ARCHETYPE_COUNT,
  TREE_MAX_PER_ARCHETYPE,
  TREE_VERTEX_STRIDE,
  createBiomeTreeAtlasMeshes,
  type BiomeTreeSpeciesRange,
} from './terrainTreeMesh';
import {
  ICEBERG_INSTANCE_STRIDE,
  ICEBERG_MAX_PER_VARIANT,
  ICEBERG_VARIANT_COUNT,
  PROP_VERTEX_STRIDE,
  ROCK_INSTANCE_STRIDE,
  ROCK_MAX_PER_VARIANT,
  ROCK_VARIANT_COUNT,
  createProceduralIcebergAtlasMeshes,
  createProceduralRockAtlasMeshes,
  type PropVariantRange,
} from './terrainRockIceMesh';

export interface SharedPropResources {
  pbrMaps: PlanetaryPbrResources;
  cityPbrMaps: CityPbrResources;
  envLightRes: SharedEnvLightingResources;
  leafAtlasTex: GPUTexture;
  leafAtlasSampler: GPUSampler;
  treePlacePipeline: GPUComputePipeline;
  treeLod0Pipeline: GPURenderPipeline;
  treeLod1Pipeline: GPURenderPipeline;
  treeLod2Pipeline: GPURenderPipeline;
  rockPlacePipeline: GPUComputePipeline;
  rockLod0Pipeline: GPURenderPipeline;
  rockLod1Pipeline: GPURenderPipeline;
  icePlacePipeline: GPUComputePipeline;
  iceLod0Pipeline: GPURenderPipeline;
  iceLod1Pipeline: GPURenderPipeline;
  marinePlacePipeline: GPUComputePipeline;
  marineLod0Pipeline: GPURenderPipeline;
  marineLod1Pipeline: GPURenderPipeline;
  shrubPlacePipeline: GPUComputePipeline;
  shrubLod0Pipeline: GPURenderPipeline;
  shrubLod1Pipeline: GPURenderPipeline;
  cityPlacePipeline: GPUComputePipeline;
  cityLod0Pipeline: GPURenderPipeline;
  cityLod1Pipeline: GPURenderPipeline;
  domePlacePipeline: GPUComputePipeline;
  domeCollarLod0Pipeline: GPURenderPipeline;
  domeCollarLod1Pipeline: GPURenderPipeline;
  domeGlassBackLod0Pipeline: GPURenderPipeline;
  domeGlassFrontLod0Pipeline: GPURenderPipeline;
  domeGlassBackLod1Pipeline: GPURenderPipeline;
  domeGlassFrontLod1Pipeline: GPURenderPipeline;

  treeLod0VBuf: GPUBuffer;
  treeLod0IBuf: GPUBuffer;
  treeLod0Ranges: ReadonlyArray<BiomeTreeSpeciesRange>;
  treeLod1VBuf: GPUBuffer;
  treeLod1IBuf: GPUBuffer;
  treeLod1Ranges: ReadonlyArray<BiomeTreeSpeciesRange>;
  treeLod2VBuf: GPUBuffer;
  treeLod2IBuf: GPUBuffer;
  treeLod2Ranges: ReadonlyArray<BiomeTreeSpeciesRange>;

  rockLod0VBuf: GPUBuffer;
  rockLod0IBuf: GPUBuffer;
  rockLod0Ranges: ReadonlyArray<PropVariantRange>;
  rockLod1VBuf: GPUBuffer;
  rockLod1IBuf: GPUBuffer;
  rockLod1Ranges: ReadonlyArray<PropVariantRange>;

  iceLod0VBuf: GPUBuffer;
  iceLod0IBuf: GPUBuffer;
  iceLod0Ranges: ReadonlyArray<PropVariantRange>;
  iceLod1VBuf: GPUBuffer;
  iceLod1IBuf: GPUBuffer;
  iceLod1Ranges: ReadonlyArray<PropVariantRange>;

  marineLod0VBuf: GPUBuffer;
  marineLod0IBuf: GPUBuffer;
  marineLod0Ranges: ReadonlyArray<PropVariantRange>;
  marineLod1VBuf: GPUBuffer;
  marineLod1IBuf: GPUBuffer;
  marineLod1Ranges: ReadonlyArray<PropVariantRange>;

  shrubLod0VBuf: GPUBuffer;
  shrubLod0IBuf: GPUBuffer;
  shrubLod0Ranges: ReadonlyArray<PropVariantRange>;
  shrubLod1VBuf: GPUBuffer;
  shrubLod1IBuf: GPUBuffer;
  shrubLod1Ranges: ReadonlyArray<PropVariantRange>;

  cityLod0VBuf: GPUBuffer;
  cityLod0IBuf: GPUBuffer;
  cityLod0Ranges: ReadonlyArray<PropVariantRange>;
  cityLod1VBuf: GPUBuffer;
  cityLod1IBuf: GPUBuffer;
  cityLod1Ranges: ReadonlyArray<PropVariantRange>;
  domeLod0VBuf: GPUBuffer;
  domeLod0IBuf: GPUBuffer;
  domeLod0Ranges: ReadonlyArray<PropVariantRange>;
  domeLod1VBuf: GPUBuffer;
  domeLod1IBuf: GPUBuffer;
  domeLod1Ranges: ReadonlyArray<PropVariantRange>;
}

export interface CanvasPropState {
  treeInstancesBuf: GPUBuffer;
  treeIndirectBuf: GPUBuffer;
  treeIndirectResetU32: Uint32Array;
  rockInstancesBuf: GPUBuffer;
  rockIndirectBuf: GPUBuffer;
  rockIndirectResetU32: Uint32Array;
  iceInstancesBuf: GPUBuffer;
  iceIndirectBuf: GPUBuffer;
  iceIndirectResetU32: Uint32Array;
  marineInstancesBuf: GPUBuffer;
  marineIndirectBuf: GPUBuffer;
  marineIndirectResetU32: Uint32Array;
  shrubInstancesBuf: GPUBuffer;
  shrubIndirectBuf: GPUBuffer;
  shrubIndirectResetU32: Uint32Array;
  cityInstancesBuf: GPUBuffer;
  cityIndirectBuf: GPUBuffer;
  cityIndirectResetU32: Uint32Array;
  cityFootprintGridBuf: GPUBuffer;

  treePlaceBG: GPUBindGroup;
  treeLod0BGs: GPUBindGroup[];
  treeLod1BGs: GPUBindGroup[];
  treeLod2BGs: GPUBindGroup[];
  rockPlaceBG: GPUBindGroup;
  rockLod0BGs: GPUBindGroup[];
  rockLod1BGs: GPUBindGroup[];
  icePlaceBG: GPUBindGroup;
  iceLod0BGs: GPUBindGroup[];
  iceLod1BGs: GPUBindGroup[];
  marinePlaceBG: GPUBindGroup;
  marineLod0BGs: GPUBindGroup[];
  marineLod1BGs: GPUBindGroup[];
  shrubPlaceBG: GPUBindGroup;
  shrubLod0BGs: GPUBindGroup[];
  shrubLod1BGs: GPUBindGroup[];
  cityPlaceBG: GPUBindGroup;
  cityLod0BGs: GPUBindGroup[];
  cityLod1BGs: GPUBindGroup[];
  domeInstancesBuf: GPUBuffer;
  domeIndirectBuf: GPUBuffer;
  domeIndirectResetU32: Uint32Array;
  domePlaceBG: GPUBindGroup;
  domeLod0BG: GPUBindGroup;
  domeLod1BG: GPUBindGroup;
}

function makeBuf(device: GPUDevice, label: string, data: ArrayBufferView, usage: GPUBufferUsageFlags): GPUBuffer {
  const buf = device.createBuffer({ label, size: data.byteLength, usage: usage | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(buf, 0, data.buffer, data.byteOffset, data.byteLength);
  return buf;
}

function fillIndirectArgs(
  out: Uint32Array,
  slotOffset: number,
  ranges: ReadonlyArray<{ firstIndex: number; indexCount: number }>
): void {
  for (let i = 0; i < ranges.length; i++) {
    const b = (slotOffset + i) * 5;
    out[b + 0] = ranges[i].indexCount;
    out[b + 1] = 0;
    out[b + 2] = ranges[i].firstIndex;
    out[b + 3] = 0;
    out[b + 4] = 0;
  }
}

export async function createSharedPropResources(
  ctx: SharedPlanetGpuDevice,
  compileShaderOrThrow: (device: GPUDevice, label: string, code: string) => Promise<GPUShaderModule>
): Promise<SharedPropResources> {
  const device = ctx.device;
  const envG2 = buildEnvLightWgsl(2);
  const [leafMod, treeMod, rockIceMod, marineMod, shrubMod, cityMod, envLightRes] = await Promise.all([
    compileShaderOrThrow(device, 'terrainLeafAtlasComputeModule', terrainLeafAtlasComputeWgsl),
    compileShaderOrThrow(
      device,
      'terrainTreesModule',
      `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainWindFieldWgsl}\n${terrainCityFieldWgsl}\n${envG2}${terrainTreesWgsl}`
    ),
    compileShaderOrThrow(
      device,
      'terrainRocksIceModule',
      `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainCityFieldWgsl}\n${envG2}${terrainRocksIceWgsl}`
    ),
    compileShaderOrThrow(
      device,
      'terrainMarineFloraModule',
      `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainMarineFloraWgsl}`
    ),
    compileShaderOrThrow(
      device,
      'terrainShrubsModule',
      `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainCityFieldWgsl}\n${terrainShrubsWgsl}`
    ),
    compileShaderOrThrow(
      device,
      'terrainCitiesModule',
      `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainCityFieldWgsl}\n${envG2}${terrainCitiesWgsl}\n${terrainDomeShellWgsl}`
    ),
    getOrCreateSharedEnvLightingResources(device),
  ]);
  if (!envLightRes) throw new Error('Failed to initialize shared env lighting resources for props');

  const treeVertexLayout: GPUVertexBufferLayout = {
    arrayStride: TREE_VERTEX_STRIDE,
    attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' },
      { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32x2' },
      { shaderLocation: 3, offset: 32, format: 'float32x2' },
    ],
  };

  const propVertexLayout: GPUVertexBufferLayout = {
    arrayStride: PROP_VERTEX_STRIDE,
    attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' },
      { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32x2' },
    ],
  };

  const revZDepth: GPUDepthStencilState = {
    format: 'depth32float',
    depthWriteEnabled: true,
    depthCompare: 'greater',
  };

  const yieldFrame = (): Promise<void> =>
    new Promise((resolve) =>
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(() => resolve())
        : setTimeout(resolve, 0)
    );

  const pbrMaps = getOrCreatePlanetaryPbr(device);
  const cityPbrMaps = getOrCreateCityPbr(device);
  const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const V = GPUShaderStage.VERTEX;
  const F = GPUShaderStage.FRAGMENT;
  const treeLod01Group0BGL = device.createBindGroupLayout({
    label: 'treeLod01Group0BGL',
    entries: [
      { binding: 0, visibility: VF, buffer: { type: 'uniform' } },
      { binding: 1, visibility: V, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: F, texture: { sampleType: 'float' } },
      { binding: 3, visibility: F, sampler: { type: 'filtering' } },
    ],
  });
  const treeLod2Group0BGL = device.createBindGroupLayout({
    label: 'treeLod2Group0BGL',
    entries: [
      { binding: 0, visibility: VF, buffer: { type: 'uniform' } },
      { binding: 1, visibility: V, buffer: { type: 'read-only-storage' } },
    ],
  });
  const rockRenderGroup0BGL = device.createBindGroupLayout({
    label: 'rockRenderGroup0BGL',
    entries: [
      { binding: 0, visibility: VF, buffer: { type: 'uniform' } },
      { binding: 9, visibility: V, buffer: { type: 'read-only-storage' } },
    ],
  });
  const iceRenderGroup0BGL = device.createBindGroupLayout({
    label: 'iceRenderGroup0BGL',
    entries: [
      { binding: 0, visibility: VF, buffer: { type: 'uniform' } },
      { binding: 10, visibility: V, buffer: { type: 'read-only-storage' } },
    ],
  });
  const cityRenderGroup0BGL = device.createBindGroupLayout({
    label: 'cityRenderGroup0BGL',
    entries: [
      { binding: 0, visibility: VF, buffer: { type: 'uniform' } },
      { binding: 7, visibility: V, buffer: { type: 'read-only-storage' } },
    ],
  });
  const domeRenderGroup0BGL = device.createBindGroupLayout({
    label: 'domeRenderGroup0BGL',
    entries: [
      { binding: 0, visibility: VF, buffer: { type: 'uniform' } },
      { binding: 11, visibility: V, buffer: { type: 'read-only-storage' } },
    ],
  });
  const treeLod01PL = device.createPipelineLayout({ bindGroupLayouts: [treeLod01Group0BGL, pbrMaps.bgl, envLightRes.envLightBGL] });
  const treeLod2PL = device.createPipelineLayout({ bindGroupLayouts: [treeLod2Group0BGL, pbrMaps.bgl, envLightRes.envLightBGL] });
  const rockRenderPL = device.createPipelineLayout({ bindGroupLayouts: [rockRenderGroup0BGL, pbrMaps.bgl, envLightRes.envLightBGL] });
  const iceRenderPL = device.createPipelineLayout({ bindGroupLayouts: [iceRenderGroup0BGL, pbrMaps.bgl, envLightRes.envLightBGL] });
  const cityRenderPL = device.createPipelineLayout({ bindGroupLayouts: [cityRenderGroup0BGL, cityPbrMaps.bgl, envLightRes.envLightBGL] });
  const domeRenderPL = device.createPipelineLayout({ bindGroupLayouts: [domeRenderGroup0BGL, cityPbrMaps.bgl, envLightRes.envLightBGL] });

  // Batch 1: Leaf atlas & Trees
  const [
    leafGenPipeline,
    treePlacePipeline,
    treeLod0Pipeline,
    treeLod1Pipeline,
    treeLod2Pipeline,
  ] = await Promise.all([
    device.createComputePipelineAsync({
      label: 'terrainLeafAtlasGenPipeline',
      layout: 'auto',
      compute: { module: leafMod, entryPoint: 'cs_gen_leaf_atlas' },
    }),
    device.createComputePipelineAsync({
      label: 'terrainTreePlacePipeline',
      layout: 'auto',
      compute: { module: treeMod, entryPoint: 'cs_place_trees' },
    }),
    // LOD0 alpha-masked leaf cards: cullMode 'none', NEVER alpha-blended
    device.createRenderPipelineAsync({
      label: 'terrainTreeLod0Pipeline',
      layout: treeLod01PL,
      vertex: { module: treeMod, entryPoint: 'vs_tree_lod0', buffers: [treeVertexLayout] },
      fragment: { module: treeMod, entryPoint: 'fs_tree_lod0', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: revZDepth,
    }),
    // LOD1 intermediate simplified leaf cards: double-sided alpha-masked, NEVER alpha-blended
    device.createRenderPipelineAsync({
      label: 'terrainTreeLod1Pipeline',
      layout: treeLod01PL,
      vertex: { module: treeMod, entryPoint: 'vs_tree_lod1', buffers: [treeVertexLayout] },
      fragment: { module: treeMod, entryPoint: 'fs_tree_lod1', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: revZDepth,
    }),
    // LOD2 pure opaque grounded impostors (zero `discard` -> Early-Z enabled!)
    device.createRenderPipelineAsync({
      label: 'terrainTreeLod2Pipeline',
      layout: treeLod2PL,
      vertex: { module: treeMod, entryPoint: 'vs_tree_lod2', buffers: [treeVertexLayout] },
      fragment: { module: treeMod, entryPoint: 'fs_tree_opaque', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'back' },
      depthStencil: revZDepth,
    }),
  ]);
  await yieldFrame();

  // Batch 2: Rocks & Icebergs
  const [
    rockPlacePipeline,
    rockLod0Pipeline,
    rockLod1Pipeline,
    icePlacePipeline,
    iceLod0Pipeline,
    iceLod1Pipeline,
  ] = await Promise.all([
    device.createComputePipelineAsync({
      label: 'terrainRockPlacePipeline',
      layout: 'auto',
      compute: { module: rockIceMod, entryPoint: 'cs_place_rocks' },
    }),
    device.createRenderPipelineAsync({
      label: 'terrainRockLod0Pipeline',
      layout: rockRenderPL,
      vertex: { module: rockIceMod, entryPoint: 'vs_rock_lod0', buffers: [propVertexLayout] },
      fragment: { module: rockIceMod, entryPoint: 'fs_rock', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'back' },
      depthStencil: revZDepth,
    }),
    device.createRenderPipelineAsync({
      label: 'terrainRockLod1Pipeline',
      layout: rockRenderPL,
      vertex: { module: rockIceMod, entryPoint: 'vs_rock_lod1', buffers: [propVertexLayout] },
      fragment: { module: rockIceMod, entryPoint: 'fs_rock', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'back' },
      depthStencil: revZDepth,
    }),
    device.createComputePipelineAsync({
      label: 'terrainIcePlacePipeline',
      layout: 'auto',
      compute: { module: rockIceMod, entryPoint: 'cs_place_icebergs' },
    }),
    device.createRenderPipelineAsync({
      label: 'terrainIceLod0Pipeline',
      layout: iceRenderPL,
      vertex: { module: rockIceMod, entryPoint: 'vs_iceberg_lod0', buffers: [propVertexLayout] },
      fragment: { module: rockIceMod, entryPoint: 'fs_iceberg', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'back' },
      depthStencil: revZDepth,
    }),
    device.createRenderPipelineAsync({
      label: 'terrainIceLod1Pipeline',
      layout: iceRenderPL,
      vertex: { module: rockIceMod, entryPoint: 'vs_iceberg_lod1', buffers: [propVertexLayout] },
      fragment: { module: rockIceMod, entryPoint: 'fs_iceberg', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'back' },
      depthStencil: revZDepth,
    }),
  ]);
  await yieldFrame();

  // Batch 3: Marine Flora & Shrubs
  const [
    marinePlacePipeline,
    marineLod0Pipeline,
    marineLod1Pipeline,
    shrubPlacePipeline,
    shrubLod0Pipeline,
    shrubLod1Pipeline,
  ] = await Promise.all([
    device.createComputePipelineAsync({
      label: 'terrainMarinePlacePipeline',
      layout: 'auto',
      compute: { module: marineMod, entryPoint: 'cs_place_marine_flora' },
    }),
    device.createRenderPipelineAsync({
      label: 'terrainMarineLod0Pipeline',
      layout: 'auto',
      vertex: { module: marineMod, entryPoint: 'vs_marine_lod0', buffers: [propVertexLayout] },
      fragment: { module: marineMod, entryPoint: 'fs_marine', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: revZDepth,
    }),
    device.createRenderPipelineAsync({
      label: 'terrainMarineLod1Pipeline',
      layout: 'auto',
      vertex: { module: marineMod, entryPoint: 'vs_marine_lod1', buffers: [propVertexLayout] },
      fragment: { module: marineMod, entryPoint: 'fs_marine', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: revZDepth,
    }),
    device.createComputePipelineAsync({
      label: 'terrainShrubPlacePipeline',
      layout: 'auto',
      compute: { module: shrubMod, entryPoint: 'cs_place_shrubs' },
    }),
    device.createRenderPipelineAsync({
      label: 'terrainShrubLod0Pipeline',
      layout: 'auto',
      vertex: { module: shrubMod, entryPoint: 'vs_shrub_lod0', buffers: [treeVertexLayout] },
      fragment: { module: shrubMod, entryPoint: 'fs_shrub_lod0', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: revZDepth,
    }),
    device.createRenderPipelineAsync({
      label: 'terrainShrubLod1Pipeline',
      layout: 'auto',
      vertex: { module: shrubMod, entryPoint: 'vs_shrub_lod1', buffers: [treeVertexLayout] },
      fragment: { module: shrubMod, entryPoint: 'fs_shrub_lod1', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: revZDepth,
    }),
  ]);
  await yieldFrame();

  // Batch 4: Cities & Domes
  const domeBlend: GPUBlendState = {
    color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
  };
  const domeGlassDepth: GPUDepthStencilState = {
    format: 'depth32float',
    depthWriteEnabled: false,
    depthCompare: 'greater',
  };
  const [
    cityPlacePipeline,
    cityLod0Pipeline,
    cityLod1Pipeline,
    domePlacePipeline,
    domeCollarLod0Pipeline,
    domeCollarLod1Pipeline,
    domeGlassBackLod0Pipeline,
    domeGlassFrontLod0Pipeline,
    domeGlassBackLod1Pipeline,
    domeGlassFrontLod1Pipeline,
  ] = await Promise.all([
    device.createComputePipelineAsync({
      label: 'terrainCityPlacePipeline',
      layout: 'auto',
      compute: { module: cityMod, entryPoint: 'cs_place_cities' },
    }),
    device.createRenderPipelineAsync({
      label: 'terrainCityLod0Pipeline',
      layout: cityRenderPL,
      vertex: { module: cityMod, entryPoint: 'vs_city_lod0', buffers: [propVertexLayout] },
      fragment: { module: cityMod, entryPoint: 'fs_city', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'back' },
      depthStencil: revZDepth,
    }),
    device.createRenderPipelineAsync({
      label: 'terrainCityLod1Pipeline',
      layout: cityRenderPL,
      vertex: { module: cityMod, entryPoint: 'vs_city_lod1', buffers: [propVertexLayout] },
      fragment: { module: cityMod, entryPoint: 'fs_city', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'back' },
      depthStencil: revZDepth,
    }),
    device.createComputePipelineAsync({
      label: 'terrainDomePlacePipeline',
      layout: 'auto',
      compute: { module: cityMod, entryPoint: 'cs_place_domes' },
    }),
    device.createRenderPipelineAsync({
      label: 'terrainDomeCollarLod0Pipeline',
      layout: domeRenderPL,
      vertex: { module: cityMod, entryPoint: 'vs_dome_lod0', buffers: [propVertexLayout] },
      fragment: { module: cityMod, entryPoint: 'fs_dome_collar', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: revZDepth,
    }),
    device.createRenderPipelineAsync({
      label: 'terrainDomeCollarLod1Pipeline',
      layout: domeRenderPL,
      vertex: { module: cityMod, entryPoint: 'vs_dome_lod1', buffers: [propVertexLayout] },
      fragment: { module: cityMod, entryPoint: 'fs_dome_collar', targets: [{ format: ctx.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: revZDepth,
    }),
    device.createRenderPipelineAsync({
      label: 'terrainDomeGlassBackLod0Pipeline',
      layout: domeRenderPL,
      vertex: { module: cityMod, entryPoint: 'vs_dome_lod0', buffers: [propVertexLayout] },
      fragment: { module: cityMod, entryPoint: 'fs_dome_glass', targets: [{ format: ctx.format, blend: domeBlend }] },
      primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'front' },
      depthStencil: domeGlassDepth,
    }),
    device.createRenderPipelineAsync({
      label: 'terrainDomeGlassFrontLod0Pipeline',
      layout: domeRenderPL,
      vertex: { module: cityMod, entryPoint: 'vs_dome_lod0', buffers: [propVertexLayout] },
      fragment: { module: cityMod, entryPoint: 'fs_dome_glass', targets: [{ format: ctx.format, blend: domeBlend }] },
      primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'back' },
      depthStencil: domeGlassDepth,
    }),
    device.createRenderPipelineAsync({
      label: 'terrainDomeGlassBackLod1Pipeline',
      layout: domeRenderPL,
      vertex: { module: cityMod, entryPoint: 'vs_dome_lod1', buffers: [propVertexLayout] },
      fragment: { module: cityMod, entryPoint: 'fs_dome_glass', targets: [{ format: ctx.format, blend: domeBlend }] },
      primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'front' },
      depthStencil: domeGlassDepth,
    }),
    device.createRenderPipelineAsync({
      label: 'terrainDomeGlassFrontLod1Pipeline',
      layout: domeRenderPL,
      vertex: { module: cityMod, entryPoint: 'vs_dome_lod1', buffers: [propVertexLayout] },
      fragment: { module: cityMod, entryPoint: 'fs_dome_glass', targets: [{ format: ctx.format, blend: domeBlend }] },
      primitive: { topology: 'triangle-list', frontFace: 'ccw', cullMode: 'back' },
      depthStencil: domeGlassDepth,
    }),
  ]);

  // Generate 1024×1024 procedural leaf-cluster atlas ONCE at startup
  const leafAtlasTex = device.createTexture({
    label: 'terrainLeafAtlas1024',
    size: [1024, 1024],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  });
  const leafAtlasSampler = device.createSampler({
    magFilter: 'linear',
    minFilter: 'linear',
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge',
  });
  const leafGenBG = device.createBindGroup({
    layout: leafGenPipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: leafAtlasTex.createView() }],
  });
  const enc = device.createCommandEncoder();
  const cPass = enc.beginComputePass();
  cPass.setPipeline(leafGenPipeline);
  cPass.setBindGroup(0, leafGenBG);
  cPass.dispatchWorkgroups(128, 128, 1);
  cPass.end();
  device.queue.submit([enc.finish()]);

  const trees = createBiomeTreeAtlasMeshes();
  await yieldFrame();
  const rocks = createProceduralRockAtlasMeshes();
  await yieldFrame();
  const ice = createProceduralIcebergAtlasMeshes();
  await yieldFrame();
  const marine = createProceduralMarineFloraAtlasMeshes();
  await yieldFrame();
  const shrubs = createProceduralShrubAtlasMeshes();
  await yieldFrame();
  const cities = createProceduralCityAtlasMeshes();
  await yieldFrame();
  const domes = createTranslucentDomeShellMeshes();

  return {
    pbrMaps,
    cityPbrMaps,
    envLightRes,
    leafAtlasTex,
    leafAtlasSampler,
    treePlacePipeline,
    treeLod0Pipeline,
    treeLod1Pipeline,
    treeLod2Pipeline,
    rockPlacePipeline,
    rockLod0Pipeline,
    rockLod1Pipeline,
    icePlacePipeline,
    iceLod0Pipeline,
    iceLod1Pipeline,
    marinePlacePipeline,
    marineLod0Pipeline,
    marineLod1Pipeline,
    shrubPlacePipeline,
    shrubLod0Pipeline,
    shrubLod1Pipeline,
    cityPlacePipeline,
    cityLod0Pipeline,
    cityLod1Pipeline,
    domePlacePipeline,
    domeCollarLod0Pipeline,
    domeCollarLod1Pipeline,
    domeGlassBackLod0Pipeline,
    domeGlassFrontLod0Pipeline,
    domeGlassBackLod1Pipeline,
    domeGlassFrontLod1Pipeline,

    treeLod0VBuf: makeBuf(device, 'treeLod0V', trees.lod0.vertices, GPUBufferUsage.VERTEX),
    treeLod0IBuf: makeBuf(device, 'treeLod0I', trees.lod0.indices, GPUBufferUsage.INDEX),
    treeLod0Ranges: trees.lod0.speciesRanges,
    treeLod1VBuf: makeBuf(device, 'treeLod1V', trees.lod1.vertices, GPUBufferUsage.VERTEX),
    treeLod1IBuf: makeBuf(device, 'treeLod1I', trees.lod1.indices, GPUBufferUsage.INDEX),
    treeLod1Ranges: trees.lod1.speciesRanges,
    treeLod2VBuf: makeBuf(device, 'treeLod2V', trees.lod2.vertices, GPUBufferUsage.VERTEX),
    treeLod2IBuf: makeBuf(device, 'treeLod2I', trees.lod2.indices, GPUBufferUsage.INDEX),
    treeLod2Ranges: trees.lod2.speciesRanges,

    rockLod0VBuf: makeBuf(device, 'rockLod0V', rocks.lod0.vertices, GPUBufferUsage.VERTEX),
    rockLod0IBuf: makeBuf(device, 'rockLod0I', rocks.lod0.indices, GPUBufferUsage.INDEX),
    rockLod0Ranges: rocks.lod0.variantRanges,
    rockLod1VBuf: makeBuf(device, 'rockLod1V', rocks.lod1.vertices, GPUBufferUsage.VERTEX),
    rockLod1IBuf: makeBuf(device, 'rockLod1I', rocks.lod1.indices, GPUBufferUsage.INDEX),
    rockLod1Ranges: rocks.lod1.variantRanges,

    iceLod0VBuf: makeBuf(device, 'iceLod0V', ice.lod0.vertices, GPUBufferUsage.VERTEX),
    iceLod0IBuf: makeBuf(device, 'iceLod0I', ice.lod0.indices, GPUBufferUsage.INDEX),
    iceLod0Ranges: ice.lod0.variantRanges,
    iceLod1VBuf: makeBuf(device, 'iceLod1V', ice.lod1.vertices, GPUBufferUsage.VERTEX),
    iceLod1IBuf: makeBuf(device, 'iceLod1I', ice.lod1.indices, GPUBufferUsage.INDEX),
    iceLod1Ranges: ice.lod1.variantRanges,

    marineLod0VBuf: makeBuf(device, 'marineLod0V', marine.lod0.vertices, GPUBufferUsage.VERTEX),
    marineLod0IBuf: makeBuf(device, 'marineLod0I', marine.lod0.indices, GPUBufferUsage.INDEX),
    marineLod0Ranges: marine.lod0.variantRanges,
    marineLod1VBuf: makeBuf(device, 'marineLod1V', marine.lod1.vertices, GPUBufferUsage.VERTEX),
    marineLod1IBuf: makeBuf(device, 'marineLod1I', marine.lod1.indices, GPUBufferUsage.INDEX),
    marineLod1Ranges: marine.lod1.variantRanges,

    shrubLod0VBuf: makeBuf(device, 'shrubLod0V', shrubs.lod0.vertices, GPUBufferUsage.VERTEX),
    shrubLod0IBuf: makeBuf(device, 'shrubLod0I', shrubs.lod0.indices, GPUBufferUsage.INDEX),
    shrubLod0Ranges: shrubs.lod0.variantRanges,
    shrubLod1VBuf: makeBuf(device, 'shrubLod1V', shrubs.lod1.vertices, GPUBufferUsage.VERTEX),
    shrubLod1IBuf: makeBuf(device, 'shrubLod1I', shrubs.lod1.indices, GPUBufferUsage.INDEX),
    shrubLod1Ranges: shrubs.lod1.variantRanges,

    cityLod0VBuf: makeBuf(device, 'cityLod0V', cities.lod0.vertices, GPUBufferUsage.VERTEX),
    cityLod0IBuf: makeBuf(device, 'cityLod0I', cities.lod0.indices, GPUBufferUsage.INDEX),
    cityLod0Ranges: cities.lod0.variantRanges,
    cityLod1VBuf: makeBuf(device, 'cityLod1V', cities.lod1.vertices, GPUBufferUsage.VERTEX),
    cityLod1IBuf: makeBuf(device, 'cityLod1I', cities.lod1.indices, GPUBufferUsage.INDEX),
    cityLod1Ranges: cities.lod1.variantRanges,
    domeLod0VBuf: makeBuf(device, 'domeLod0V', domes.lod0.vertices, GPUBufferUsage.VERTEX),
    domeLod0IBuf: makeBuf(device, 'domeLod0I', domes.lod0.indices, GPUBufferUsage.INDEX),
    domeLod0Ranges: domes.lod0.variantRanges,
    domeLod1VBuf: makeBuf(device, 'domeLod1V', domes.lod1.vertices, GPUBufferUsage.VERTEX),
    domeLod1IBuf: makeBuf(device, 'domeLod1I', domes.lod1.indices, GPUBufferUsage.INDEX),
    domeLod1Ranges: domes.lod1.variantRanges,
  };
}

export function createCanvasPropState(
  device: GPUDevice,
  res: SharedPropResources,
  terrainBuf: GPUBuffer,
  ringMetaBuf: GPUBuffer,
  bakedSamplesBuf: GPUBuffer,
  bakedLandformsBuf: GPUBuffer,
  bakedNormalsBuf: GPUBuffer,
  cityPointsBuf: GPUBuffer
): CanvasPropState {
  const TREE_SLICE = TREE_MAX_PER_ARCHETYPE * 32; // 131,072 B (256-aligned)
  const treeInstancesBuf = device.createBuffer({
    label: 'terrainTreeInstancesBuf',
    size: TREE_ARCHETYPE_COUNT * TREE_SLICE,
    usage: GPUBufferUsage.STORAGE,
  });
  const treeIndirectResetU32 = new Uint32Array(TREE_ARCHETYPE_COUNT * 3 * 5);
  fillIndirectArgs(treeIndirectResetU32, 0, res.treeLod0Ranges);
  fillIndirectArgs(treeIndirectResetU32, TREE_ARCHETYPE_COUNT, res.treeLod1Ranges);
  fillIndirectArgs(treeIndirectResetU32, TREE_ARCHETYPE_COUNT * 2, res.treeLod2Ranges);
  const treeIndirectBuf = device.createBuffer({
    label: 'terrainTreeIndirectBuf',
    size: treeIndirectResetU32.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
  });

  const ROCK_SLICE = ROCK_MAX_PER_VARIANT * ROCK_INSTANCE_STRIDE; // 98,304 B (256-aligned)
  const rockInstancesBuf = device.createBuffer({
    label: 'terrainRockInstancesBuf',
    size: ROCK_VARIANT_COUNT * ROCK_SLICE,
    usage: GPUBufferUsage.STORAGE,
  });
  const rockIndirectResetU32 = new Uint32Array(ROCK_VARIANT_COUNT * 2 * 5);
  fillIndirectArgs(rockIndirectResetU32, 0, res.rockLod0Ranges);
  fillIndirectArgs(rockIndirectResetU32, ROCK_VARIANT_COUNT, res.rockLod1Ranges);
  const rockIndirectBuf = device.createBuffer({
    label: 'terrainRockIndirectBuf',
    size: rockIndirectResetU32.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
  });

  const ICE_SLICE = ICEBERG_MAX_PER_VARIANT * ICEBERG_INSTANCE_STRIDE; // 65,536 B (256-aligned)
  const iceInstancesBuf = device.createBuffer({
    label: 'terrainIceInstancesBuf',
    size: ICEBERG_VARIANT_COUNT * ICE_SLICE,
    usage: GPUBufferUsage.STORAGE,
  });
  const iceIndirectResetU32 = new Uint32Array(ICEBERG_VARIANT_COUNT * 2 * 5);
  fillIndirectArgs(iceIndirectResetU32, 0, res.iceLod0Ranges);
  fillIndirectArgs(iceIndirectResetU32, ICEBERG_VARIANT_COUNT, res.iceLod1Ranges);
  const iceIndirectBuf = device.createBuffer({
    label: 'terrainIceIndirectBuf',
    size: iceIndirectResetU32.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
  });

  const MARINE_SLICE = MARINE_MAX_PER_VARIANT * MARINE_INSTANCE_STRIDE; // 98,304 B (256-aligned)
  const marineInstancesBuf = device.createBuffer({
    label: 'terrainMarineInstancesBuf',
    size: MARINE_VARIANT_COUNT * MARINE_SLICE,
    usage: GPUBufferUsage.STORAGE,
  });
  const marineIndirectResetU32 = new Uint32Array(MARINE_VARIANT_COUNT * 2 * 5);
  fillIndirectArgs(marineIndirectResetU32, 0, res.marineLod0Ranges);
  fillIndirectArgs(marineIndirectResetU32, MARINE_VARIANT_COUNT, res.marineLod1Ranges);
  const marineIndirectBuf = device.createBuffer({
    label: 'terrainMarineIndirectBuf',
    size: marineIndirectResetU32.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
  });

  const SHRUB_SLICE = SHRUB_MAX_PER_VARIANT * SHRUB_INSTANCE_STRIDE; // 131,072 B (256-aligned)
  const shrubInstancesBuf = device.createBuffer({
    label: 'terrainShrubInstancesBuf',
    size: SHRUB_VARIANT_COUNT * SHRUB_SLICE,
    usage: GPUBufferUsage.STORAGE,
  });
  const shrubIndirectResetU32 = new Uint32Array(SHRUB_VARIANT_COUNT * 2 * 5);
  fillIndirectArgs(shrubIndirectResetU32, 0, res.shrubLod0Ranges);
  fillIndirectArgs(shrubIndirectResetU32, SHRUB_VARIANT_COUNT, res.shrubLod1Ranges);
  const shrubIndirectBuf = device.createBuffer({
    label: 'terrainShrubIndirectBuf',
    size: shrubIndirectResetU32.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
  });

  const CITY_SLICE = CITY_MAX_PER_VARIANT * CITY_INSTANCE_STRIDE; // 819,200 B (256-aligned, full 160×160 grid ceiling)
  const cityInstancesBuf = device.createBuffer({
    label: 'terrainCityInstancesBuf',
    size: CITY_VARIANT_COUNT * CITY_SLICE,
    usage: GPUBufferUsage.STORAGE,
  });
  const cityIndirectResetU32 = new Uint32Array(CITY_VARIANT_COUNT * 2 * 5);
  fillIndirectArgs(cityIndirectResetU32, 0, res.cityLod0Ranges);
  fillIndirectArgs(cityIndirectResetU32, CITY_VARIANT_COUNT, res.cityLod1Ranges);
  const cityIndirectBuf = device.createBuffer({
    label: 'terrainCityIndirectBuf',
    size: cityIndirectResetU32.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
  });

  const domeInstancesBuf = device.createBuffer({
    label: 'terrainDomeInstancesBuf',
    size: DOME_MAX_INSTANCES * CITY_INSTANCE_STRIDE,
    usage: GPUBufferUsage.STORAGE,
  });
  const domeIndirectResetU32 = new Uint32Array(4 * 5);
  fillIndirectArgs(domeIndirectResetU32, 0, res.domeLod0Ranges);
  fillIndirectArgs(domeIndirectResetU32, 2, res.domeLod1Ranges);
  const domeIndirectBuf = device.createBuffer({
    label: 'terrainDomeIndirectBuf',
    size: domeIndirectResetU32.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
  });

  const cityFootprintGridBuf = device.createBuffer({
    label: 'terrainCityFootprintGridBuf',
    size: 160 * 160 * 16,
    usage: GPUBufferUsage.STORAGE,
  });

  const treePlaceBG = device.createBindGroup({
    layout: res.treePlacePipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: terrainBuf } },
      { binding: 1, resource: { buffer: ringMetaBuf } },
      { binding: 2, resource: { buffer: bakedSamplesBuf } },
      { binding: 3, resource: { buffer: bakedLandformsBuf } },
      { binding: 4, resource: { buffer: treeInstancesBuf } },
      { binding: 5, resource: { buffer: treeIndirectBuf } },
      { binding: 6, resource: { buffer: bakedNormalsBuf } },
      { binding: 7, resource: { buffer: cityPointsBuf } },
      { binding: 8, resource: { buffer: cityFootprintGridBuf } },
    ],
  });

  const leafView = res.leafAtlasTex.createView();
  const treeLod0BGs: GPUBindGroup[] = [];
  const treeLod1BGs: GPUBindGroup[] = [];
  const treeLod2BGs: GPUBindGroup[] = [];
  for (let a = 0; a < TREE_ARCHETYPE_COUNT; a++) {
    const sliceRes = { buffer: treeInstancesBuf, offset: a * TREE_SLICE, size: TREE_SLICE };
    treeLod0BGs.push(
      device.createBindGroup({
        layout: res.treeLod0Pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: terrainBuf } },
          { binding: 1, resource: sliceRes },
          { binding: 2, resource: leafView },
          { binding: 3, resource: res.leafAtlasSampler },
        ],
      })
    );
    treeLod1BGs.push(
      device.createBindGroup({
        layout: res.treeLod1Pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: terrainBuf } },
          { binding: 1, resource: sliceRes },
          { binding: 2, resource: leafView },
          { binding: 3, resource: res.leafAtlasSampler },
        ],
      })
    );
    treeLod2BGs.push(
      device.createBindGroup({
        layout: res.treeLod2Pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: terrainBuf } },
          { binding: 1, resource: sliceRes },
        ],
      })
    );
  }

  const rockPlaceBG = device.createBindGroup({
    layout: res.rockPlacePipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: terrainBuf } },
      { binding: 1, resource: { buffer: ringMetaBuf } },
      { binding: 2, resource: { buffer: bakedSamplesBuf } },
      { binding: 3, resource: { buffer: bakedLandformsBuf } },
      { binding: 4, resource: { buffer: bakedNormalsBuf } },
      { binding: 5, resource: { buffer: rockInstancesBuf } },
      { binding: 6, resource: { buffer: rockIndirectBuf } },
      { binding: 11, resource: { buffer: cityPointsBuf } },
      { binding: 12, resource: { buffer: cityFootprintGridBuf } },
    ],
  });
  const rockLod0BGs: GPUBindGroup[] = [];
  const rockLod1BGs: GPUBindGroup[] = [];
  for (let v = 0; v < ROCK_VARIANT_COUNT; v++) {
    const sliceRes = { buffer: rockInstancesBuf, offset: v * ROCK_SLICE, size: ROCK_SLICE };
    rockLod0BGs.push(
      device.createBindGroup({
        layout: res.rockLod0Pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: terrainBuf } },
          { binding: 9, resource: sliceRes },
        ],
      })
    );
    rockLod1BGs.push(
      device.createBindGroup({
        layout: res.rockLod1Pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: terrainBuf } },
          { binding: 9, resource: sliceRes },
        ],
      })
    );
  }

  const icePlaceBG = device.createBindGroup({
    layout: res.icePlacePipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: terrainBuf } },
      { binding: 1, resource: { buffer: ringMetaBuf } },
      { binding: 2, resource: { buffer: bakedSamplesBuf } },
      { binding: 7, resource: { buffer: iceInstancesBuf } },
      { binding: 8, resource: { buffer: iceIndirectBuf } },
    ],
  });
  const iceLod0BGs: GPUBindGroup[] = [];
  const iceLod1BGs: GPUBindGroup[] = [];
  for (let v = 0; v < ICEBERG_VARIANT_COUNT; v++) {
    const sliceRes = { buffer: iceInstancesBuf, offset: v * ICE_SLICE, size: ICE_SLICE };
    iceLod0BGs.push(
      device.createBindGroup({
        layout: res.iceLod0Pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: terrainBuf } },
          { binding: 10, resource: sliceRes },
        ],
      })
    );
    iceLod1BGs.push(
      device.createBindGroup({
        layout: res.iceLod1Pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: terrainBuf } },
          { binding: 10, resource: sliceRes },
        ],
      })
    );
  }

  const marinePlaceBG = device.createBindGroup({
    layout: res.marinePlacePipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: terrainBuf } },
      { binding: 1, resource: { buffer: ringMetaBuf } },
      { binding: 2, resource: { buffer: bakedSamplesBuf } },
      { binding: 3, resource: { buffer: bakedNormalsBuf } },
      { binding: 4, resource: { buffer: marineInstancesBuf } },
      { binding: 5, resource: { buffer: marineIndirectBuf } },
    ],
  });
  const marineLod0BGs: GPUBindGroup[] = [];
  const marineLod1BGs: GPUBindGroup[] = [];
  for (let v = 0; v < MARINE_VARIANT_COUNT; v++) {
    const sliceRes = { buffer: marineInstancesBuf, offset: v * MARINE_SLICE, size: MARINE_SLICE };
    marineLod0BGs.push(
      device.createBindGroup({
        layout: res.marineLod0Pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: terrainBuf } },
          { binding: 6, resource: sliceRes },
        ],
      })
    );
    marineLod1BGs.push(
      device.createBindGroup({
        layout: res.marineLod1Pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: terrainBuf } },
          { binding: 6, resource: sliceRes },
        ],
      })
    );
  }

  const shrubPlaceBG = device.createBindGroup({
    layout: res.shrubPlacePipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: terrainBuf } },
      { binding: 1, resource: { buffer: ringMetaBuf } },
      { binding: 2, resource: { buffer: bakedSamplesBuf } },
      { binding: 3, resource: { buffer: bakedLandformsBuf } },
      { binding: 4, resource: { buffer: shrubInstancesBuf } },
      { binding: 5, resource: { buffer: shrubIndirectBuf } },
      { binding: 6, resource: { buffer: bakedNormalsBuf } },
      { binding: 7, resource: { buffer: cityPointsBuf } },
      { binding: 8, resource: { buffer: cityFootprintGridBuf } },
    ],
  });
  const shrubLod0BGs: GPUBindGroup[] = [];
  const shrubLod1BGs: GPUBindGroup[] = [];
  for (let v = 0; v < SHRUB_VARIANT_COUNT; v++) {
    const sliceRes = { buffer: shrubInstancesBuf, offset: v * SHRUB_SLICE, size: SHRUB_SLICE };
    shrubLod0BGs.push(
      device.createBindGroup({
        layout: res.shrubLod0Pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: terrainBuf } },
          { binding: 1, resource: sliceRes },
          { binding: 2, resource: leafView },
          { binding: 3, resource: res.leafAtlasSampler },
        ],
      })
    );
    shrubLod1BGs.push(
      device.createBindGroup({
        layout: res.shrubLod1Pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: terrainBuf } },
          { binding: 1, resource: sliceRes },
          { binding: 2, resource: leafView },
          { binding: 3, resource: res.leafAtlasSampler },
        ],
      })
    );
  }

  const cityPlaceBG = device.createBindGroup({
    layout: res.cityPlacePipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: terrainBuf } },
      { binding: 1, resource: { buffer: ringMetaBuf } },
      { binding: 2, resource: { buffer: bakedSamplesBuf } },
      { binding: 3, resource: { buffer: bakedLandformsBuf } },
      { binding: 4, resource: { buffer: bakedNormalsBuf } },
      { binding: 5, resource: { buffer: cityInstancesBuf } },
      { binding: 6, resource: { buffer: cityIndirectBuf } },
      { binding: 8, resource: { buffer: cityPointsBuf } },
      { binding: 12, resource: { buffer: cityFootprintGridBuf } },
    ],
  });
  const cityLod0BGs: GPUBindGroup[] = [];
  const cityLod1BGs: GPUBindGroup[] = [];
  for (let v = 0; v < CITY_VARIANT_COUNT; v++) {
    const sliceRes = { buffer: cityInstancesBuf, offset: v * CITY_SLICE, size: CITY_SLICE };
    cityLod0BGs.push(
      device.createBindGroup({
        layout: res.cityLod0Pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: terrainBuf } },
          { binding: 7, resource: sliceRes },
        ],
      })
    );
    cityLod1BGs.push(
      device.createBindGroup({
        layout: res.cityLod1Pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: terrainBuf } },
          { binding: 7, resource: sliceRes },
        ],
      })
    );
  }

  const domePlaceBG = device.createBindGroup({
    layout: res.domePlacePipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: terrainBuf } },
      { binding: 1, resource: { buffer: ringMetaBuf } },
      { binding: 2, resource: { buffer: bakedSamplesBuf } },
      { binding: 8, resource: { buffer: cityPointsBuf } },
      { binding: 9, resource: { buffer: domeInstancesBuf } },
      { binding: 10, resource: { buffer: domeIndirectBuf } },
    ],
  });
  const domeLod0BG = device.createBindGroup({
    layout: res.domeCollarLod0Pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: terrainBuf } },
      { binding: 11, resource: { buffer: domeInstancesBuf } },
    ],
  });
  const domeLod1BG = device.createBindGroup({
    layout: res.domeCollarLod1Pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: terrainBuf } },
      { binding: 11, resource: { buffer: domeInstancesBuf } },
    ],
  });

  return {
    treeInstancesBuf,
    treeIndirectBuf,
    treeIndirectResetU32,
    rockInstancesBuf,
    rockIndirectBuf,
    rockIndirectResetU32,
    iceInstancesBuf,
    iceIndirectBuf,
    iceIndirectResetU32,
    marineInstancesBuf,
    marineIndirectBuf,
    marineIndirectResetU32,
    shrubInstancesBuf,
    shrubIndirectBuf,
    shrubIndirectResetU32,
    cityInstancesBuf,
    cityIndirectBuf,
    cityIndirectResetU32,
    cityFootprintGridBuf,
    treePlaceBG,
    treeLod0BGs,
    treeLod1BGs,
    treeLod2BGs,
    rockPlaceBG,
    rockLod0BGs,
    rockLod1BGs,
    icePlaceBG,
    iceLod0BGs,
    iceLod1BGs,
    marinePlaceBG,
    marineLod0BGs,
    marineLod1BGs,
    shrubPlaceBG,
    shrubLod0BGs,
    shrubLod1BGs,
    cityPlaceBG,
    cityLod0BGs,
    cityLod1BGs,
    domeInstancesBuf,
    domeIndirectBuf,
    domeIndirectResetU32,
    domePlaceBG,
    domeLod0BG,
    domeLod1BG,
  };
}

export function dispatchPropPlacement(
  device: GPUDevice,
  enc: GPUCommandEncoder,
  res: SharedPropResources,
  state: CanvasPropState,
  opts: {
    drawTrees: boolean;
    drawRocks: boolean;
    drawIcebergs: boolean;
    drawMarineFlora: boolean;
    drawCities?: boolean;
    treesDirty: boolean;
    rocksDirty: boolean;
  }
): void {
  // Dispatch city/rural placement FIRST so cityFootprintGrid is exact before trees, shrubs & rocks read it
  if (opts.drawCities && (opts.treesDirty || opts.rocksDirty)) {
    device.queue.writeBuffer(state.cityIndirectBuf, 0, state.cityIndirectResetU32.buffer);
    const pass = enc.beginComputePass();
    pass.setPipeline(res.cityPlacePipeline);
    pass.setBindGroup(0, state.cityPlaceBG);
    pass.dispatchWorkgroups(20, 20, 1);
    pass.end();

    device.queue.writeBuffer(state.domeIndirectBuf, 0, state.domeIndirectResetU32.buffer);
    const dPass = enc.beginComputePass();
    dPass.setPipeline(res.domePlacePipeline);
    dPass.setBindGroup(0, state.domePlaceBG);
    dPass.dispatchWorkgroups(1, 1, 1);
    dPass.end();
  }
  if (opts.drawTrees && opts.treesDirty) {
    device.queue.writeBuffer(state.treeIndirectBuf, 0, state.treeIndirectResetU32.buffer);
    const pass = enc.beginComputePass();
    pass.setPipeline(res.treePlacePipeline);
    pass.setBindGroup(0, state.treePlaceBG);
    pass.dispatchWorkgroups(24, 24, 1);
    pass.end();
  }
  if (opts.drawRocks && opts.rocksDirty) {
    device.queue.writeBuffer(state.rockIndirectBuf, 0, state.rockIndirectResetU32.buffer);
    const pass = enc.beginComputePass();
    pass.setPipeline(res.rockPlacePipeline);
    pass.setBindGroup(0, state.rockPlaceBG);
    pass.dispatchWorkgroups(20, 20, 1);
    pass.end();
  }
  if (opts.drawIcebergs && opts.treesDirty) {
    device.queue.writeBuffer(state.iceIndirectBuf, 0, state.iceIndirectResetU32.buffer);
    const pass = enc.beginComputePass();
    pass.setPipeline(res.icePlacePipeline);
    pass.setBindGroup(0, state.icePlaceBG);
    pass.dispatchWorkgroups(20, 20, 1);
    pass.end();
  }
  if (opts.drawMarineFlora && opts.rocksDirty) {
    device.queue.writeBuffer(state.marineIndirectBuf, 0, state.marineIndirectResetU32.buffer);
    const pass = enc.beginComputePass();
    pass.setPipeline(res.marinePlacePipeline);
    pass.setBindGroup(0, state.marinePlaceBG);
    pass.dispatchWorkgroups(20, 20, 1);
    pass.end();
  }
  if (opts.drawTrees && opts.rocksDirty) {
    device.queue.writeBuffer(state.shrubIndirectBuf, 0, state.shrubIndirectResetU32.buffer);
    const pass = enc.beginComputePass();
    pass.setPipeline(res.shrubPlacePipeline);
    pass.setBindGroup(0, state.shrubPlaceBG);
    pass.dispatchWorkgroups(20, 20, 1);
    pass.end();
  }
}

export function encodePropDraws(
  pass: GPURenderPassEncoder,
  res: SharedPropResources,
  state: CanvasPropState,
  opts: { drawTrees: boolean; drawRocks: boolean; drawIcebergs: boolean; drawMarineFlora: boolean; drawCities?: boolean; envLightBG?: GPUBindGroup | null }
): void {
  if (opts.drawRocks) {
    pass.setPipeline(res.rockLod0Pipeline);
    pass.setBindGroup(1, res.pbrMaps.bindGroup);
    if (opts.envLightBG) pass.setBindGroup(2, opts.envLightBG);
    pass.setVertexBuffer(0, res.rockLod0VBuf);
    pass.setIndexBuffer(res.rockLod0IBuf, 'uint32');
    for (let v = 0; v < ROCK_VARIANT_COUNT; v++) {
      pass.setBindGroup(0, state.rockLod0BGs[v]);
      pass.drawIndexedIndirect(state.rockIndirectBuf, v * 20);
    }
    pass.setPipeline(res.rockLod1Pipeline);
    pass.setBindGroup(1, res.pbrMaps.bindGroup);
    if (opts.envLightBG) pass.setBindGroup(2, opts.envLightBG);
    pass.setVertexBuffer(0, res.rockLod1VBuf);
    pass.setIndexBuffer(res.rockLod1IBuf, 'uint32');
    for (let v = 0; v < ROCK_VARIANT_COUNT; v++) {
      pass.setBindGroup(0, state.rockLod1BGs[v]);
      pass.drawIndexedIndirect(state.rockIndirectBuf, (ROCK_VARIANT_COUNT + v) * 20);
    }
  }

  // Drawn BEFORE translucent water so the deep tapered underwater keel appears naturally submerged
  if (opts.drawIcebergs) {
    pass.setPipeline(res.iceLod0Pipeline);
    pass.setBindGroup(1, res.pbrMaps.bindGroup);
    if (opts.envLightBG) pass.setBindGroup(2, opts.envLightBG);
    pass.setVertexBuffer(0, res.iceLod0VBuf);
    pass.setIndexBuffer(res.iceLod0IBuf, 'uint32');
    for (let v = 0; v < ICEBERG_VARIANT_COUNT; v++) {
      pass.setBindGroup(0, state.iceLod0BGs[v]);
      pass.drawIndexedIndirect(state.iceIndirectBuf, v * 20);
    }
    pass.setPipeline(res.iceLod1Pipeline);
    pass.setBindGroup(1, res.pbrMaps.bindGroup);
    if (opts.envLightBG) pass.setBindGroup(2, opts.envLightBG);
    pass.setVertexBuffer(0, res.iceLod1VBuf);
    pass.setIndexBuffer(res.iceLod1IBuf, 'uint32');
    for (let v = 0; v < ICEBERG_VARIANT_COUNT; v++) {
      pass.setBindGroup(0, state.iceLod1BGs[v]);
      pass.drawIndexedIndirect(state.iceIndirectBuf, (ICEBERG_VARIANT_COUNT + v) * 20);
    }
  }

  // Underwater seaweed & corals (drawn before translucent water so shallow reefs refract beneath waves)
  if (opts.drawMarineFlora) {
    pass.setPipeline(res.marineLod0Pipeline);
    pass.setVertexBuffer(0, res.marineLod0VBuf);
    pass.setIndexBuffer(res.marineLod0IBuf, 'uint32');
    for (let v = 0; v < MARINE_VARIANT_COUNT; v++) {
      pass.setBindGroup(0, state.marineLod0BGs[v]);
      pass.drawIndexedIndirect(state.marineIndirectBuf, v * 20);
    }
    pass.setPipeline(res.marineLod1Pipeline);
    pass.setVertexBuffer(0, res.marineLod1VBuf);
    pass.setIndexBuffer(res.marineLod1IBuf, 'uint32');
    for (let v = 0; v < MARINE_VARIANT_COUNT; v++) {
      pass.setBindGroup(0, state.marineLod1BGs[v]);
      pass.drawIndexedIndirect(state.marineIndirectBuf, (MARINE_VARIANT_COUNT + v) * 20);
    }
  }

  if (opts.drawTrees) {
    pass.setPipeline(res.treeLod0Pipeline);
    pass.setBindGroup(1, res.pbrMaps.bindGroup);
    if (opts.envLightBG) pass.setBindGroup(2, opts.envLightBG);
    pass.setVertexBuffer(0, res.treeLod0VBuf);
    pass.setIndexBuffer(res.treeLod0IBuf, 'uint32');
    for (let a = 0; a < TREE_ARCHETYPE_COUNT; a++) {
      pass.setBindGroup(0, state.treeLod0BGs[a]);
      pass.drawIndexedIndirect(state.treeIndirectBuf, a * 20);
    }
    pass.setPipeline(res.treeLod1Pipeline);
    pass.setBindGroup(1, res.pbrMaps.bindGroup);
    if (opts.envLightBG) pass.setBindGroup(2, opts.envLightBG);
    pass.setVertexBuffer(0, res.treeLod1VBuf);
    pass.setIndexBuffer(res.treeLod1IBuf, 'uint32');
    for (let a = 0; a < TREE_ARCHETYPE_COUNT; a++) {
      pass.setBindGroup(0, state.treeLod1BGs[a]);
      pass.drawIndexedIndirect(state.treeIndirectBuf, (TREE_ARCHETYPE_COUNT + a) * 20);
    }
    pass.setPipeline(res.treeLod2Pipeline);
    pass.setBindGroup(1, res.pbrMaps.bindGroup);
    if (opts.envLightBG) pass.setBindGroup(2, opts.envLightBG);
    pass.setVertexBuffer(0, res.treeLod2VBuf);
    pass.setIndexBuffer(res.treeLod2IBuf, 'uint32');
    for (let a = 0; a < TREE_ARCHETYPE_COUNT; a++) {
      pass.setBindGroup(0, state.treeLod2BGs[a]);
      pass.drawIndexedIndirect(state.treeIndirectBuf, (TREE_ARCHETYPE_COUNT * 2 + a) * 20);
    }

    // Understory shrubs, bushes & ferns (4 m planet-anchored lattice)
    pass.setPipeline(res.shrubLod0Pipeline);
    pass.setVertexBuffer(0, res.shrubLod0VBuf);
    pass.setIndexBuffer(res.shrubLod0IBuf, 'uint32');
    for (let v = 0; v < SHRUB_VARIANT_COUNT; v++) {
      pass.setBindGroup(0, state.shrubLod0BGs[v]);
      pass.drawIndexedIndirect(state.shrubIndirectBuf, v * 20);
    }
    pass.setPipeline(res.shrubLod1Pipeline);
    pass.setVertexBuffer(0, res.shrubLod1VBuf);
    pass.setIndexBuffer(res.shrubLod1IBuf, 'uint32');
    for (let v = 0; v < SHRUB_VARIANT_COUNT; v++) {
      pass.setBindGroup(0, state.shrubLod1BGs[v]);
      pass.drawIndexedIndirect(state.shrubIndirectBuf, (SHRUB_VARIANT_COUNT + v) * 20);
    }
  }

  // Procedural colony cities (28 m street-block lattice, 8 architectural archetypes)
  if (opts.drawCities) {
    pass.setPipeline(res.cityLod0Pipeline);
    pass.setBindGroup(1, res.cityPbrMaps.bindGroup);
    if (opts.envLightBG) pass.setBindGroup(2, opts.envLightBG);
    pass.setVertexBuffer(0, res.cityLod0VBuf);
    pass.setIndexBuffer(res.cityLod0IBuf, 'uint32');
    for (let v = 0; v < CITY_VARIANT_COUNT; v++) {
      pass.setBindGroup(0, state.cityLod0BGs[v]);
      pass.drawIndexedIndirect(state.cityIndirectBuf, v * 20);
    }
    pass.setPipeline(res.cityLod1Pipeline);
    pass.setBindGroup(1, res.cityPbrMaps.bindGroup);
    if (opts.envLightBG) pass.setBindGroup(2, opts.envLightBG);
    pass.setVertexBuffer(0, res.cityLod1VBuf);
    pass.setIndexBuffer(res.cityLod1IBuf, 'uint32');
    for (let v = 0; v < CITY_VARIANT_COUNT; v++) {
      pass.setBindGroup(0, state.cityLod1BGs[v]);
      pass.drawIndexedIndirect(state.cityIndirectBuf, (CITY_VARIANT_COUNT + v) * 20);
    }
  }
}

export function encodeCityDomeDraws(
  pass: GPURenderPassEncoder,
  res: SharedPropResources,
  state: CanvasPropState,
  drawCities: boolean,
  envLightBG?: GPUBindGroup
): void {
  if (!drawCities) return;
  pass.setBindGroup(1, res.cityPbrMaps.bindGroup);
  if (envLightBG) pass.setBindGroup(2, envLightBG);

  // Pass 1: Opaque foundation collars (depthWriteEnabled: true)
  pass.setVertexBuffer(0, res.domeLod0VBuf);
  pass.setIndexBuffer(res.domeLod0IBuf, 'uint32');
  pass.setBindGroup(0, state.domeLod0BG);
  pass.setPipeline(res.domeCollarLod0Pipeline);
  pass.drawIndexedIndirect(state.domeIndirectBuf, 0);

  pass.setVertexBuffer(0, res.domeLod1VBuf);
  pass.setIndexBuffer(res.domeLod1IBuf, 'uint32');
  pass.setBindGroup(0, state.domeLod1BG);
  pass.setPipeline(res.domeCollarLod1Pipeline);
  pass.drawIndexedIndirect(state.domeIndirectBuf, 40);

  // Pass 2: Glass shell back-faces (far walls first, zero depth writes)
  pass.setVertexBuffer(0, res.domeLod1VBuf);
  pass.setIndexBuffer(res.domeLod1IBuf, 'uint32');
  pass.setBindGroup(0, state.domeLod1BG);
  pass.setPipeline(res.domeGlassBackLod1Pipeline);
  pass.drawIndexedIndirect(state.domeIndirectBuf, 60);

  pass.setVertexBuffer(0, res.domeLod0VBuf);
  pass.setIndexBuffer(res.domeLod0IBuf, 'uint32');
  pass.setBindGroup(0, state.domeLod0BG);
  pass.setPipeline(res.domeGlassBackLod0Pipeline);
  pass.drawIndexedIndirect(state.domeIndirectBuf, 20);

  // Pass 3: Glass shell front-faces (near walls last, clean depth sorting)
  pass.setVertexBuffer(0, res.domeLod1VBuf);
  pass.setIndexBuffer(res.domeLod1IBuf, 'uint32');
  pass.setBindGroup(0, state.domeLod1BG);
  pass.setPipeline(res.domeGlassFrontLod1Pipeline);
  pass.drawIndexedIndirect(state.domeIndirectBuf, 60);

  pass.setVertexBuffer(0, res.domeLod0VBuf);
  pass.setIndexBuffer(res.domeLod0IBuf, 'uint32');
  pass.setBindGroup(0, state.domeLod0BG);
  pass.setPipeline(res.domeGlassFrontLod0Pipeline);
  pass.drawIndexedIndirect(state.domeIndirectBuf, 20);
}

export function destroyCanvasPropState(state: CanvasPropState): void {
  state.treeInstancesBuf.destroy();
  state.treeIndirectBuf.destroy();
  state.rockInstancesBuf.destroy();
  state.rockIndirectBuf.destroy();
  state.iceInstancesBuf.destroy();
  state.iceIndirectBuf.destroy();
  state.marineInstancesBuf.destroy();
  state.marineIndirectBuf.destroy();
  state.shrubInstancesBuf.destroy();
  state.shrubIndirectBuf.destroy();
  state.cityInstancesBuf.destroy();
  state.cityIndirectBuf.destroy();
  state.cityFootprintGridBuf.destroy();
  state.domeInstancesBuf.destroy();
  state.domeIndirectBuf.destroy();
}
