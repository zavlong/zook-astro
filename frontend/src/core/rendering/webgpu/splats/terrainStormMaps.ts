/**
 * Zook Astro — Exact `#storm-meadow` Procedural Noise, 3D Gust & Spectral Wave Maps
 *
 * Direct 1:1 port of `WilliamLiu-1997/Gaussian-Splat-Lite` (Apache-2.0):
 *   - `examples/examples/storm-meadow/noiseMap.js` (`bakeNoise`)
 *   - `examples/examples/storm-meadow/gusts.js` (`paint`, `createGusts`)
 *   - `examples/examples/storm-meadow/waves.js` (`bakeWaves`)
 *
 * Provides a cached per-`GPUDevice` `@group(1)` bind group containing:
 *   @binding(0) stormNoiseTex  (256x256 rgba8unorm, 3 octaves from 32 cells, 9 mips)
 *   @binding(1) stormGustsTex  (256x256x13 r8unorm 3D texture updated incrementally)
 *   @binding(2) stormWavesTex  (512x512 rgba8unorm, [hSin, hCos, curvSin, curvCos], 10 mips)
 *   @binding(3) stormSlopesTex (512x512 rgba8unorm, [dxSin, dySin, dxCos, dyCos], 10 mips)
 *   @binding(4) stormCloudTex  (256x256 rgba8unorm, 4 octaves from 16 cells, 9 mips)
 *   @binding(5) stormSampler   (repeating trilinear sampler)
 */

export const GUST_SPAN = 480;
export const GUST_SIZE = 256;
export const GUST_STEP = 0.4;
export const GUST_FRAMES = Math.ceil(4.1 / GUST_STEP) + 2; // 13
export const WAVE_SIZE = 512;
export const WAVE_CYCLES = 12;

const GUST_SEED = 0x5a0019c7;

