/**
 * Zook Astro — Unified True 3DGS Raw-WebGPU Shader & Pipeline Initialization
 *
 * Compiles all procedural biome/water/sky-aurora SoA emitter WGSL modules, EWA
 * covariance projection, 3-pass 8-bit LSD GPU radix sort, and Reverse-Z linear
 * HDR splat rasterization pipelines once per `(GPUDevice, GPUTextureFormat)`.
 */

import samplePlanetWgsl from '../planetGen/samplePlanet.wgsl?raw';
import planetCellNoiseWgsl from '../planetGen/planetCellNoise.wgsl?raw';
import terrainCityFieldWgsl from '../planetGen/terrainCityField.wgsl?raw';
import terrainCityMaskBakeWgsl from './terrainCityMaskBake.wgsl?raw';
import terrainWindFieldWgsl from './terrainWindField.wgsl?raw';
import terrainStormMapsWgsl from './terrainStormMaps.wgsl?raw';
import terrainHeroTreeWoodSplatsWgsl from './terrainHeroTreeWoodSplats.wgsl?raw';
import terrainCanopySurfelsWgsl from './terrainCanopySurfels.wgsl?raw';
import terrainShrubSplatsWgsl from './terrainShrubSplats.wgsl?raw';
import terrainRockScreeSplatsWgsl from './terrainRockScreeSplats.wgsl?raw';
import terrainGroundCommonWgsl from './terrainGroundCommon.wgsl?raw';
import terrainGroundSurfelsWgsl from './terrainGroundSurfels.wgsl?raw';
import terrainGrassSplatsWgsl from './terrainGrassSplats.wgsl?raw';
import terrainDistantCanopySplatsWgsl from './terrainDistantCanopySplats.wgsl?raw';
import terrainAtmoDustAndCloudsWgsl from './terrainAtmoDustAndClouds.wgsl?raw';
import terrainWaterSplatsWgsl from './terrainWaterSplats.wgsl?raw';
import terrainSkyAuroraSplatsWgsl from './terrainSkyAuroraSplats.wgsl?raw';
import terrainSplatEwaProjectWgsl from './terrainSplatEwaProject.wgsl?raw';
import terrainSplatRadixSortWgsl from './terrainSplatRadixSort.wgsl?raw';
import terrainSplatRenderWgsl from './terrainSplatRender.wgsl?raw';
import { createGroundSplatLayouts, type GroundSplatBindGroupLayouts } from './terrainSplatLayouts';
import { createCanopyShadowPipelines, type CanopyShadowPipelines } from './terrainCanopyShadow';
import { bakeTreeArchetypeTemplates } from './gslTreeArchetypeBake';
import { bakeTreeWoodTemplates } from './gslTreeWoodBake';
import { getOrCreateStormMaps, type StormMapsResources } from './terrainStormMaps';
import { getOrCreatePlanetaryPbr, type PlanetaryPbrResources } from '../planetGen/planetaryPbrTextures';
import {
  buildEnvLightWgsl,
  getOrCreateSharedEnvLightingResources,
  type SharedEnvLightingResources,
} from '../planetGen/terrainSkyIbl';
import type { SplatSortPipelines } from './terrainSplatSortDriver';

export interface SharedGroundSplatResources {
  layouts: GroundSplatBindGroupLayouts;
  stormMaps: StormMapsResources;
  pbrMaps: PlanetaryPbrResources;
  envLightRes: SharedEnvLightingResources;
  shadowPipes: CanopyShadowPipelines;
  sortPipes: SplatSortPipelines;
  treeTemplatePosBuf: GPUBuffer;
  treeTemplateAttrBuf: GPUBuffer;
  treeWoodTemplatePosBuf: GPUBuffer;
  treeWoodTemplateAttrBuf: GPUBuffer;
  emitHeroTreeWoodPipeline: GPUComputePipeline;
  emitLod0CanopyPipeline: GPUComputePipeline;
  emitLod1CanopyPipeline: GPUComputePipeline;
  emitShrubSplatsPipeline: GPUComputePipeline;
  emitDistantCanopyPipeline: GPUComputePipeline;
  emitRockScreePipeline: GPUComputePipeline;
  emitTerrainPipeline: GPUComputePipeline;
  emitGrassPipeline: GPUComputePipeline;
  emitAtmoDustPipeline: GPUComputePipeline;
  emitSkyCloudsPipeline: GPUComputePipeline;
  emitWaterSplatsPipeline: GPUComputePipeline;
  emitSkyAuroraPipeline: GPUComputePipeline;
  bakeCityMaskPipeline: GPUComputePipeline;
}

