/**
 * Zook Astro — Stage 2 Tile Atlas LRU Slot Allocator & 96-Byte `TileJob` Packer
 *
 * Pure CPU data structures managing fixed-size `RGBA16F` `texture_2d_array` slots
 * (`130×130` allocated = `128×128` interior + 1-texel gutter on every edge) and
 * batch-safe storage-buffer `TileJob` packing (zero `writeBuffer` race conditions).
 */

import {
  PLANET_PARAMS_WORD_COUNT,
  SHARED_PLANET_PARAMS_BUFFER,
  packPlanetParams,
  type PlanetParams,
} from './planetParams';

export const TILE_INTERIOR_SIZE = 384;
export const TILE_GUTTER = 1;
export const TILE_ALLOC_SIZE = TILE_INTERIOR_SIZE + TILE_GUTTER * 2; // 386
export const TILE_MIP_LEVEL_COUNT = Math.floor(Math.log2(TILE_ALLOC_SIZE)) + 1; // 9 (386->193->96->48->24->12->6->3->1)
export const CUBE_FACE_COUNT = 6;

/** `TileJob` storage struct size: 32-byte header (8 words) + 64-byte `PlanetParams` (16 words) = 96 bytes. */
export const TILE_JOB_HEADER_WORDS = 8;
export const TILE_JOB_WORD_COUNT = TILE_JOB_HEADER_WORDS + PLANET_PARAMS_WORD_COUNT; // 24
export const TILE_JOB_BYTE_LENGTH = TILE_JOB_WORD_COUNT * 4; // 96

export const DEFAULT_ATLAS_CAPACITY = 192;
export const DEFAULT_MAX_BATCH_SIZE = 32;

/** Cube-sphere face index: 0=+X, 1=-X, 2=+Y, 3=-Y, 4=+Z, 5=-Z. */
export type CubeFaceIndex = 0 | 1 | 2 | 3 | 4 | 5;

export interface TileCoord {
  planetSeed: number;
  face: CubeFaceIndex;
  level: number;
  tileX: number;
  tileY: number;
}

export interface TileJobDescriptor {
  face: CubeFaceIndex;
  level: number;
  tileX: number;
  tileY: number;
  atlasLayer: number;
  planet: PlanetParams;
  climateBaseLayer?: number;
  hasClimate?: boolean;
  hasCustomHeightmap?: boolean;
}

export interface TileSlotAcquisition {
  layer: number;
  hit: boolean;
  evictedKey: string | null;
}

export interface TileAtlasAllocatorStats {
  capacity: number;
  used: number;
  free: number;
  pinned: number;
}

interface SlotEntry {
  key: string;
  layer: number;
  lastUsedTick: number;
  pinCount: number;
}

export function makeTileKey(coord: TileCoord): string {
  return `${coord.planetSeed >>> 0}:${coord.face}:${coord.level}:${coord.tileX}:${coord.tileY}`;
}

export function getMipDimension(baseSize: number, level: number): number {
  return Math.max(1, baseSize >> level);
}

/**
 * Lightweight LRU allocator for fixed-capacity `texture_2d_array` atlas layers.
 * Supports pinning so active root/focused tiles are never evicted mid-frame.
 */
export class TileAtlasAllocator {
  readonly capacity: number;
  private readonly freeLayers: number[] = [];
  private readonly byKey = new Map<string, SlotEntry>();
  private readonly byLayer: Array<SlotEntry | null>;
  private tick = 0;