function createPrng(seedIn: number): () => number {
  let s = seedIn >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Smooth tiling 4-channel value noise (`storm-meadow/noiseMap.js` `bakeNoise`). */
export function bakeNoise(size: number, cellsIn: number, octaves = 1): Uint8Array {
  const sum = new Float32Array(size * size * 4);
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  let seed = 90217;
  let weight = 1;
  let total = 0;
  let cells = cellsIn;

  for (let octave = 0; octave < octaves; octave++, cells *= 2, weight /= 2) {
    const span = size / cells;
    const lattice = new Float32Array(cells * cells * 4);
    for (let i = 0; i < lattice.length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      lattice[i] = seed / 4294967296;
    }
    for (let y = 0; y < size; y++) {
      const jy = Math.floor(y / span);
      const jy1 = (jy + 1) % cells;
      const v = fade((y - jy * span) / span);
      const rowOut = y * size;
      for (let x = 0; x < size; x++) {
        const ix = Math.floor(x / span);
        const ix1 = (ix + 1) % cells;
        const u = fade((x - ix * span) / span);
        const a = 4 * (ix + cells * jy);
        const b = 4 * (ix1 + cells * jy);
        const c = 4 * (ix + cells * jy1);
        const d = 4 * (ix1 + cells * jy1);
        const out = 4 * (rowOut + x);
        for (let k = 0; k < 4; k++) {
          const low = lattice[a + k] + (lattice[b + k] - lattice[a + k]) * u;
          const high = lattice[c + k] + (lattice[d + k] - lattice[c + k]) * u;
          sum[out + k] += weight * (low + (high - low) * v);
        }
      }
    }
    total += weight;
  }

  const out = new Uint8Array(sum.length);
  const invTotal = 255 / Math.max(total, 1e-6);
  for (let i = 0; i < sum.length; i++) {
    out[i] = Math.round(sum[i] * invTotal);
  }
  return out;
}

/** Paint one slice of the 3D gust texture (`storm-meadow/gusts.js` `paint`). */
export function paintGustSlice(pixels: Uint8ClampedArray, frame: number, seed = GUST_SEED): void {
  const cell = GUST_SPAN / GUST_SIZE;
  pixels.fill(128);
  const lookback = Math.ceil(10.5 / GUST_STEP);
  for (let batch = frame - lookback; batch < frame; batch++) {
    const rand = createPrng((seed + Math.imul(batch, 0x9e3779b1)) >>> 0);
    for (let i = 0; i < 180; i++) {
      const x = rand() * GUST_SIZE;
      const z = rand() * GUST_SIZE;
      const elapsed = (frame - batch - rand()) * GUST_STEP;
      const life = 4.5 + 6 * rand();
      const age = elapsed / life;
      const vx = (rand() - 0.5) * 3.6;
      const vz = (rand() - 0.5) * 2.4;
      const rx = ((3.5 + rand() * 10) / cell) * (0.64 + 0.58 * age);
      const rz = ((8 + rand() * 11) / cell) * (0.68 + 0.52 * age);
      const shear = (rand() - 0.5) * 1.5;
      const peak = (70 + rand() * 54) * (rand() < 0.5 ? -1 : 1);
      if (age < 0 || age >= 1) continue;
      const cx = x + (vx * elapsed) / cell;
      const cz = z + (vz * elapsed) / cell;
      const s = Math.sin(Math.PI * age);
      const strength = peak * s * s;

      const j0 = Math.ceil(cz - rz);
      const j1 = Math.floor(cz + rz);
      for (let j = j0; j <= j1; j++) {
        const v = (j - cz) / rz;
        const center = cx + shear * rx * v;
        const row = (((j % GUST_SIZE) + GUST_SIZE) % GUST_SIZE) * GUST_SIZE;
        const k0 = Math.ceil(center - rx);
        const k1 = Math.floor(center + rx);
        for (let k = k0; k <= k1; k++) {
          const u = (k - center) / rx;
          const f = 1 - u * u - v * v;
          if (f > 0) {
            const idx = row + (((k % GUST_SIZE) + GUST_SIZE) % GUST_SIZE);
            pixels[idx] += strength * f * f;
          }
        }
      }
    }
  }
}

/** Two-phase seamless directional wave-packet spectrum (`storm-meadow/waves.js` `bakeWaves`). */
export function bakeWaves(): { waves: Uint8Array; slopes: Uint8Array } {
  const size = WAVE_SIZE;
  const mask = size - 1;
  const rand = createPrng(9909);
  const field = new Float32Array(size * size * 2);
  const wavelength = size / WAVE_CYCLES;
  const step = (2 * Math.PI) / wavelength;
  let energy = 0;

  for (let n = 0; n < 256; n++) {
    const cx = Math.floor(rand() * size);
    const cy = Math.floor(rand() * size);
    const radius = Math.round(wavelength * (1.15 + 1.49 * rand()));
    const angle = (rand() + rand() - 1) * 0.79;
    const frequency = 0.53 + 1.06 * rand();
    const k = step * frequency;
    const dx = k * Math.sin(angle);
    const dy = k * Math.cos(angle);
    const bend = ((rand() - 0.5) * 1.25 * k) / radius;
    const stretch = ((rand() - 0.5) * 0.55 * k) / radius;
    const phase = rand() * 2 * Math.PI;
    const amplitude = 1 / frequency;
    const radius2 = radius * radius;

    for (let j = -radius; j <= radius; j++) {
      const row = ((cy + j) & mask) * size;
      const rowPhase = phase + (dy + stretch * j) * j;
      const half = Math.floor(Math.sqrt(radius2 - j * j));
      for (let i = -half; i <= half; i++) {
        const p = rowPhase + (dx + bend * i) * i;
        const u = 1 - (i * i + j * j) / radius2;
        const weight = u * u * u * amplitude;
        const ix = 2 * (row + ((cx + i) & mask));
        field[ix] += weight * Math.sin(p);
        field[ix + 1] += weight * Math.cos(p);
        energy += weight * weight;
      }
    }
  }

  const gain = 0.138 * Math.sqrt((2 * size * size) / Math.max(energy, 1e-6));
  const invStep2 = 1 / (step * step);
  const inv2Step = 1 / (2 * step);
  const waves = new Uint8ClampedArray(size * size * 4);
  const slopes = new Uint8ClampedArray(waves.length);
  const pack = (value: number) => 255 * (0.5 + gain * value);

  for (let j = 0; j < size; j++) {
    const jm = ((j - 1) & mask) * size;
    const jp = ((j + 1) & mask) * size;
    const j0 = j * size;
    for (let i = 0; i < size; i++) {
      const im = (i - 1) & mask;
      const ip = (i + 1) & mask;
      const k = j0 + i;
      const o4 = 4 * k;
      for (let q = 0; q < 2; q++) {
        const h = field[2 * k + q];
        const left = field[2 * (j0 + im) + q];
        const right = field[2 * (j0 + ip) + q];
        const below = field[2 * (jm + i) + q];
        const above = field[2 * (jp + i) + q];
        waves[o4 + q] = pack(h);
        waves[o4 + 2 + q] = pack((4 * h - left - right - below - above) * invStep2);
        slopes[o4 + 2 * q] = pack((right - left) * inv2Step);
        slopes[o4 + 2 * q + 1] = pack((above - below) * inv2Step);
      }
    }
  }

  return {
    waves: new Uint8Array(waves.buffer),
    slopes: new Uint8Array(slopes.buffer),
  };
}

/** Build a complete box-filtered mipmap chain for an RGBA8 square texture. */
function buildRgbaMipChain(base: Uint8Array, size: number): Uint8Array[] {
  const levels: Uint8Array[] = [base];
  let cur = base;
  let w = size;
  while (w > 1) {
    const nw = w >> 1;
    const next = new Uint8Array(nw * nw * 4);
    for (let y = 0; y < nw; y++) {
      const r0 = (y * 2) * w;
      const r1 = (y * 2 + 1) * w;
      for (let x = 0; x < nw; x++) {
        const c0 = (r0 + x * 2) * 4;
        const c1 = c0 + 4;
        const c2 = (r1 + x * 2) * 4;
        const c3 = c2 + 4;
        const dst = (y * nw + x) * 4;
        next[dst] = (cur[c0] + cur[c1] + cur[c2] + cur[c3] + 2) >> 2;
        next[dst + 1] = (cur[c0 + 1] + cur[c1 + 1] + cur[c2 + 1] + cur[c3 + 1] + 2) >> 2;
        next[dst + 2] = (cur[c0 + 2] + cur[c1 + 2] + cur[c2 + 2] + cur[c3 + 2] + 2) >> 2;
        next[dst + 3] = (cur[c0 + 3] + cur[c1 + 3] + cur[c2 + 3] + cur[c3 + 3] + 2) >> 2;
      }
    }
    levels.push(next);
    cur = next;
    w = nw;
  }
  return levels;
}

function uploadRgbaMipTexture(device: GPUDevice, label: string, data: Uint8Array, size: number): GPUTexture {
  const mips = buildRgbaMipChain(data, size);
  const tex = device.createTexture({
    label,
    size: { width: size, height: size, depthOrArrayLayers: 1 },
    mipLevelCount: mips.length,
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  for (let level = 0; level < mips.length; level++) {
    const dim = size >> level;
    const buf = mips[level];
    device.queue.writeTexture(
      { texture: tex, mipLevel: level },
      buf.buffer as ArrayBuffer,
      { bytesPerRow: dim * 4, rowsPerImage: dim },
      { width: dim, height: dim, depthOrArrayLayers: 1 }
    );
  }
  return tex;
}

export interface StormMapsResources {
  bgl: GPUBindGroupLayout;
  bindGroup: GPUBindGroup;
  noiseTex: GPUTexture;
  gustsTex: GPUTexture;
  wavesTex: GPUTexture;
  slopesTex: GPUTexture;
  cloudTex: GPUTexture;
  sampler: GPUSampler;
  updateGusts(device: GPUDevice, timeSec: number): void;
  dispose(): void;
}

const stormMapsCache = new WeakMap<GPUDevice, StormMapsResources>();

export function getOrCreateStormMaps(device: GPUDevice): StormMapsResources {
  const existing = stormMapsCache.get(device);
  if (existing) return existing;

  const noiseTex = uploadRgbaMipTexture(device, 'stormNoiseTex', bakeNoise(256, 32, 3), 256);
  const cloudTex = uploadRgbaMipTexture(device, 'stormCloudTex', bakeNoise(256, 16, 4), 256);
  const bakedWaves = bakeWaves();
  const wavesTex = uploadRgbaMipTexture(device, 'stormWavesTex', bakedWaves.waves, WAVE_SIZE);
  const slopesTex = uploadRgbaMipTexture(device, 'stormSlopesTex', bakedWaves.slopes, WAVE_SIZE);

  const gustsTex = device.createTexture({
    label: 'stormGustsTex',
    size: { width: GUST_SIZE, height: GUST_SIZE, depthOrArrayLayers: GUST_FRAMES },
    dimension: '3d',
    format: 'r8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });

  const sampler = device.createSampler({
    label: 'stormMapsSampler',
    addressModeU: 'repeat',
    addressModeV: 'repeat',
    addressModeW: 'repeat',
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
  });

  const CVF = GPUShaderStage.COMPUTE | GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const bgl = device.createBindGroupLayout({
    label: 'stormMapsGroup1BGL',
    entries: [
      { binding: 0, visibility: CVF, texture: { sampleType: 'float', viewDimension: '2d' } },
      { binding: 1, visibility: CVF, texture: { sampleType: 'float', viewDimension: '3d' } },
      { binding: 2, visibility: CVF, texture: { sampleType: 'float', viewDimension: '2d' } },
      { binding: 3, visibility: CVF, texture: { sampleType: 'float', viewDimension: '2d' } },
      { binding: 4, visibility: CVF, texture: { sampleType: 'float', viewDimension: '2d' } },
      { binding: 5, visibility: CVF, sampler: { type: 'filtering' } },
    ],
  });

  const bindGroup = device.createBindGroup({
    label: 'stormMapsGroup1BG',
    layout: bgl,
    entries: [
      { binding: 0, resource: noiseTex.createView() },
      { binding: 1, resource: gustsTex.createView() },
      { binding: 2, resource: wavesTex.createView() },
      { binding: 3, resource: slopesTex.createView() },
      { binding: 4, resource: cloudTex.createView() },
      { binding: 5, resource: sampler },
    ],
  });

  const sliceClamped = new Uint8ClampedArray(GUST_SIZE * GUST_SIZE);
  const sliceBytes = new Uint8Array(sliceClamped.buffer);
  let lastFrame: number | null = null;

  function updateGusts(dev: GPUDevice, timeSec: number): void {
    const next = Math.floor(Math.max(0, timeSec) / GUST_STEP) + 1;
    if (next === lastFrame) return;
    const first = lastFrame !== null && next > lastFrame && next - lastFrame < GUST_FRAMES
      ? lastFrame + 1
      : next - GUST_FRAMES + 1;
    for (let frame = first; frame <= next; frame++) {
      const z = ((frame % GUST_FRAMES) + GUST_FRAMES) % GUST_FRAMES;
      paintGustSlice(sliceClamped, frame, GUST_SEED);
      dev.queue.writeTexture(
        { texture: gustsTex, origin: { x: 0, y: 0, z } },
        sliceBytes.buffer as ArrayBuffer,
        { bytesPerRow: GUST_SIZE, rowsPerImage: GUST_SIZE },
        { width: GUST_SIZE, height: GUST_SIZE, depthOrArrayLayers: 1 }
      );
    }
    lastFrame = next;
  }

  // Pre-warm all 13 temporal slices cleanly before the first rendered frame.
  updateGusts(device, 0);

  const res: StormMapsResources = {
    bgl,
    bindGroup,
    noiseTex,
    gustsTex,
    wavesTex,
    slopesTex,
    cloudTex,
    sampler,
    updateGusts,
    dispose() {
      noiseTex.destroy();
      gustsTex.destroy();
      wavesTex.destroy();
      slopesTex.destroy();
      cloudTex.destroy();
      stormMapsCache.delete(device);
    },
  };

  stormMapsCache.set(device, res);
  return res;
}
