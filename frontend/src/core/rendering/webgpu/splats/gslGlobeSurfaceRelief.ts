/**
 * Zook Astro — Cube-Sphere Atlas Loader & 4-Tap Mountain Relief Normals for 2DGS Globes
 *
 * Extracted from `gslGlobeModifiers.ts` so every module stays cleanly `<= 500` lines.
 * Strictly uses `three/tsl` nodes + integer `textureLoad(atlasTexture, ivec2(texelF)).depth(layerIdx)`
 * for identical execution on BOTH WebGPU compute and WebGL2 fallback.
 */

import type * as THREE from 'three';
import type { Node } from 'three/webgpu';
import {
  If, abs, clamp, cross, dot, float, floor, fract, int, ivec2,
  length, max, min, mix, normalize, sin, smoothstep, step, textureLoad,
  vec2, vec3,
} from 'three/tsl';
import { TILE_ALLOC_SIZE, TILE_INTERIOR_SIZE } from '../planetGen/tileAtlasAllocator';

export function hash3(p: Node<'vec3'>): Node<'float'> {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453123));
}

export function noise3(p: Node<'vec3'>): Node<'float'> {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0)));
  const nx00 = mix(hash3(i), hash3(i.add(vec3(1.0, 0.0, 0.0))), u.x);
  const nx10 = mix(hash3(i.add(vec3(0.0, 1.0, 0.0))), hash3(i.add(vec3(1.0, 1.0, 0.0))), u.x);
  const nx01 = mix(hash3(i.add(vec3(0.0, 0.0, 1.0))), hash3(i.add(vec3(1.0, 0.0, 1.0))), u.x);
  const nx11 = mix(hash3(i.add(vec3(0.0, 1.0, 1.0))), hash3(i.add(vec3(1.0, 1.0, 1.0))), u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

/**
 * Samples Zook Astro's `RGBA16F` cube-sphere `DataArrayTexture` via integer
 * `textureLoad(atlasTexture, ivec2(texelF)).depth(layerIdx)` (WebGPU + WebGL2 safe).
 */
export function loadCubeAtlasTexel(
  atlasTexture: THREE.DataArrayTexture,
  dir: Node<'vec3'>,
  uLayers0: Node<'vec4'>,
  uLayers1: Node<'vec4'>
): Node<'vec4'> {
  const ad = abs(dir);
  const isX = step(ad.y, ad.x).mul(step(ad.z, ad.x));
  const isY = float(1.0).sub(isX).mul(step(ad.z, ad.y));

  const fxNeg = step(dir.x, float(0.0));
  const fxMa = max(ad.x, float(1e-4));
  const fxU = mix(dir.z.negate(), dir.z, fxNeg).div(fxMa).mul(0.5).add(0.5);
  const fxV = dir.y.div(fxMa).mul(0.5).add(0.5);

  const fyNeg = step(dir.y, float(0.0));
  const fyMa = max(ad.y, float(1e-4));
  const fyU = dir.x.div(fyMa).mul(0.5).add(0.5);
  const fyV = mix(dir.z.negate(), dir.z, fyNeg).div(fyMa).mul(0.5).add(0.5);

  const fzNeg = step(dir.z, float(0.0));
  const fzMa = max(ad.z, float(1e-4));
  const fzU = mix(dir.x, dir.x.negate(), fzNeg).div(fzMa).mul(0.5).add(0.5);
  const fzV = dir.y.div(fzMa).mul(0.5).add(0.5);

  const faceF = mix(mix(float(4.0).add(fzNeg), float(2.0).add(fyNeg), isY), fxNeg, isX);
  const fu = clamp(mix(mix(fzU, fyU, isY), fxU, isX), float(0.0), float(1.0));
  const fv = clamp(mix(mix(fzV, fyV, isY), fxV, isX), float(0.0), float(1.0));

  const layerF = uLayers0.x.toVar();
  layerF.assign(mix(layerF, uLayers0.y, step(0.5, faceF)));
  layerF.assign(mix(layerF, uLayers0.z, step(1.5, faceF)));
  layerF.assign(mix(layerF, uLayers0.w, step(2.5, faceF)));
  layerF.assign(mix(layerF, uLayers1.x, step(3.5, faceF)));
  layerF.assign(mix(layerF, uLayers1.y, step(4.5, faceF)));
  const texelF = clamp(vec2(fu, fv).mul(TILE_INTERIOR_SIZE).add(1.0), vec2(0.0), vec2(TILE_ALLOC_SIZE - 1.0));
  return textureLoad(atlasTexture, ivec2(texelF)).depth(int(layerF.add(0.5))) as unknown as Node<'vec4'>;
}

/** 3-octave procedural fBm elevation fallback when no cube-sphere atlas is bound. */
export function evalProceduralFallbackElev(
  dir: Node<'vec3'>,
  seedShift: Node<'float'>
): Node<'float'> {
  const np = dir.mul(3.1).add(vec3(seedShift, seedShift.mul(-0.5), seedShift.mul(0.7)));
  const n0 = noise3(np);
  const n1 = noise3(np.mul(2.3).add(vec3(4.1, -2.3, 1.7)));
  const n2 = noise3(np.mul(6.4).add(vec3(-2.8, 5.1, 3.4)));
  return clamp(n0.mul(0.56).add(n1.mul(0.30)).add(n2.mul(0.14)), 0.0, 1.0);
}

export interface GlobeSurfaceReliefParams {
  atlasTexture: THREE.DataArrayTexture | null;
  localDir: Node<'vec3'>;
  seedShift: Node<'float'>;
  hasAtlas: Node<'float'>;
  uLayers0: Node<'vec4'>;
  uLayers1: Node<'vec4'>;
  seaLevel: Node<'float'>;
  hasOcean: Node<'float'>;
  isNoSurface: Node<'float'>;
  centerElev: Node<'float'>;
}

export interface GlobeSurfaceReliefResult {
  localReliefN: Node<'vec3'>;
  slopeMag: Node<'float'>;
  valleyAO: Node<'float'>;
  ridgeMask: Node<'float'>;
}

/**
 * Evaluates a 4-tap central-difference elevation stencil on the unit sphere to derive
 * crisp sculpted mountain/crater slope normals, valley ambient occlusion, and ridge masks
 * for Full 2DGS orbital globe surfels (zero perturbation over oceans or gas giants).
 */
export function evalGlobeSurfaceRelief(p: GlobeSurfaceReliefParams): GlobeSurfaceReliefResult {
  const eps = float(0.0055);
  const refUp = vec3(
    step(float(0.88), abs(p.localDir.y)),
    float(1.0).sub(step(float(0.88), abs(p.localDir.y))),
    float(0.0)
  );
  const T = normalize(cross(refUp, p.localDir));
  const B = normalize(cross(p.localDir, T));

  const dirR = normalize(p.localDir.add(T.mul(eps)));
  const dirL = normalize(p.localDir.sub(T.mul(eps)));
  const dirU = normalize(p.localDir.add(B.mul(eps)));
  const dirD = normalize(p.localDir.sub(B.mul(eps)));

  const hR = evalProceduralFallbackElev(dirR, p.seedShift).toVar();
  const hL = evalProceduralFallbackElev(dirL, p.seedShift).toVar();
  const hU = evalProceduralFallbackElev(dirU, p.seedShift).toVar();
  const hD = evalProceduralFallbackElev(dirD, p.seedShift).toVar();

  if (p.atlasTexture) {
    If(p.hasAtlas.greaterThan(0.5), () => {
      hR.assign(clamp(loadCubeAtlasTexel(p.atlasTexture!, dirR, p.uLayers0, p.uLayers1).x, 0.0, 1.0));
      hL.assign(clamp(loadCubeAtlasTexel(p.atlasTexture!, dirL, p.uLayers0, p.uLayers1).x, 0.0, 1.0));
      hU.assign(clamp(loadCubeAtlasTexel(p.atlasTexture!, dirU, p.uLayers0, p.uLayers1).x, 0.0, 1.0));
      hD.assign(clamp(loadCubeAtlasTexel(p.atlasTexture!, dirD, p.uLayers0, p.uLayers1).x, 0.0, 1.0));
    });
  }

  const dT = hR.sub(hL).mul(0.5);
  const dB = hU.sub(hD).mul(0.5);
  const slopeMag = length(vec2(dT, dB));

  const laplacian = hL.add(hR).add(hD).add(hU).mul(0.25).sub(p.centerElev);
  const valleyAO = clamp(float(1.0).sub(max(float(0.0), laplacian).mul(9.5)), 0.58, 1.0);
  const ridgeMask = smoothstep(0.004, 0.026, max(float(0.0), laplacian.negate()));

  const isOcean = p.hasOcean.mul(smoothstep(p.seaLevel.add(0.008), p.seaLevel.sub(0.008), p.centerElev));
  const altNorm = clamp(
    p.centerElev.sub(p.seaLevel).div(max(float(0.01), float(1.0).sub(p.seaLevel))).mul(p.hasOcean)
      .add(p.centerElev.mul(float(1.0).sub(p.hasOcean))),
    0.0,
    1.0
  );
  const landMask = float(1.0).sub(isOcean).mul(float(1.0).sub(p.isNoSurface));
  const bumpGain = float(6.8).mul(landMask).mul(float(0.45).add(smoothstep(0.04, 0.55, altNorm).mul(0.85)));

  const rawPert = T.mul(dT).add(B.mul(dB)).mul(bumpGain);
  const pLen = length(rawPert);
  const pertVec = rawPert.mul(min(float(0.72), pLen).div(max(pLen, float(1e-5))));
  const localReliefN = normalize(p.localDir.sub(pertVec));

  return { localReliefN, slopeMag, valleyAO, ridgeMask };
}