  constructor(capacity = DEFAULT_ATLAS_CAPACITY) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError(`TileAtlasAllocator capacity must be a positive integer (got ${capacity}).`);
    }
    this.capacity = capacity;
    this.byLayer = new Array<SlotEntry | null>(capacity).fill(null);
    for (let i = capacity - 1; i >= 0; i--) {
      this.freeLayers.push(i);
    }
  }

  acquire(key: string): TileSlotAcquisition {
    const existing = this.byKey.get(key);
    if (existing) {
      existing.lastUsedTick = ++this.tick;
      return { layer: existing.layer, hit: true, evictedKey: null };
    }

    if (this.freeLayers.length > 0) {
      const layer = this.freeLayers.pop()!;
      const entry: SlotEntry = { key, layer, lastUsedTick: ++this.tick, pinCount: 0 };
      this.byKey.set(key, entry);
      this.byLayer[layer] = entry;
      return { layer, hit: false, evictedKey: null };
    }

    let lruEntry: SlotEntry | null = null;
    for (const entry of this.byKey.values()) {
      if (entry.pinCount > 0) continue;
      if (!lruEntry || entry.lastUsedTick < lruEntry.lastUsedTick) {
        lruEntry = entry;
      }
    }

    if (!lruEntry) {
      throw new Error(
        `TileAtlasAllocator exhausted: all ${this.capacity} atlas layers are pinned.`
      );
    }

    const evictedKey = lruEntry.key;
    const layer = lruEntry.layer;
    this.byKey.delete(evictedKey);

    const nextEntry: SlotEntry = { key, layer, lastUsedTick: ++this.tick, pinCount: 0 };
    this.byKey.set(key, nextEntry);
    this.byLayer[layer] = nextEntry;
    return { layer, hit: false, evictedKey };
  }

  has(key: string): boolean {
    return this.byKey.has(key);
  }

  getLayer(key: string): number | null {
    return this.byKey.get(key)?.layer ?? null;
  }

  touch(key: string): boolean {
    const entry = this.byKey.get(key);
    if (!entry) return false;
    entry.lastUsedTick = ++this.tick;
    return true;
  }

  pin(key: string): boolean {
    const entry = this.byKey.get(key);
    if (!entry) return false;
    entry.pinCount += 1;
    entry.lastUsedTick = ++this.tick;
    return true;
  }

  unpin(key: string): boolean {
    const entry = this.byKey.get(key);
    if (!entry || entry.pinCount <= 0) return false;
    entry.pinCount -= 1;
    return true;
  }

  release(key: string): boolean {
    const entry = this.byKey.get(key);
    if (!entry) return false;
    this.byKey.delete(key);
    this.byLayer[entry.layer] = null;
    this.freeLayers.push(entry.layer);
    return true;
  }

  releasePlanet(planetSeed: number): number {
    const prefix = `${planetSeed >>> 0}:`;
    let released = 0;
    for (const [key, entry] of this.byKey.entries()) {
      if (key.startsWith(prefix)) {
        this.byKey.delete(key);
        this.byLayer[entry.layer] = null;
        this.freeLayers.push(entry.layer);
        released += 1;
      }
    }
    return released;
  }

  clear(): void {
    this.byKey.clear();
    this.byLayer.fill(null);
    this.freeLayers.length = 0;
    for (let i = this.capacity - 1; i >= 0; i--) {
      this.freeLayers.push(i);
    }
    this.tick = 0;
  }

  stats(): TileAtlasAllocatorStats {
    let pinned = 0;
    for (const entry of this.byKey.values()) {
      if (entry.pinCount > 0) pinned += 1;
    }
    return {
      capacity: this.capacity,
      used: this.byKey.size,
      free: this.freeLayers.length,
      pinned,
    };
  }
}

const tileJobViewCache = new WeakMap<ArrayBuffer, Uint32Array>();

/**
 * Packs a batch of `TileJobDescriptor`s into a contiguous 96-byte-stride storage buffer.
 * Each job embeds its own 64-byte `PlanetParams` snapshot, preventing any `writeBuffer`
 * race when dispatching multiple tiles or planets in a single `queue.submit()`.
 */
export function packTileJobs(
  jobs: ReadonlyArray<TileJobDescriptor>,
  outBuffer?: ArrayBuffer
): ArrayBuffer {
  const requiredBytes = jobs.length * TILE_JOB_BYTE_LENGTH;
  const target = outBuffer ?? new ArrayBuffer(requiredBytes);
  if (target.byteLength < requiredBytes) {
    throw new RangeError(
      `packTileJobs outBuffer must be at least ${requiredBytes} bytes (got ${target.byteLength}).`
    );
  }

  let u32 = tileJobViewCache.get(target);
  if (!u32) {
    u32 = new Uint32Array(target);
    tileJobViewCache.set(target, u32);
  }

  const planetU32 = SHARED_PLANET_PARAMS_BUFFER.u32;
  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i];
    const base = i * TILE_JOB_WORD_COUNT;

    // 32-byte header (words 0..7)
    u32[base + 0] = job.face >>> 0;
    u32[base + 1] = job.level >>> 0;
    u32[base + 2] = job.tileX >>> 0;
    u32[base + 3] = job.tileY >>> 0;
    u32[base + 4] = job.atlasLayer >>> 0;
    u32[base + 5] = (job.climateBaseLayer ?? 0) >>> 0;
    u32[base + 6] = job.hasClimate ? 1 : 0;
    u32[base + 7] = job.hasCustomHeightmap ? 1 : 0;

    // Embedded 64-byte PlanetParams (words 8..23)
    packPlanetParams(job.planet, SHARED_PLANET_PARAMS_BUFFER);
    for (let w = 0; w < PLANET_PARAMS_WORD_COUNT; w++) {
      u32[base + TILE_JOB_HEADER_WORDS + w] = planetU32[w];
    }
  }

  return target;
}
