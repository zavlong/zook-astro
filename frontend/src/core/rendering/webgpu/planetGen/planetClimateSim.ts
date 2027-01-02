/**
 * Zook Astro — Spherical Multi-Pass GPU Climate Simulation Manager (`PlanetClimateSim`)
 *
 * Runs a real 5-pass coupled ocean-atmosphere simulation on a seamless 6-face
 * `66×66` cube-sphere (`64×64` interior + 1-texel gutter) and caches the last
 * 8 solved planets in LRU `rgba16float` texture arrays (~2.2 MB total VRAM).
 *
 * Zero per-dispatch GPU object allocations: all pipelines, scratch ping-pong
 * textures, and bind groups are allocated once at `create()`.
 */

import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import planetClimateSimWgsl from './planetClimateSim.wgsl?raw';
import {
  PLANET_PARAMS_BYTE_LENGTH,
  createPlanetParamsBuffer,
  packPlanetParams,
  type PlanetParams,
} from './planetParams';
import {
  computeHorizontalTempDamping,
  computeOpticalDepthIR,
  evalLocalSurfaceTempK,
} from './planetTemperatureModel';

export const CLIMATE_GRID_INNER = 64;
export const CLIMATE_GRID_ALLOC = 66;
export const CLIMATE_CACHE_SLOTS = 8;
export const CLIMATE_ARRAY_LAYERS = CLIMATE_CACHE_SLOTS * 6; // 48
export const CLIMATE_OCEAN_STEPS = 16;
export const CLIMATE_ATMO_STEPS = 40;
export const CLIMATE_SIM_WGSL = `${samplePlanetWgsl}\n${planetClimateSimWgsl}`;

const UNIFORM_BYTES = PLANET_PARAMS_BYTE_LENGTH + 48; // 112 bytes (aligned to 16)
const UNIFORM_STRIDE_WORDS = UNIFORM_BYTES / 4; // 28
const WG_COUNT = Math.ceil(CLIMATE_GRID_ALLOC / 8); // 9

export function computeAtmoTempRangeScale(pressureBar: number): number {
  const p = Math.max(0, Number.isFinite(pressureBar) ? pressureBar : 1.0);
  return Math.max(0.14, Math.min(1.45, 1.45 / (1.0 + 0.45 * Math.pow(p, 0.55))));
}

export interface ClimateCacheSlotResult {
  baseLayer: number;
  active: boolean;
}

interface CacheEntry {
  key: string;
  slot: number;
  tick: number;
}

async function assertCompiled(mod: GPUShaderModule, label: string): Promise<void> {
  const info = await mod.getCompilationInfo();
  const errs = info.messages.filter((m) => m.type === 'error');
  if (errs.length > 0) {
    throw new Error(
      `${label} WGSL compilation failed:\n${errs.map((m) => `L${m.lineNum}:${m.linePos} ${m.message}`).join('\n')}`
    );
  }
}

export class PlanetClimateSim {
  readonly device: GPUDevice;
  readonly climateCacheTex: GPUTexture;
  readonly windCacheTex: GPUTexture;
  readonly climateCacheView: GPUTextureView;
  readonly windCacheView: GPUTextureView;
  readonly linearSampler: GPUSampler;

