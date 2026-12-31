/**
 * Zook Astro — Stage 2 Fused `RGBA16F` Tile Atlas Manager (WebGPU Compute)
 *
 * Manages:
 * - Fixed-size `RGBA16F` `texture_2d_array` (`130×130 × capacity`, `8` mip levels)
 * - Persistent batch storage buffers (`TileJob[]` + mip `layerList[]`) — zero
 *   `writeBuffer` races across multi-tile / multi-planet batches
 * - Cached bind groups per mip transition (`m → m+1`) — zero per-dispatch allocations
 * - Lightweight LRU slot allocator with pin/unpin protection
 */

import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import generateTileWgsl from './generateTile.wgsl?raw';
import generateTileMipWgsl from './generateTileMip.wgsl?raw';
import { PlanetClimateSim } from './planetClimateSim';
import { getOrCreateGpuHeightmapTexture } from './customSurfaceMapCache';
import type { PlanetParams } from './planetParams';
import {
  CUBE_FACE_COUNT,
  DEFAULT_ATLAS_CAPACITY,
  DEFAULT_MAX_BATCH_SIZE,
  TILE_ALLOC_SIZE,
  TILE_JOB_BYTE_LENGTH,
  TILE_MIP_LEVEL_COUNT,
  TileAtlasAllocator,
  getMipDimension,
  makeTileKey,
  packTileJobs,
  type CubeFaceIndex,
  type TileAtlasAllocatorStats,
  type TileJobDescriptor,
} from './tileAtlasAllocator';

export const TILE_GEN_COMPUTE_WGSL = `${samplePlanetWgsl}\n${generateTileWgsl}`;
export { generateTileMipWgsl as TILE_MIP_COMPUTE_WGSL };

export interface PlanetTileAtlasOptions {
  capacity?: number;
  maxBatchSize?: number;
}

export interface TileGenerationRequest {
  face: CubeFaceIndex;
  level: number;
  tileX: number;
  tileY: number;
  planet: PlanetParams;
  pin?: boolean;
  force?: boolean;
}

export interface TileBatchDispatchResult {
  submittedJobs: number;
  cacheHits: number;
  layers: number[];
}

async function assertShaderCompiled(module: GPUShaderModule, label: string): Promise<void> {
  const info = await module.getCompilationInfo();
  const errors = info.messages.filter((m) => m.type === 'error');
  if (errors.length > 0) {
    const formatted = errors.map((m) => `L${m.lineNum}:${m.linePos} ${m.message}`).join('\n');
    throw new Error(`WGSL compilation failed for ${label}:\n${formatted}`);
  }
}

export class PlanetTileAtlas {
  readonly device: GPUDevice;
  readonly capacity: number;
  readonly maxBatchSize: number;
  readonly allocator: TileAtlasAllocator;
  readonly texture: GPUTexture;
  readonly sampleView: GPUTextureView;
  readonly linearSampler: GPUSampler;
  readonly climateSim: PlanetClimateSim;

  private readonly tileGenPipeline: GPUComputePipeline;
  private readonly mipGenPipeline: GPUComputePipeline;
  private readonly tileJobsBuffer: GPUBuffer;
  private readonly mipLayersBuffer: GPUBuffer;
  private readonly tileJobsStaging: ArrayBuffer;
  private readonly mipLayersStaging: Uint32Array;
  private readonly tileGenBindGroup: GPUBindGroup;
  private readonly mip0WriteView: GPUTextureView;
  private readonly dummyHeightmapTex: GPUTexture;
  private readonly heightmapSampler: GPUSampler;
  private readonly customTileGenBGs = new Map<GPUTexture, GPUBindGroup>();
  private readonly mipBindGroups: GPUBindGroup[];
  private destroyed = false;