const sharedResCache = new WeakMap<GPUDevice, Map<GPUTextureFormat, Promise<SharedGroundSplatResources | null>>>();

export function createSharedGroundSplatResources(
  device: GPUDevice,
  format: GPUTextureFormat = 'rgba16float'
): Promise<SharedGroundSplatResources | null> {
  let byFmt = sharedResCache.get(device);
  if (!byFmt) {
    byFmt = new Map();
    sharedResCache.set(device, byFmt);
  }
  const existing = byFmt.get(format);
  if (existing) return existing;

  const promise = (async (): Promise<SharedGroundSplatResources | null> => {
    try {
      const prefix = `${samplePlanetWgsl}\n${planetCellNoiseWgsl}\n${terrainWindFieldWgsl}\n`;
      const prefixStorm = `${prefix}${terrainStormMapsWgsl}\n`;
      const envG1 = buildEnvLightWgsl(1);
      const envG2 = buildEnvLightWgsl(2);
      const envG3 = buildEnvLightWgsl(3);
      const mods: readonly [string, GPUShaderModule][] = [
        ['heroTreeWood', device.createShaderModule({ label: 'terrainHeroTreeWoodMod', code: `${prefixStorm}${envG2}${terrainHeroTreeWoodSplatsWgsl}` })],
        ['canopySurfels', device.createShaderModule({ label: 'terrainCanopySurfelsMod', code: `${prefixStorm}${envG2}${terrainCanopySurfelsWgsl}` })],
        ['shrubSplats', device.createShaderModule({ label: 'terrainShrubSplatsMod', code: `${prefixStorm}${envG2}${terrainShrubSplatsWgsl}` })],
        ['rockScreeSplats', device.createShaderModule({ label: 'terrainRockScreeSplatsMod', code: `${samplePlanetWgsl}\n${envG1}${terrainRockScreeSplatsWgsl}` })],
        ['groundSurfels', device.createShaderModule({ label: 'terrainGroundSurfelsMod', code: `${prefixStorm}${envG3}${terrainGroundCommonWgsl}\n${terrainGroundSurfelsWgsl}` })],
        ['grassSplats', device.createShaderModule({ label: 'terrainGrassSplatsMod', code: `${prefixStorm}${envG3}${terrainGroundCommonWgsl}\n${terrainGrassSplatsWgsl}` })],
        ['distantCanopy', device.createShaderModule({ label: 'terrainDistantCanopyMod', code: `${prefixStorm}${envG3}${terrainGroundCommonWgsl}\n${terrainDistantCanopySplatsWgsl}` })],
        ['atmoDustClouds', device.createShaderModule({ label: 'terrainAtmoDustCloudsMod', code: `${prefixStorm}${terrainAtmoDustAndCloudsWgsl}` })],
        ['waterSplats', device.createShaderModule({ label: 'terrainWaterSplatsMod', code: `${prefixStorm}${envG2}${terrainWaterSplatsWgsl}` })],
        ['skyAuroraSplats', device.createShaderModule({ label: 'terrainSkyAuroraSplatsMod', code: `${prefix}${terrainSkyAuroraSplatsWgsl}` })],
        ['cityMaskBake', device.createShaderModule({ label: 'terrainCityMaskBakeMod', code: `${samplePlanetWgsl}\n${terrainCityFieldWgsl}\n${terrainCityMaskBakeWgsl}` })],
        ['ewaProject', device.createShaderModule({ label: 'terrainSplatEwaProjectMod', code: terrainSplatEwaProjectWgsl })],
        ['radixSort', device.createShaderModule({ label: 'terrainSplatRadixSortMod', code: terrainSplatRadixSortWgsl })],
        ['splatRender', device.createShaderModule({ label: 'terrainSplatRenderMod', code: terrainSplatRenderWgsl })],
      ];

      const [infos, shadowPipes, envLightRes] = await Promise.all([
        Promise.all(mods.map(([, m]) => m.getCompilationInfo())),
        createCanopyShadowPipelines(device),
        getOrCreateSharedEnvLightingResources(device),
      ]);
      if (!envLightRes) return null;
      const errs: string[] = [];
      infos.forEach((info, i) => {
        info.messages.filter((m) => m.type === 'error').forEach((m) => {
          errs.push(`[${mods[i][0]}] L${m.lineNum}:${m.linePos} ${m.message}`);
        });
      });
      if (errs.length > 0) {
        console.error('[splats] WGSL compile errors:\n' + errs.join('\n'));
        return null;
      }

      const [
        woodMod, canopyMod, shrubMod, rockScreeMod, groundMod, grassMod, distantCanopyMod, atmoMod,
        waterMod, skyAuroraMod, cityMaskMod, ewaMod, radixMod, renderMod,
      ] = mods.map(([, m]) => m);

      const layouts = createGroundSplatLayouts(device);
      const stormMaps = getOrCreateStormMaps(device);
      const pbrMaps = getOrCreatePlanetaryPbr(device);
      const pl = (bgl: GPUBindGroupLayout) => device.createPipelineLayout({ bindGroupLayouts: [bgl] });
      const plEnv = (bgl: GPUBindGroupLayout) => device.createPipelineLayout({ bindGroupLayouts: [bgl, envLightRes.envLightBGL] });
      const plStorm = (bgl: GPUBindGroupLayout) => device.createPipelineLayout({ bindGroupLayouts: [bgl, stormMaps.bgl] });
      const plStormEnv = (bgl: GPUBindGroupLayout) => device.createPipelineLayout({ bindGroupLayouts: [bgl, stormMaps.bgl, envLightRes.envLightBGL] });
      const plStormPbrEnv = (bgl: GPUBindGroupLayout) => device.createPipelineLayout({ bindGroupLayouts: [bgl, stormMaps.bgl, pbrMaps.bgl, envLightRes.envLightBGL] });
      const cp = (label: string, layout: GPUPipelineLayout, module: GPUShaderModule, entryPoint: string) =>
        device.createComputePipelineAsync({ label, layout, compute: { module, entryPoint } });

      const canopyPL = plStormEnv(layouts.canopyEmitBGL);
      const terrainPL = plStorm(layouts.terrainEmitBGL);
      const terrainPbrPL = plStormPbrEnv(layouts.terrainEmitBGL);
      const terrainNoStormPL = pl(layouts.terrainEmitBGL);
      const waterEnvPL = plStormEnv(layouts.terrainEmitBGL);
      const ewaResetPL = pl(layouts.ewaResetFinalizeBGL);
      const ewaProjectPL = pl(layouts.ewaProjectBGL);
      const radixHistPL = pl(layouts.radixHistBGL);
      const radixScanPL = pl(layouts.radixScanBGL);
      const radixReorderPL = pl(layouts.radixReorderBGL);

      const [
        emitHeroTreeWoodPipeline, emitLod0CanopyPipeline, emitLod1CanopyPipeline, emitShrubSplatsPipeline,
        emitDistantCanopyPipeline, emitRockScreePipeline,
        emitTerrainPipeline, emitGrassPipeline, emitAtmoDustPipeline, emitSkyCloudsPipeline,
        emitWaterSplatsPipeline, emitSkyAuroraPipeline, bakeCityMaskPipeline,
        resetEmittedPipeline, prepareProjectPipeline, ewaProjectPipeline, finalizeProjectionPipeline,
        radixHistPipeline, prefixScan512Pipeline, prefixAdd512Pipeline, radixReorderPipeline, splatRenderPipeline,
      ] = await Promise.all([
        cp('splatEmitHeroTreeWood', canopyPL, woodMod, 'cs_emit_hero_tree_wood_splats'),
        cp('splatEmitLod0Canopy', canopyPL, canopyMod, 'cs_emit_lod0_canopy_splats'),
        cp('splatEmitLod1Canopy', canopyPL, canopyMod, 'cs_emit_lod1_canopy_splats'),
        cp('splatEmitShrubSplats', canopyPL, shrubMod, 'cs_emit_shrub_splats'),
        cp('splatEmitDistantCanopy', terrainPbrPL, distantCanopyMod, 'cs_emit_distant_canopy_splats'),
        cp('splatEmitRockScree', plEnv(layouts.rockScreeEmitBGL), rockScreeMod, 'cs_emit_rock_scree_splats'),
        cp('splatEmitTerrain', terrainPbrPL, groundMod, 'cs_emit_terrain_surface_splats'),
        cp('splatEmitGrass', terrainPbrPL, grassMod, 'cs_emit_grass_splats'),
        cp('splatEmitAtmoDust', terrainPL, atmoMod, 'cs_emit_atmo_dust_splats'),
        cp('splatEmitSkyClouds', terrainPL, atmoMod, 'cs_emit_sky_cloud_splats'),
        cp('splatEmitWaterSplats', waterEnvPL, waterMod, 'cs_emit_water_splats'),
        cp('splatEmitSkyAurora', terrainNoStormPL, skyAuroraMod, 'cs_emit_sky_aurora_splats'),
        cp('splatBakeCityMask', pl(layouts.cityMaskBakeBGL), cityMaskMod, 'cs_bake_city_mask'),
        cp('splatResetEmitted', ewaResetPL, ewaMod, 'cs_reset_emitted'),
        cp('splatPrepareProject', ewaResetPL, ewaMod, 'cs_prepare_project'),
        cp('splatEwaProject', ewaProjectPL, ewaMod, 'cs_ewa_project'),
        cp('splatFinalizeProj', ewaResetPL, ewaMod, 'cs_finalize_projection'),
        cp('splatRadixHist', radixHistPL, radixMod, 'cs_radix_histogram'),
        cp('splatPrefixScan512', radixScanPL, radixMod, 'cs_prefix_scan_512'),
        cp('splatPrefixAdd512', radixScanPL, radixMod, 'cs_prefix_add_512'),
        cp('splatRadixReorder', radixReorderPL, radixMod, 'cs_radix_reorder'),
        device.createRenderPipelineAsync({
          label: 'splatSorted3dgsRender',
          layout: pl(layouts.splatRenderBGL),
          vertex: { module: renderMod, entryPoint: 'vs_splat_render' },
          fragment: {
            module: renderMod,
            entryPoint: 'fs_splat_render',
            targets: [{
              format,
              blend: {
                color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
                alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              },
            }],
          },
          primitive: { topology: 'triangle-list', cullMode: 'none' },
          depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'greater-equal' },
        }),
      ]);

      const tmpl = bakeTreeArchetypeTemplates();
      const treeTemplatePosBuf = device.createBuffer({
        label: 'splatTreeTemplatePosBuf',
        size: tmpl.posMeta.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(
        treeTemplatePosBuf,
        0,
        tmpl.posMeta.buffer,
        tmpl.posMeta.byteOffset,
        tmpl.posMeta.byteLength
      );
      const treeTemplateAttrBuf = device.createBuffer({
        label: 'splatTreeTemplateAttrBuf',
        size: tmpl.attrs.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(
        treeTemplateAttrBuf,
        0,
        tmpl.attrs.buffer,
        tmpl.attrs.byteOffset,
        tmpl.attrs.byteLength
      );

      const woodTmpl = bakeTreeWoodTemplates();
      const treeWoodTemplatePosBuf = device.createBuffer({
        label: 'splatTreeWoodTemplatePosBuf',
        size: woodTmpl.posMeta.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(
        treeWoodTemplatePosBuf,
        0,
        woodTmpl.posMeta.buffer,
        woodTmpl.posMeta.byteOffset,
        woodTmpl.posMeta.byteLength
      );
      const treeWoodTemplateAttrBuf = device.createBuffer({
        label: 'splatTreeWoodTemplateAttrBuf',
        size: woodTmpl.attrs.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(
        treeWoodTemplateAttrBuf,
        0,
        woodTmpl.attrs.buffer,
        woodTmpl.attrs.byteOffset,
        woodTmpl.attrs.byteLength
      );

      return {
        layouts,
        stormMaps,
        pbrMaps,
        envLightRes,
        shadowPipes,
        sortPipes: {
          resetEmittedPipeline, prepareProjectPipeline, ewaProjectPipeline, finalizeProjectionPipeline,
          radixHistPipeline, prefixScan512Pipeline, prefixAdd512Pipeline, radixReorderPipeline, splatRenderPipeline,
        },
        treeTemplatePosBuf,
        treeTemplateAttrBuf,
        treeWoodTemplatePosBuf,
        treeWoodTemplateAttrBuf,
        emitHeroTreeWoodPipeline, emitLod0CanopyPipeline, emitLod1CanopyPipeline, emitShrubSplatsPipeline,
        emitDistantCanopyPipeline, emitRockScreePipeline,
        emitTerrainPipeline, emitGrassPipeline, emitAtmoDustPipeline, emitSkyCloudsPipeline,
        emitWaterSplatsPipeline, emitSkyAuroraPipeline, bakeCityMaskPipeline,
      };
    } catch (err) {
      console.error('[splats] Failed to initialize 3DGS ground splat pipelines:', err);
      byFmt?.delete(format);
      return null;
    }
  })();

  byFmt.set(format, promise);
  return promise;
}