  private readonly scratchTextures: GPUTexture[];
  private readonly stepUniformBuffers: GPUBuffer[];
  private readonly baseUniformBuf: GPUBuffer;
  private readonly packUniformBuf: GPUBuffer;
  private readonly topoPipeline: GPUComputePipeline;
  private readonly flowPipeline: GPUComputePipeline;
  private readonly oceanPipeline: GPUComputePipeline;
  private readonly atmoPipeline: GPUComputePipeline;
  private readonly packPipeline: GPUComputePipeline;
  private readonly topoBG: GPUBindGroup;
  private readonly topoView: GPUTextureView;
  private readonly dummyHeightmapTex: GPUTexture;
  private readonly heightmapSampler: GPUSampler;
  private readonly customTopoBGs = new Map<GPUTexture, GPUBindGroup>();
  private readonly flowBG: GPUBindGroup;
  private readonly oceanBGs: GPUBindGroup[];
  private readonly atmoBGs: GPUBindGroup[];
  private readonly packBG: GPUBindGroup;
  private readonly paramsStaging = createPlanetParamsBuffer();
  private readonly uniformStaging = new ArrayBuffer(UNIFORM_BYTES);
  private readonly uniformU32 = new Uint32Array(this.uniformStaging);
  private readonly uniformF32 = new Float32Array(this.uniformStaging);
  private readonly cacheByKey = new Map<string, CacheEntry>();
  private readonly freeSlots: number[] = [];
  private tick = 0;
  private destroyed = false;

  private constructor(init: {
    device: GPUDevice;
    climateCacheTex: GPUTexture;
    windCacheTex: GPUTexture;
    climateCacheView: GPUTextureView;
    windCacheView: GPUTextureView;
    linearSampler: GPUSampler;
    scratchTextures: GPUTexture[];
    stepUniformBuffers: GPUBuffer[];
    baseUniformBuf: GPUBuffer;
    packUniformBuf: GPUBuffer;
    topoPipeline: GPUComputePipeline;
    flowPipeline: GPUComputePipeline;
    oceanPipeline: GPUComputePipeline;
    atmoPipeline: GPUComputePipeline;
    packPipeline: GPUComputePipeline;
    topoBG: GPUBindGroup;
    topoView: GPUTextureView;
    dummyHeightmapTex: GPUTexture;
    heightmapSampler: GPUSampler;
    flowBG: GPUBindGroup;
    oceanBGs: GPUBindGroup[];
    atmoBGs: GPUBindGroup[];
    packBG: GPUBindGroup;
  }) {
    this.device = init.device;
    this.climateCacheTex = init.climateCacheTex;
    this.windCacheTex = init.windCacheTex;
    this.climateCacheView = init.climateCacheView;
    this.windCacheView = init.windCacheView;
    this.linearSampler = init.linearSampler;
    this.scratchTextures = init.scratchTextures;
    this.stepUniformBuffers = init.stepUniformBuffers;
    this.baseUniformBuf = init.baseUniformBuf;
    this.packUniformBuf = init.packUniformBuf;
    this.topoPipeline = init.topoPipeline;
    this.flowPipeline = init.flowPipeline;
    this.oceanPipeline = init.oceanPipeline;
    this.atmoPipeline = init.atmoPipeline;
    this.packPipeline = init.packPipeline;
    this.topoBG = init.topoBG;
    this.topoView = init.topoView;
    this.dummyHeightmapTex = init.dummyHeightmapTex;
    this.heightmapSampler = init.heightmapSampler;
    this.flowBG = init.flowBG;
    this.oceanBGs = init.oceanBGs;
    this.atmoBGs = init.atmoBGs;
    this.packBG = init.packBG;
    for (let i = CLIMATE_CACHE_SLOTS - 1; i >= 0; i--) {
      this.freeSlots.push(i);
    }
  }

