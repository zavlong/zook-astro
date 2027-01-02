/**
 * Zook Astro — Procedural 2D Branching Filament Chart (`streamsTex`)
 *
 * Pre-rasterizes ~140 hierarchical meandering outflow trails & lightning forks
 * in `(axial u ∈ [0,1], azimuth v ∈ [0,1])` cylindrical coordinates using
 * `Math.max` compositing so crossing filaments never blow out:
 *   - R: razor-sharp core spine (~1.5 px sigma — blazing orange/gold veins)
 *   - G: narrow glowing filament aura (~4.5 px sigma)
 *   - B: broad fibrous silk streak (~14 px sigma)
 *   - A: periodic beaded Gaussian ionization/dust knots along arc length
 *
 * Seamless vertical (`v`) wrap tiles continuously across `atan2(z, y) / 2π`.
 */

import * as THREE from 'three';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function stampTrail(
  data: Uint8Array,
  width: number,
  height: number,
  u0: number,
  u1: number,
  v0: number,
  slopeV: number,
  meanderAmp: number,
  meanderFreq: number,
  phase: number,
  strength: number,
  knotFreq: number,
  knotPhase: number,
  sigmaScale: number
): void {
  const sigR = 1.45 * sigmaScale;
  const sigG = 4.2 * sigmaScale;
  const sigB = 13.5 * sigmaScale;
  const padY = Math.ceil(sigB * 2.5);
  const inv2R = 0.5 / (sigR * sigR);
  const inv2G = 0.5 / (sigG * sigG);
  const inv2B = 0.5 / (sigB * sigB);

  const xStart = Math.max(0, Math.floor(Math.min(u0, u1) * width));
  const xEnd = Math.min(width - 1, Math.ceil(Math.max(u0, u1) * width));
  const spanU = Math.max(1e-4, Math.abs(u1 - u0));
  const dirSign = u1 >= u0 ? 1 : -1;

  for (let x = xStart; x <= xEnd; x++) {
    const u = x / width;
    const t = Math.max(0, Math.min(1, ((u - u0) * dirSign) / spanU));
    // Smooth taper at waist and far lobe tips
    const endFade = Math.sin(Math.min(1, Math.max(0, t)) * Math.PI);
    const tipEnv = Math.pow(endFade, 0.42) * strength;
    if (tipEnv < 0.01) continue;

    // Multi-frequency meandering lightning curve
    const sway =
      meanderAmp * Math.sin(t * meanderFreq + phase) +
      meanderAmp * 0.42 * Math.sin(t * meanderFreq * 2.37 + phase * 1.9 + 0.7) +
      meanderAmp * 0.18 * Math.cos(t * meanderFreq * 5.1 + phase * 0.6);
    const vCenter = ((v0 + slopeV * t + sway) % 1 + 1) % 1;
    const yCenter = vCenter * height;

    // Periodic beaded knots along arc length
    const knotWave = 0.5 + 0.5 * Math.sin(t * knotFreq + knotPhase);
    const knotVal = Math.pow(knotWave, 6.0) * tipEnv;

    const yBase = Math.floor(yCenter);
    for (let dy = -padY; dy <= padY; dy++) {
      const y = ((yBase + dy) % height + height) % height;
      const dist = dy + (yBase - yCenter);
      const d2 = dist * dist;

      const r = Math.exp(-d2 * inv2R) * tipEnv;
      const g = Math.exp(-d2 * inv2G) * tipEnv * 0.92;
      const b = Math.exp(-d2 * inv2B) * tipEnv * 0.72;
      const a = Math.exp(-d2 * inv2G * 1.35) * knotVal;

      const idx = (y * width + x) * 4;
      const rB = Math.min(255, Math.round(r * 255));
      const gB = Math.min(255, Math.round(g * 255));
      const bB = Math.min(255, Math.round(b * 255));
      const aB = Math.min(255, Math.round(a * 255));

      if (rB > data[idx]) data[idx] = rB;
      if (gB > data[idx + 1]) data[idx + 1] = gB;
      if (bB > data[idx + 2]) data[idx + 2] = bB;
      if (aB > data[idx + 3]) data[idx + 3] = aB;
    }
  }
}