  private constructor(params: {
    device: GPUDevice;
    capacity: number;
    maxBatchSize: number;
    allocator: TileAtlasAllocator;
    texture: GPUTexture;
    sampleView: GPUTextureView;
    linearSampler: GPUSampler;
    climateSim: PlanetClimateSim;
    tileGenPipeline: GPUComputePipeline;
    mipGenPipeline: GPUComputePipeline;
    tileJobsBuffer: GPUBuffer;
    mipLayersBuffer: GPUBuffer;
    tileGenBindGroup: GPUBindGroup;
    mip0WriteView: GPUTextureView;
    dummyHeightmapTex: GPUTexture;
    heightmapSampler: GPUSampler;
    mipBindGroups: GPUBindGroup[];
  }) {
    this.device = params.device;
    this.capacity = params.capacity;
    this.maxBatchSize = params.maxBatchSize;
    this.allocator = params.allocator;
    this.texture = params.texture;
    this.sampleView = params.sampleView;
    this.linearSampler = params.linearSampler;
    this.climateSim = params.climateSim;
    this.tileGenPipeline = params.tileGenPipeline;
    this.mipGenPipeline = params.mipGenPipeline;
    this.tileJobsBuffer = params.tileJobsBuffer;
    this.mipLayersBuffer = params.mipLayersBuffer;
    this.tileGenBindGroup = params.tileGenBindGroup;
    this.mip0WriteView = params.mip0WriteView;
    this.dummyHeightmapTex = params.dummyHeightmapTex;
    this.heightmapSampler = params.heightmapSampler;
    this.mipBindGroups = params.mipBindGroups;
    this.tileJobsStaging = new ArrayBuffer(params.maxBatchSize * TILE_JOB_BYTE_LENGTH);
    this.mipLayersStaging = new Uint32Array(params.maxBatchSize);
  }

  static async create(
    device: GPUDevice,
    options: PlanetTileAtlasOptions = {}
  ): Promise<PlanetTileAtlas> {
    const capacity = options.capacity ?? DEFAULT_ATLAS_CAPACITY;
    const maxBatchSize = Math.min(options.maxBatchSize ?? DEFAULT_MAX_BATCH_SIZE, capacity);
    const allocator = new TileAtlasAllocator(capacity);

    const tileGenModule = device.createShaderModule({
      label: 'planetTileGenComputeModule',
      code: TILE_GEN_COMPUTE_WGSL,
    });
    const mipGenModule = device.createShaderModule({
      label: 'planetTileMipComputeModule',
      code: generateTileMipWgsl,
    });

    await Promise.all([
      assertShaderCompiled(tileGenModule, 'planetTileGenComputeModule'),
      assertShaderCompiled(mipGenModule, 'planetTileMipComputeModule'),
    ]);

    const [tileGenPipeline, mipGenPipeline, climateSim] = await Promise.all([
      device.createComputePipelineAsync({
        label: 'planetTileGenComputePipeline',
        layout: 'auto',
        compute: { module: tileGenModule, entryPoint: 'main' },
      }),
      device.createComputePipelineAsync({
        label: 'planetTileMipComputePipeline',
        layout: 'auto',
        compute: { module: mipGenModule, entryPoint: 'main' },
      }),
      PlanetClimateSim.create(device),
    ]);

    const texture = device.createTexture({
      label: 'planetTileAtlasRGBA16F',
      size: [TILE_ALLOC_SIZE, TILE_ALLOC_SIZE, capacity],
      mipLevelCount: TILE_MIP_LEVEL_COUNT,
      dimension: '2d',
      format: 'rgba16float',
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.STORAGE_BINDING |
        GPUTextureUsage.COPY_SRC,
    });

    const sampleView = texture.createView({
      label: 'planetTileAtlasSampleView',
      dimension: '2d-array',
      baseMipLevel: 0,
      mipLevelCount: TILE_MIP_LEVEL_COUNT,
      baseArrayLayer: 0,
      arrayLayerCount: capacity,
    });

    const linearSampler = device.createSampler({
      label: 'planetTileAtlasLinearSampler',
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      maxAnisotropy: 8,
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });

    const tileJobsBuffer = device.createBuffer({
      label: 'planetTileJobsStorageBuffer',
      size: maxBatchSize * TILE_JOB_BYTE_LENGTH,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    const mipLayersBuffer = device.createBuffer({
      label: 'planetTileMipLayersStorageBuffer',
      size: Math.max(16, maxBatchSize * 4),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    const mip0WriteView = texture.createView({
      label: 'planetTileAtlasMip0WriteView',
      dimension: '2d-array',
      baseMipLevel: 0,
      mipLevelCount: 1,
      baseArrayLayer: 0,
      arrayLayerCount: capacity,
    });

    const dummyHeightmapTex = device.createTexture({
      label: 'tileAtlasDummyHeightmap',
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
      label: 'tileAtlasHeightmapSampler',
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'repeat',
      addressModeV: 'clamp-to-edge',
    });

    const tileGenBindGroup = device.createBindGroup({
      label: 'planetTileGenBindGroup',
      layout: tileGenPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: tileJobsBuffer } },
        { binding: 1, resource: mip0WriteView },
        { binding: 2, resource: climateSim.climateCacheView },
        { binding: 3, resource: climateSim.linearSampler },
        { binding: 4, resource: dummyHeightmapTex.createView() },
        { binding: 5, resource: heightmapSampler },
      ],
    });

    const mipBindGroups: GPUBindGroup[] = [];
    for (let m = 0; m < TILE_MIP_LEVEL_COUNT - 1; m++) {
      const srcView = texture.createView({
        label: `planetTileAtlasMip${m}ReadView`,
        dimension: '2d-array',
        baseMipLevel: m,
        mipLevelCount: 1,
        baseArrayLayer: 0,
        arrayLayerCount: capacity,
      });
      const dstView = texture.createView({
        label: `planetTileAtlasMip${m + 1}WriteView`,
        dimension: '2d-array',
        baseMipLevel: m + 1,
        mipLevelCount: 1,
        baseArrayLayer: 0,
        arrayLayerCount: capacity,
      });
      mipBindGroups.push(
        device.createBindGroup({
          label: `planetTileMipBindGroup_${m}_to_${m + 1}`,
          layout: mipGenPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: srcView },
            { binding: 1, resource: dstView },
            { binding: 2, resource: { buffer: mipLayersBuffer } },
          ],
        })
      );
    }