  static async create(device: GPUDevice): Promise<PlanetClimateSim> {
    const mod = device.createShaderModule({
      label: 'planetClimateSimModule',
      code: CLIMATE_SIM_WGSL,
    });
    await assertCompiled(mod, 'planetClimateSimModule');

    const [topoPipeline, flowPipeline, oceanPipeline, atmoPipeline, packPipeline] =
      await Promise.all([
        device.createComputePipelineAsync({
          label: 'climateBakeTopoPipeline',
          layout: 'auto',
          compute: { module: mod, entryPoint: 'cs_bake_topo' },
        }),
        device.createComputePipelineAsync({
          label: 'climateInitFlowPipeline',
          layout: 'auto',
          compute: { module: mod, entryPoint: 'cs_init_flow' },
        }),
        device.createComputePipelineAsync({
          label: 'climateStepOceanPipeline',
          layout: 'auto',
          compute: { module: mod, entryPoint: 'cs_step_ocean' },
        }),
        device.createComputePipelineAsync({
          label: 'climateStepAtmoPipeline',
          layout: 'auto',
          compute: { module: mod, entryPoint: 'cs_step_atmosphere' },
        }),
        device.createComputePipelineAsync({
          label: 'climatePackCachePipeline',
          layout: 'auto',
          compute: { module: mod, entryPoint: 'cs_pack_cache' },
        }),
      ]);

    const makeTex = (label: string, layers: number, copySrc = false): GPUTexture =>
      device.createTexture({
        label,
        size: [CLIMATE_GRID_ALLOC, CLIMATE_GRID_ALLOC, layers],
        dimension: '2d',
        format: 'rgba16float',
        usage:
          GPUTextureUsage.TEXTURE_BINDING |
          GPUTextureUsage.STORAGE_BINDING |
          (copySrc ? GPUTextureUsage.COPY_SRC : 0),
      });

    const topoTex = makeTex('climateTopoScratch', 6);
    const windTex = makeTex('climateWindScratch', 6);
    const oceanFlowTex = makeTex('climateOceanFlowScratch', 6);
    const oceanA = makeTex('climateOceanA', 6);
    const oceanB = makeTex('climateOceanB', 6);
    const atmoA = makeTex('climateAtmoA', 6);
    const atmoB = makeTex('climateAtmoB', 6);
    const climateCacheTex = makeTex('climateCacheArray', CLIMATE_ARRAY_LAYERS);
    const windCacheTex = makeTex('windCacheArray', CLIMATE_ARRAY_LAYERS, true);

    const view6 = (t: GPUTexture) =>
      t.createView({ dimension: '2d-array', baseArrayLayer: 0, arrayLayerCount: 6 });
    const topoV = view6(topoTex);
    const windV = view6(windTex);
    const oceanFlowV = view6(oceanFlowTex);
    const oceanAV = view6(oceanA);
    const oceanBV = view6(oceanB);
    const atmoAV = view6(atmoA);
    const atmoBV = view6(atmoB);

    const climateCacheView = climateCacheTex.createView({
      dimension: '2d-array',
      baseArrayLayer: 0,
      arrayLayerCount: CLIMATE_ARRAY_LAYERS,
    });
    const windCacheView = windCacheTex.createView({
      dimension: '2d-array',
      baseArrayLayer: 0,
      arrayLayerCount: CLIMATE_ARRAY_LAYERS,
    });

    const linearSampler = device.createSampler({
      label: 'climateLinearSampler',
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });

    const dummyHeightmapTex = device.createTexture({
      label: 'climateDummyHeightmap',
      size: [1, 1, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture(
      { texture: dummyHeightmapTex },
      new Uint8Array([0, 0, 0, 255]),
      { bytesPerRow: 4 },
      [1, 1, 1]
    );
    const heightmapSampler = device.createSampler({
      label: 'climateHeightmapSampler',
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'repeat',
      addressModeV: 'clamp-to-edge',
    });

    const baseUniformBuf = device.createBuffer({
      size: UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const packUniformBuf = device.createBuffer({
      size: UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    // One tiny uniform buffer per step avoids mid-encoder writeBuffer aliasing
    const totalSteps = Math.max(CLIMATE_OCEAN_STEPS, CLIMATE_ATMO_STEPS);
    const stepUniformBuffers: GPUBuffer[] = [];
    for (let i = 0; i < totalSteps; i++) {
      stepUniformBuffers.push(
        device.createBuffer({
          size: UNIFORM_BYTES,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        })
      );
    }

    const topoBG = device.createBindGroup({
      layout: topoPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: baseUniformBuf } },
        { binding: 1, resource: topoV },
        { binding: 2, resource: dummyHeightmapTex.createView() },
        { binding: 3, resource: heightmapSampler },
      ],
    });
    const flowBG = device.createBindGroup({
      layout: flowPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: baseUniformBuf } },
        { binding: 1, resource: topoV },
        { binding: 2, resource: linearSampler },
        { binding: 3, resource: windV },
        { binding: 4, resource: oceanFlowV },
      ],
    });

    const oceanBGs: GPUBindGroup[] = [];
    for (let i = 0; i < CLIMATE_OCEAN_STEPS; i++) {
      const readV = i % 2 === 0 ? oceanAV : oceanBV;
      const writeV = i % 2 === 0 ? oceanBV : oceanAV;
      oceanBGs.push(
        device.createBindGroup({
          layout: oceanPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: stepUniformBuffers[i] } },
            { binding: 1, resource: topoV },
            { binding: 2, resource: oceanFlowV },
            { binding: 3, resource: readV },
            { binding: 4, resource: linearSampler },
            { binding: 5, resource: writeV },
          ],
        })
      );
    }
    const finalOceanV = CLIMATE_OCEAN_STEPS % 2 === 0 ? oceanAV : oceanBV;

    const atmoBGs: GPUBindGroup[] = [];
    for (let i = 0; i < CLIMATE_ATMO_STEPS; i++) {
      const readV = i % 2 === 0 ? atmoAV : atmoBV;
      const writeV = i % 2 === 0 ? atmoBV : atmoAV;
      atmoBGs.push(
        device.createBindGroup({
          layout: atmoPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: stepUniformBuffers[i] } },
            { binding: 1, resource: topoV },
            { binding: 2, resource: windV },
            { binding: 3, resource: finalOceanV },
            { binding: 4, resource: readV },
            { binding: 5, resource: linearSampler },
            { binding: 6, resource: writeV },
          ],
        })
      );
    }
    const finalAtmoV = CLIMATE_ATMO_STEPS % 2 === 0 ? atmoAV : atmoBV;

    const packBG = device.createBindGroup({
      layout: packPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: packUniformBuf } },
        { binding: 1, resource: topoV },
        { binding: 2, resource: windV },
        { binding: 3, resource: finalOceanV },
        { binding: 4, resource: finalAtmoV },
        { binding: 5, resource: climateCacheView },
        { binding: 6, resource: windCacheView },
      ],
    });

    return new PlanetClimateSim({
      device,
      climateCacheTex,
      windCacheTex,
      climateCacheView,
      windCacheView,
      linearSampler,
      scratchTextures: [topoTex, windTex, oceanFlowTex, oceanA, oceanB, atmoA, atmoB],
      stepUniformBuffers,
      baseUniformBuf,
      packUniformBuf,
      topoPipeline,
      flowPipeline,
      oceanPipeline,
      atmoPipeline,
      packPipeline,
      topoBG,
      topoView: topoV,
      dummyHeightmapTex,
      heightmapSampler,
      flowBG,
      oceanBGs,
      atmoBGs,
      packBG,
    });
  }

  private getTopoBindGroup(customHeightmapTex?: GPUTexture | null): GPUBindGroup {
    if (!customHeightmapTex) return this.topoBG;
    const cached = this.customTopoBGs.get(customHeightmapTex);
    if (cached) return cached;
    const bg = this.device.createBindGroup({
      layout: this.topoPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.baseUniformBuf } },
        { binding: 1, resource: this.topoView },
        { binding: 2, resource: customHeightmapTex.createView() },
        { binding: 3, resource: this.heightmapSampler },
      ],
    });
    this.customTopoBGs.set(customHeightmapTex, bg);
    return bg;
  }

  /**
   * Solves and caches the coupled ocean-atmosphere climate for `planet` on the GPU.
   * Returns `{ baseLayer, active: false }` immediately for gas/ice/supercritical envelopes.
   */
  ensurePlanetClimate(
    planet: PlanetParams,
    customHeightmapTex?: GPUTexture | null
  ): ClimateCacheSlotResult {
    if (this.destroyed || planet.tectonicMode === 4) {
      return { baseLayer: 0, active: false };
    }
    const seed = planet.planetSeed >>> 0;
    const tSurf = Math.max(15.0, planet.eqTemp);
    const tEq = Math.max(15.0, planet.radiativeEqTempK ?? tSurf);
    const deltaTGH = planet.greenhouseDeltaK ?? tSurf - tEq;
    const pressureBar = Math.max(
      0,
      planet.surfacePressureBar ??
        (planet.lapseRate <= 0.001 ? 0 : Math.max(0.05, planet.lapseRate / 42.0))
    );
    const tauIR = planet.tauIR ?? computeOpticalDepthIR(tEq, tSurf);
    const damping =
      planet.horizTempDamping ??
      computeHorizontalTempDamping({
        pressureBar,
        tauIR,
        lightGasFrac: 0,
        oceanCoverageFrac: planet.seaLevel > 0.001 ? 0.65 : 0,
      });
    const mapTag = customHeightmapTex ? (planet.customHeightmapUrl || 'custom') : 'proc';
    const cacheKey = `${seed}_${mapTag}_${Math.round(tEq * 10)}_${Math.round(deltaTGH * 10)}_${Math.round(damping * 1000)}`;
    const hit = this.cacheByKey.get(cacheKey);
    if (hit) {
      hit.tick = ++this.tick;
      return { baseLayer: hit.slot * 6, active: true };
    }

    let slot: number;
    if (this.freeSlots.length > 0) {
      slot = this.freeSlots.pop()!;
    } else {
      let oldest: CacheEntry | null = null;
      for (const entry of this.cacheByKey.values()) {
        if (!oldest || entry.tick < oldest.tick) oldest = entry;
      }
      slot = oldest!.slot;
      this.cacheByKey.delete(oldest!.key);
    }

    const baseLayer = slot * 6;
    const hasSea = planet.seaLevel > 0.001 ? 1.0 : 0.0;
    const pressureScale =
      pressureBar <= 0.0005
        ? 0.0
        : Math.max(
            Math.min(1.0, pressureBar / 0.35),
            Math.max(0.0, Math.min(1.0, planet.lapseRate / 42.0))
          );
    const denseAtmo = Math.max(0.0, Math.min(1.0, Math.log10(1.0 + pressureBar) / 2.0));

    packPlanetParams(planet, this.paramsStaging);
    this.uniformU32.set(this.paramsStaging.u32, 0);
    this.uniformF32[16] = 0.075;
    this.uniformF32[17] = 0.0;
    this.uniformF32[18] = hasSea;
    this.uniformF32[19] = pressureScale;
    this.uniformU32[20] = baseLayer >>> 0;
    this.uniformU32[21] = customHeightmapTex ? 1 : 0;
    this.uniformU32[22] = 0;
    this.uniformU32[23] = 0;
    this.uniformF32[24] = tEq;
    this.uniformF32[25] = damping;
    this.uniformF32[26] = deltaTGH;
    this.uniformF32[27] = denseAtmo;

    this.device.queue.writeBuffer(this.baseUniformBuf, 0, this.uniformStaging);
    this.device.queue.writeBuffer(this.packUniformBuf, 0, this.uniformStaging);

    for (let i = 0; i < this.stepUniformBuffers.length; i++) {
      this.uniformF32[16] = i < CLIMATE_OCEAN_STEPS ? 0.085 : 0.088;
      this.uniformF32[17] = i;
      this.device.queue.writeBuffer(this.stepUniformBuffers[i], 0, this.uniformStaging);
    }

    const enc = this.device.createCommandEncoder({
      label: `planetClimateSim_${seed}`,
    });

    const pTopo = enc.beginComputePass({ label: 'climBakeTopo' });
    pTopo.setPipeline(this.topoPipeline);
    pTopo.setBindGroup(0, this.getTopoBindGroup(customHeightmapTex));
    pTopo.dispatchWorkgroups(WG_COUNT, WG_COUNT, 6);
    pTopo.end();

    const pFlow = enc.beginComputePass({ label: 'climInitFlow' });
    pFlow.setPipeline(this.flowPipeline);
    pFlow.setBindGroup(0, this.flowBG);
    pFlow.dispatchWorkgroups(WG_COUNT, WG_COUNT, 6);
    pFlow.end();

    for (let i = 0; i < CLIMATE_OCEAN_STEPS; i++) {
      const pO = enc.beginComputePass({ label: `climOcean_${i}` });
      pO.setPipeline(this.oceanPipeline);
      pO.setBindGroup(0, this.oceanBGs[i]);
      pO.dispatchWorkgroups(WG_COUNT, WG_COUNT, 6);
      pO.end();
    }

    for (let i = 0; i < CLIMATE_ATMO_STEPS; i++) {
      const pA = enc.beginComputePass({ label: `climAtmo_${i}` });
      pA.setPipeline(this.atmoPipeline);
      pA.setBindGroup(0, this.atmoBGs[i]);
      pA.dispatchWorkgroups(WG_COUNT, WG_COUNT, 6);
      pA.end();
    }

    const pPack = enc.beginComputePass({ label: 'climPack' });
    pPack.setPipeline(this.packPipeline);
    pPack.setBindGroup(0, this.packBG);
    pPack.dispatchWorkgroups(WG_COUNT, WG_COUNT, 6);
    pPack.end();

    this.device.queue.submit([enc.finish()]);
    this.cacheByKey.set(cacheKey, { key: cacheKey, slot, tick: ++this.tick });
    return { baseLayer, active: true };
  }

  /**
   * Reads back the solved 6-face `66×66` wind & ocean SST anomaly field as Float32 RGBA:
   * `(windE, windN, sstAnomalyK, landMask)` packed face-major `[face][y][x][4]`.
   */
  async readbackWindField(planet: PlanetParams): Promise<Float32Array | null> {
    const slot = this.ensurePlanetClimate(planet);
    if (!slot.active || this.destroyed) return null;

    const bytesPerRow = 768; // 66 * 8 = 528, padded up to 256-byte alignment
    const faceBytes = bytesPerRow * CLIMATE_GRID_ALLOC;
    const totalBytes = faceBytes * 6;
    const readBuf = this.device.createBuffer({
      label: `windReadback_${planet.planetSeed >>> 0}`,
      size: totalBytes,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    try {
      const enc = this.device.createCommandEncoder();
      enc.copyTextureToBuffer(
        { texture: this.windCacheTex, origin: [0, 0, slot.baseLayer] },
        { buffer: readBuf, bytesPerRow, rowsPerImage: CLIMATE_GRID_ALLOC },
        [CLIMATE_GRID_ALLOC, CLIMATE_GRID_ALLOC, 6]
      );
      this.device.queue.submit([enc.finish()]);
      await readBuf.mapAsync(GPUMapMode.READ);
      const u16 = new Uint16Array(readBuf.getMappedRange().slice(0));
      readBuf.unmap();

      const out = new Float32Array(6 * CLIMATE_GRID_ALLOC * CLIMATE_GRID_ALLOC * 4);
      const rowWords = bytesPerRow / 2;
      const faceWords = faceBytes / 2;
      let dst = 0;
      for (let f = 0; f < 6; f++) {
        for (let y = 0; y < CLIMATE_GRID_ALLOC; y++) {
          let src = f * faceWords + y * rowWords;
          for (let x = 0; x < CLIMATE_GRID_ALLOC; x++) {
            out[dst++] = decodeFloat16(u16[src++]);
            out[dst++] = decodeFloat16(u16[src++]);
            out[dst++] = decodeFloat16(u16[src++]);
            out[dst++] = decodeFloat16(u16[src++]);
          }
        }
      }
      return out;
    } finally {
      readBuf.destroy();
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.climateCacheTex.destroy();
    this.windCacheTex.destroy();
    this.baseUniformBuf.destroy();
    this.packUniformBuf.destroy();
    for (const t of this.scratchTextures) t.destroy();
    for (const b of this.stepUniformBuffers) b.destroy();
    this.dummyHeightmapTex.destroy();
    this.customTopoBGs.clear();
    this.cacheByKey.clear();
  }
}

/**
 * Pure CPU physics mirror helpers for unit tests verifying circulation belts,
 * Clausius-Clapeyron moisture scaling, and orographic rain shadows / Foehn warming.
 */
export function evalPlanetaryWindCellCpu(
  latDeg: number,
  rotationBands: number,
  isTidallyLocked = false,
  psiFromSubstellarNorm = 0.5
): { windE: number; windN: number; conv: number } {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const smoothstep = (lo: number, hi: number, x: number) => {
    const t = clamp((x - lo) / Math.max(1e-5, hi - lo), 0, 1);
    return t * t * (3 - 2 * t);
  };
  if (isTidallyLocked) {
    const p = clamp(psiFromSubstellarNorm, 0, 1);
    const speed = 0.85 * Math.sin(p * Math.PI) + 0.15;
    return {
      windE: -speed,
      windN: 0,
      conv: Math.exp(-p * p * 12) * 1.15 - smoothstep(0.45, 0.95, p) * 0.55,
    };
  }
  const absLat = Math.abs(latDeg);
  const hemi = latDeg >= 0 ? 1 : -1;
  if (rotationBands >= 4.5) {
    const latRad = (latDeg * Math.PI) / 180;
    return {
      windE: -Math.cos(latRad * 5) * 1.05,
      windN: -Math.sin(latRad * 5) * 0.32,
      conv: Math.cos(latRad * 10) * 0.55,
    };
  }
  const trade = 1 - smoothstep(23, 35, absLat);
  const west = smoothstep(24, 36, absLat) * (1 - smoothstep(56, 68, absLat));
  const polar = smoothstep(56, 68, absLat);
  const itcz = Math.exp(-((absLat / 11.5) ** 2));
  const subtropHigh = Math.exp(-(((absLat - 28) / 10.5) ** 2));
  const polarFront = Math.exp(-(((absLat - 58) / 11) ** 2));
  return {
    windE: -trade * 0.92 + west * 1.05 - polar * 0.6,
    windN: (-trade * 0.48 + west * 0.36 - polar * 0.25) * hemi,
    conv: itcz * 0.92 - subtropHigh * 0.85 + polarFront * 0.62,
  };
}

export function computeClausiusClapeyronFactorCpu(tempK: number, eqTempK = 288): number {
  const exponent = Math.max(-3.4, Math.min(2.2, (Math.max(20, tempK) - Math.max(60, eqTempK)) * 0.036));
  return Math.max(0.03, Math.min(3.2, Math.exp(exponent)));
}

export function evalRadiativeTempCpu(
  latDeg: number,
  tSurfK = 288,
  isTidallyLocked = false,
  distSubNorm = 0.5,
  pressureBar = 1.0,
  tEqK = 255,
  lightGasFrac = 0,
  oceanCoverageFrac = 0.71
): number {
  const tauIR = computeOpticalDepthIR(tEqK, tSurfK);
  const damping = computeHorizontalTempDamping({
    pressureBar,
    tauIR,
    lightGasFrac,
    oceanCoverageFrac,
  });
  const cosPsi = Math.cos(Math.max(0, Math.min(1, distSubNorm)) * Math.PI);
  return evalLocalSurfaceTempK({
    tEqK,
    tSurfK,
    damping,
    latRad: (latDeg * Math.PI) / 180,
    isTidallyLocked,
    cosPsi,
  });
}

export function simulateWindMoistureFetchCpu(
  cells: ReadonlyArray<{ isLand: boolean; elevKm: number; sstAnomK?: number }>,
  windSign: 1 | -1,
  eqTempK = 288
): Array<{ moisture: number; qVap: number }> {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const qSat = computeClausiusClapeyronFactorCpu(eqTempK, eqTempK);
  const n = cells.length;
  const out = new Array<{ moisture: number; qVap: number }>(n);
  let qVap = 0.85 * qSat;
  let prevElev = 0;

  for (let step = 0; step < n * 2; step++) {
    const idx = windSign === 1 ? step % n : (n - 1 - (step % n));
    const cell = cells[idx];
    const slope = cell.elevKm - prevElev;
    prevElev = cell.elevKm;
    const up = Math.max(0, slope);
    const down = Math.max(0, -slope);

    if (!cell.isLand) {
      const sstAnom = cell.sstAnomK ?? 0;
      const gain = 0.45 + (1.35 - 0.45) * clamp(sstAnom * 0.08 + 0.5, 0, 1);
      const target = clamp(gain * qSat, 0.08, 2.0);
      const rate = 0.35 + (0.62 - 0.35) * clamp(sstAnom * 0.06 + 0.5, 0, 1);
      qVap = qVap + (target - qVap) * clamp(rate, 0.08, 0.78);
      out[idx] = { moisture: 1.0, qVap };
    } else {
      qVap = qVap * 0.968 + 0.015;
      const oroRain = up * 1.25 * qVap;
      const rainOut = clamp(qVap * 0.26 + oroRain, 0, 2.2);
      qVap = clamp(qVap * Math.exp(-up * 1.45), 0.015, 2.0);
      const humidSupply = clamp(qVap / Math.max(0.35, qSat * 0.85), 0, 1.35);
      const moisture = clamp(0.08 + humidSupply * 0.54 + rainOut * 0.42 - down * 0.30, 0.02, 0.98);
      out[idx] = { moisture, qVap };
    }
  }
  return out;
}

export function simulateOneDimOrographicParcelCpu(elevProfileKm: readonly number[], eqTempK = 290) {
  let qVap = 0.9 * computeClausiusClapeyronFactorCpu(eqTempK, eqTempK);
  let tAir = eqTempK;
  const samples: Array<{ elevKm: number; moisture: number; rain: number; tempK: number }> = [];
  for (let i = 0; i < elevProfileKm.length; i++) {
    const elevKm = elevProfileKm[i];
    const slope = i === 0 ? 0 : elevProfileKm[i] - elevProfileKm[i - 1];
    const up = Math.max(0, slope);
    const down = Math.max(0, -slope);
    const rain = up * 1.18 * qVap + qVap * 0.08;
    const foehnWarmK = Math.min(10.0, down * 5.0);
    const latentK = Math.min(3.5, Math.min(qVap, 0.9) * up * 1.8);
    const targetT = eqTempK + foehnWarmK + latentK;
    tAir = tAir + (targetT - tAir) * 0.22;
    qVap = Math.max(0.015, qVap * Math.exp(-up * 1.35));
    const moisture = Math.max(0.02, Math.min(0.98, 0.16 + rain * 0.72 - down * 0.32));
    samples.push({ elevKm, moisture, rain, tempK: tAir });
  }
  return samples;
}

function decodeFloat16(h: number): number {
  const s = (h & 0x8000) >> 15;
  const e = (h & 0x7c00) >> 10;
  const f = h & 0x03ff;
  if (e === 0) return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
  if (e === 0x1f) return f ? Number.NaN : (s ? -Infinity : Infinity);
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}

export { UNIFORM_STRIDE_WORDS };