/** Builds a deterministic `width × height` RGBA branching filament chart buffer. */
export function buildFilamentStreamsData(width = 1024, height = 512, seed = 1337): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  const rand = mulberry32(seed);
  const scaleSigma = height / 512;

  // Primary outflow trunks radiating symmetrically from pinched waist to both lobe mouths
  const primaryCount = 46;
  for (let i = 0; i < primaryCount; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const u0 = 0.5 + side * (0.015 + rand() * 0.04);
    const u1 = 0.5 + side * (0.34 + rand() * 0.14);
    const v0 = rand();
    const slopeV = (rand() - 0.5) * 0.18;
    const mAmp = 0.012 + rand() * 0.026;
    const mFreq = 5.5 + rand() * 9.5;
    const phase = rand() * Math.PI * 2;
    const strength = 0.72 + rand() * 0.28;

    stampTrail(
      data, width, height, u0, u1, v0, slopeV, mAmp, mFreq, phase,
      strength, 14 + rand() * 18, rand() * Math.PI * 2, scaleSigma
    );

    // 2 forked secondary lightning branches per primary trunk
    const branchCount = rand() > 0.35 ? 2 : 1;
    for (let b = 0; b < branchCount; b++) {
      const splitT = 0.22 + rand() * 0.44;
      const bu0 = u0 + (u1 - u0) * splitT;
      const bu1 = Math.max(0.02, Math.min(0.98, bu0 + side * (0.08 + rand() * 0.16)));
      const bv0 = ((v0 + slopeV * splitT + mAmp * Math.sin(splitT * mFreq + phase)) % 1 + 1) % 1;
      const bSlope = slopeV * 0.5 + (b === 0 ? 1 : -1) * (0.04 + rand() * 0.09);

      stampTrail(
        data, width, height, bu0, bu1, bv0, bSlope,
        0.008 + rand() * 0.018, 9.0 + rand() * 12.0, rand() * Math.PI * 2,
        strength * (0.58 + rand() * 0.28), 18 + rand() * 20, rand() * Math.PI * 2,
        scaleSigma * 0.78
      );
    }
  }

  // Delicate cross-wisps & fine inner crackle threads
  for (let i = 0; i < 42; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const u0 = 0.5 + side * (0.06 + rand() * 0.22);
    const u1 = 0.5 + side * (0.28 + rand() * 0.19);
    stampTrail(
      data, width, height, u0, u1, rand(), (rand() - 0.5) * 0.24,
      0.01 + rand() * 0.022, 11 + rand() * 15, rand() * Math.PI * 2,
      0.40 + rand() * 0.30, 20 + rand() * 18, rand() * Math.PI * 2,
      scaleSigma * 0.62
    );
  }

  return data;
}

const STREAM_CACHE = new Map<number, THREE.DataTexture>();

/** Returns a cached `1024×512` mipmapped `DataTexture` for the given `threads` seed. */
export function getCachedStreamsTexture(seed: number): THREE.DataTexture {
  const key = seed >>> 0;
  const hit = STREAM_CACHE.get(key);
  if (hit) return hit;

  const w = 1024;
  const h = 512;
  const data = buildFilamentStreamsData(w, h, key || 1337);
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;

  if (STREAM_CACHE.size >= 4) {
    const oldestKey = STREAM_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      STREAM_CACHE.get(oldestKey)?.dispose();
      STREAM_CACHE.delete(oldestKey);
    }
  }
  STREAM_CACHE.set(key, tex);
  return tex;
}

/** Updates an existing `DataTexture` in place with a new seed (WebGPU bind-group safe). */
export function refillStreamsTexture(tex: THREE.DataTexture, seed: number): void {
  const img = tex.image as { width: number; height: number; data: Uint8Array };
  const nextData = buildFilamentStreamsData(img.width, img.height, seed >>> 0);
  img.data.set(nextData);
  tex.needsUpdate = true;
}