    return new PlanetTileAtlas({
      device,
      capacity,
      maxBatchSize,
      allocator,
      texture,
      sampleView,
      linearSampler,
      climateSim,
      tileGenPipeline,
      mipGenPipeline,
      tileJobsBuffer,
      mipLayersBuffer,
      tileGenBindGroup,
      mip0WriteView,
      dummyHeightmapTex,
      heightmapSampler,
      mipBindGroups,
    });
  }

  /**
   * Acquires LRU slots for all requested tiles, dispatches misses in race-free
   * storage-buffer chunks, and generates all 7 mipmap levels per newly written layer.
   */
  dispatchBatch(requests: ReadonlyArray<TileGenerationRequest>): TileBatchDispatchResult {
    if (this.destroyed) {
      throw new Error('Cannot dispatch on a destroyed PlanetTileAtlas.');
    }

    const layers: number[] = [];
    const pending: TileJobDescriptor[] = [];
    let cacheHits = 0;

    for (let i = 0; i < requests.length; i++) {
      const req = requests[i];
      const key = makeTileKey({
        planetSeed: req.planet.planetSeed,
        face: req.face,
        level: req.level,
        tileX: req.tileX,
        tileY: req.tileY,
      });
      const acq = this.allocator.acquire(key);
      if (req.pin) {
        this.allocator.pin(key);
      }
      layers.push(acq.layer);

      if (acq.hit && !req.force) {
        cacheHits += 1;
        continue;
      }

      pending.push({
        face: req.face,
        level: req.level,
        tileX: req.tileX,
        tileY: req.tileY,
        atlasLayer: acq.layer,
        planet: req.planet,
      });
    }

    for (let offset = 0; offset < pending.length; offset += this.maxBatchSize) {
      const chunk = pending.slice(offset, offset + this.maxBatchSize);
      this.submitChunk(chunk);
    }

    return {
      submittedJobs: pending.length,
      cacheHits,
      layers,
    };
  }

  /** Ensures all 6 LOD-0 cube-sphere root faces exist for `planet` in one batch. */
  ensurePlanetRootTiles(
    planet: PlanetParams,
    options: { pin?: boolean; force?: boolean } = {}
  ): TileBatchDispatchResult {
    const reqs: TileGenerationRequest[] = [];
    for (let f = 0; f < CUBE_FACE_COUNT; f++) {
      reqs.push({
        face: f as CubeFaceIndex,
        level: 0,
        tileX: 0,
        tileY: 0,
        planet,
        pin: options.pin,
        force: options.force,
      });
    }
    return this.dispatchBatch(reqs);
  }

  /**
   * Returns true iff all 6 LOD-0 cube-sphere root faces for `planetSeed` are still
   * resident at `expectedLayers[0..5]`. Touches all 6 entries on hit so actively
   * rendered bodies stay MRU and are never evicted by distant bodies.
   */
  arePlanetRootTilesResident(planetSeed: number, expectedLayers: readonly number[]): boolean {
    if (expectedLayers.length < CUBE_FACE_COUNT) return false;
    for (let f = 0; f < CUBE_FACE_COUNT; f++) {
      const key = makeTileKey({
        planetSeed,
        face: f as CubeFaceIndex,
        level: 0,
        tileX: 0,
        tileY: 0,
      });
      if (this.allocator.getLayer(key) !== expectedLayers[f]) {
        return false;
      }
    }
    for (let f = 0; f < CUBE_FACE_COUNT; f++) {
      const key = makeTileKey({
        planetSeed,
        face: f as CubeFaceIndex,
        level: 0,
        tileX: 0,
        tileY: 0,
      });
      this.allocator.touch(key);
    }
    return true;
  }

  /** Returns true iff all 6 LOD-0 root faces for `planetSeed` are currently cached. */
  hasPlanetRootTilesCached(planetSeed: number): boolean {
    for (let f = 0; f < CUBE_FACE_COUNT; f++) {
      const key = makeTileKey({
        planetSeed,
        face: f as CubeFaceIndex,
        level: 0,
        tileX: 0,
        tileY: 0,
      });
      if (!this.allocator.has(key)) {
        return false;
      }
    }
    return true;
  }

  /** Pins all 6 LOD-0 root faces iff all 6 are currently resident. */
  pinPlanetRootTiles(planetSeed: number): boolean {
    if (!this.hasPlanetRootTilesCached(planetSeed)) return false;
    for (let f = 0; f < CUBE_FACE_COUNT; f++) {
      const key = makeTileKey({
        planetSeed,
        face: f as CubeFaceIndex,
        level: 0,
        tileX: 0,
        tileY: 0,
      });
      this.allocator.pin(key);
    }
    return true;
  }

  /** Safely unpins all 6 LOD-0 root faces for `planetSeed`. */
  unpinPlanetRootTiles(planetSeed: number): void {
    for (let f = 0; f < CUBE_FACE_COUNT; f++) {
      const key = makeTileKey({
        planetSeed,
        face: f as CubeFaceIndex,
        level: 0,
        tileX: 0,
        tileY: 0,
      });
      this.allocator.unpin(key);
    }
  }

  private getTileGenBindGroup(customHeightmapTex?: GPUTexture | null): GPUBindGroup {
    if (!customHeightmapTex) return this.tileGenBindGroup;
    const cached = this.customTileGenBGs.get(customHeightmapTex);
    if (cached) return cached;
    const bg = this.device.createBindGroup({
      label: 'planetTileGenCustomHeightBG',
      layout: this.tileGenPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.tileJobsBuffer } },
        { binding: 1, resource: this.mip0WriteView },
        { binding: 2, resource: this.climateSim.climateCacheView },
        { binding: 3, resource: this.climateSim.linearSampler },
        { binding: 4, resource: customHeightmapTex.createView() },
        { binding: 5, resource: this.heightmapSampler },
      ],
    });
    this.customTileGenBGs.set(customHeightmapTex, bg);
    return bg;
  }

  private submitChunk(chunk: ReadonlyArray<TileJobDescriptor>): void {
    const count = chunk.length;
    if (count === 0) return;

    // Group jobs by resolved custom heightmap texture (usually 1 group for 6 faces of the same body).
    const groups = new Map<GPUTexture | null, TileJobDescriptor[]>();
    for (let i = 0; i < count; i++) {
      const job = chunk[i];
      const hTex = job.planet.customHeightmapUrl
        ? getOrCreateGpuHeightmapTexture(this.device, job.planet.customHeightmapUrl)
        : null;
      const list = groups.get(hTex);
      if (list) list.push(job);
      else groups.set(hTex, [job]);
    }

    for (const [hTex, jobs] of groups.entries()) {
      this.submitSubBatch(jobs, hTex);
    }
  }

  private submitSubBatch(
    chunk: ReadonlyArray<TileJobDescriptor>,
    customHeightmapTex: GPUTexture | null
  ): void {
    const count = chunk.length;
    if (count === 0) return;

    const prepared: TileJobDescriptor[] = new Array(count);
    for (let i = 0; i < count; i++) {
      const job = chunk[i];
      const clim = this.climateSim.ensurePlanetClimate(job.planet, customHeightmapTex);
      prepared[i] = {
        ...job,
        climateBaseLayer: clim.baseLayer,
        hasClimate: clim.active,
        hasCustomHeightmap: Boolean(customHeightmapTex),
      };
      this.mipLayersStaging[i] = job.atlasLayer >>> 0;
    }

    packTileJobs(prepared, this.tileJobsStaging);

    this.device.queue.writeBuffer(
      this.tileJobsBuffer,
      0,
      this.tileJobsStaging,
      0,
      count * TILE_JOB_BYTE_LENGTH
    );
    this.device.queue.writeBuffer(
      this.mipLayersBuffer,
      0,
      this.mipLayersStaging.buffer,
      0,
      count * 4
    );

    const encoder = this.device.createCommandEncoder({
      label: `planetTileBatchEncoder_${count}`,
    });

    // Pass 0: Fused surface compute -> atlas mip 0
    const genPass = encoder.beginComputePass({ label: 'planetTileGenPass' });
    genPass.setPipeline(this.tileGenPipeline);
    genPass.setBindGroup(0, this.getTileGenBindGroup(customHeightmapTex));
    genPass.dispatchWorkgroups(
      Math.ceil(TILE_ALLOC_SIZE / 8),
      Math.ceil(TILE_ALLOC_SIZE / 8),
      count
    );
    genPass.end();

    // Passes 1..7: Box-filter mipmap cascade (separate pass per level for clean subresource barriers)
    for (let m = 0; m < TILE_MIP_LEVEL_COUNT - 1; m++) {
      const dstSize = getMipDimension(TILE_ALLOC_SIZE, m + 1);
      const wg = Math.ceil(dstSize / 8);
      const mipPass = encoder.beginComputePass({ label: `planetTileMipPass_${m + 1}` });
      mipPass.setPipeline(this.mipGenPipeline);
      mipPass.setBindGroup(0, this.mipBindGroups[m]);
      mipPass.dispatchWorkgroups(wg, wg, count);
      mipPass.end();
    }

    this.device.queue.submit([encoder.finish()]);
  }

  stats(): TileAtlasAllocatorStats {
    return this.allocator.stats();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.climateSim.destroy();
    this.texture.destroy();
    this.dummyHeightmapTex.destroy();
    this.customTileGenBGs.clear();
    this.tileJobsBuffer.destroy();
    this.mipLayersBuffer.destroy();
  }
}
