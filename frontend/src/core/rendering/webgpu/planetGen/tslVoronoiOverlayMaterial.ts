/**
 * Zook Astro — Analytical GPU-Shader Spherical Voronoi Overlay (TSL / WebGPU + WebGL2)
 *
 * Renders resolution-independent, screen-space anti-aliased Voronoi colony borders
 * directly on `UNIT_CUBESPHERE_HIGH` via a pooled `StorageBufferAttribute`.
 * When `atlasTexture` is provided, samples the exact `RGBA16F` terrain elevation
 * (`raw.r`) so land and ocean Voronoi domains separate sharply along the true shoreline.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial, StorageBufferAttribute } from 'three/webgpu';
import {
  Break,
  Fn,
  If,
  Loop,
  abs,
  attribute,
  clamp,
  dFdx,
  dFdy,
  dot,
  float,
  int,
  length,
  materialReference,
  max,
  mix,
  normalize,
  positionLocal,
  smoothstep,
  step,
  storage,
  texture,
  uint,
  uv,
  vec3,
  vec4,
} from 'three/tsl';
import { TILE_ALLOC_SIZE, TILE_INTERIOR_SIZE } from './tileAtlasAllocator';

export const MAX_VORONOI_SITES = 128;

export interface GlobeVoronoiSiteData {
  dir: [number, number, number];
  isOcean: boolean;
  colorHex: string;
  /** 0 = unclaimed, 1 = owned, 2 = queued order, 3 = selected */
  state: 0 | 1 | 2 | 3;
}

export interface TSLVoronoiOverlayOptions {
  atlasTexture?: THREE.DataArrayTexture | null;
  faceLayers?: readonly [number, number, number, number, number, number];
  seaLevel?: number;
  hasOcean?: boolean;
}

export interface TSLVoronoiOverlayHandle {
  material: MeshBasicNodeMaterial;
  updateSites: (sites: readonly GlobeVoronoiSiteData[]) => void;
  applyAtlasLayers: (
    layers: readonly [number, number, number, number, number, number],
    seaLevel: number,
    hasOcean: boolean
  ) => void;
  dispose: () => void;
}

const POOL_SLOTS = 4;
const VEC4S_PER_SITE = 2; // [dir.xyz, isOcean], [rgb, state]
const FLOATS_PER_SITE = VEC4S_PER_SITE * 4;
const SLOT_VEC4S = MAX_VORONOI_SITES * VEC4S_PER_SITE;
const SLOT_FLOATS = MAX_VORONOI_SITES * FLOATS_PER_SITE;
const TOTAL_VEC4S = POOL_SLOTS * SLOT_VEC4S;

const voronoiPoolData = new Float32Array(POOL_SLOTS * SLOT_FLOATS);
const voronoiPoolAttr = new StorageBufferAttribute(voronoiPoolData, 4);
const voronoiPoolFreeSlots: number[] = Array.from({ length: POOL_SLOTS }, (_, i) => POOL_SLOTS - 1 - i);
const voronoiPoolStorageNode = storage(voronoiPoolAttr, 'vec4', TOTAL_VEC4S).toReadOnly();

function queuePoolRange(): void {
  voronoiPoolAttr.clearUpdateRanges();
  voronoiPoolAttr.needsUpdate = true;
}

function allocateSlot(): number {
  return voronoiPoolFreeSlots.length > 0 ? voronoiPoolFreeSlots.pop()! : 0;
}

function releaseSlot(slot: number): void {
  if (slot >= 0 && slot < POOL_SLOTS && !voronoiPoolFreeSlots.includes(slot)) {
    voronoiPoolFreeSlots.push(slot);
  }
}

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0.35, 0.77, 1.0];
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const atlasColorNodeCache = new WeakMap<THREE.DataArrayTexture, ReturnType<ReturnType<typeof Fn>>>();
let noAtlasColorNode: ReturnType<ReturnType<typeof Fn>> | null = null;

function buildVoronoiColorNode(atlasTexture: THREE.DataArrayTexture | null) {
  return Fn(() => {
    const uLayers0 = materialReference('userData.layers0', 'vec4');
    const uLayers1 = materialReference('userData.layers1', 'vec4');
    const uSeaLevel = materialReference('userData.seaLevel', 'float');
    const uHasOcean = materialReference('userData.hasOcean', 'float');
    const uHasAtlas = materialReference('userData.hasAtlas', 'float');
    const uSiteCount = materialReference('userData.siteCount', 'uint');
    const uPoolOffset = materialReference('userData.poolOffset', 'uint');

    const p = normalize(positionLocal).toVar();
    // Compute screen-space derivatives in top-level uniform control flow (WGSL rule).
    const pxFoot = max(max(length(dFdx(p)), length(dFdy(p))), float(0.00012)).toVar();
    const elev = float(1.0).toVar();
    const elevGrad = float(0.0008).toVar();
    const pixelIsOcean = float(0.0).toVar();
    const oceanActive = float(0.0).toVar();

    if (atlasTexture) {
      const faceId = attribute('aFace', 'float');
      const layerF = uLayers0.x.toVar();
      layerF.assign(mix(layerF, uLayers0.y, step(0.5, faceId)));
      layerF.assign(mix(layerF, uLayers0.z, step(1.5, faceId)));
      layerF.assign(mix(layerF, uLayers0.w, step(2.5, faceId)));
      layerF.assign(mix(layerF, uLayers1.x, step(3.5, faceId)));
      layerF.assign(mix(layerF, uLayers1.y, step(4.5, faceId)));
      const layerIdx = int(layerF.add(0.5));
      const atlasUV = uv().mul(TILE_INTERIOR_SIZE).add(1.0).div(TILE_ALLOC_SIZE);
      const sampledElev = clamp(texture(atlasTexture, atlasUV).depth(layerIdx).r, 0.0, 1.0);
      const sampledGrad = max(abs(dFdx(sampledElev)).add(abs(dFdy(sampledElev))), float(0.0008));
      If(uHasAtlas.greaterThan(0.5), () => {
        elev.assign(sampledElev);
        elevGrad.assign(sampledGrad);
        oceanActive.assign(uHasOcean);
        pixelIsOcean.assign(step(sampledElev, uSeaLevel).mul(uHasOcean));
      });
    }

    const bestDot = float(-2.0).toVar();
    const secondDot = float(-2.0).toVar();
    const bestDir = vec3(0.0, 1.0, 0.0).toVar();
    const secondDir = vec3(0.0, 1.0, 0.0).toVar();
    const bestRgb = vec3(0.92, 0.95, 1.0).toVar();
    const bestState = float(0.0).toVar();

    Loop({ start: uint(0), end: uint(MAX_VORONOI_SITES), type: 'uint', condition: '<' }, ({ i }) => {
      If(uint(i).greaterThanEqual(uSiteCount), () => { Break(); });
      const baseIdx = uPoolOffset.add(uint(i).mul(uint(VEC4S_PER_SITE)));
      const sitePos = voronoiPoolStorageNode.element(baseIdx);
      const domainMatch = oceanActive.lessThan(0.5).or(abs(sitePos.w.sub(pixelIsOcean)).lessThan(0.5));
      If(domainMatch, () => {
        const d = dot(p, sitePos.xyz);
        If(d.greaterThan(bestDot), () => {
          secondDot.assign(bestDot);
          secondDir.assign(bestDir);
          bestDot.assign(d);
          bestDir.assign(sitePos.xyz);
          const siteCol = voronoiPoolStorageNode.element(baseIdx.add(uint(1)));
          bestRgb.assign(siteCol.xyz);
          bestState.assign(siteCol.w);
        }).ElseIf(d.greaterThan(secondDot), () => {
          secondDot.assign(d);
          secondDir.assign(sitePos.xyz);
        });
      });
    });

    const hasSecond = step(float(-1.5), secondDot);
    const edgeDist = bestDot.sub(secondDot).div(max(float(0.001), length(bestDir.sub(secondDir))));
    const distPx = mix(float(10.0), edgeDist.div(pxFoot), hasSecond);

    const isOwned = step(float(0.5), bestState).mul(step(bestState, float(1.5)));
    const isQueued = step(float(1.5), bestState).mul(step(bestState, float(2.5)));
    const isSelected = step(float(2.5), bestState);
    const isAnyClaimed = max(isOwned, max(isQueued, isSelected));

    const fillAlpha = isSelected.mul(0.22)
      .add(isOwned.mul(0.13))
      .add(isQueued.mul(0.09));

    const unclaimedWidth = mix(float(1.4), float(1.05), pixelIsOcean);
    const borderWidthPx = mix(unclaimedWidth, float(1.85), isAnyClaimed).toVar();
    borderWidthPx.assign(mix(borderWidthPx, float(2.7), isSelected));

    const borderMask = float(1.0).sub(
      smoothstep(borderWidthPx.sub(0.55), borderWidthPx.add(0.55), distPx)
    );

    const unclaimedAlpha = mix(float(0.68), float(0.42), pixelIsOcean);
    const baseBorderAlpha = mix(unclaimedAlpha, float(0.92), isAnyClaimed).toVar();
    baseBorderAlpha.assign(mix(baseBorderAlpha, float(0.99), isSelected));

    const unclaimedCol = mix(vec3(0.08, 0.14, 0.22), vec3(0.62, 0.84, 1.0), pixelIsOcean);
    const selBorderCol = mix(bestRgb, vec3(1.0, 0.96, 0.84), 0.45);
    const borderCol = mix(unclaimedCol, bestRgb, isAnyClaimed).toVar();
    borderCol.assign(mix(borderCol, selBorderCol, isSelected));

    const outRgb = mix(bestRgb, borderCol, borderMask).toVar();
    const outAlpha = max(fillAlpha, borderMask.mul(baseBorderAlpha)).toVar();

    const coastDistPx = abs(elev.sub(uSeaLevel)).div(elevGrad);
    const coastLine = float(1.0).sub(smoothstep(0.4, 1.85, coastDistPx)).mul(oceanActive);
    const coastColBase = mix(vec3(0.76, 0.91, 1.0), bestRgb, isOwned);
    const coastCol = mix(coastColBase, vec3(1.0, 0.93, 0.72), isSelected);
    const coastAlphaBase = mix(float(0.62), float(0.85), isOwned);
    const coastAlpha = mix(coastAlphaBase, float(0.95), isSelected);
    outRgb.assign(mix(outRgb, coastCol, coastLine.mul(0.92)));
    outAlpha.assign(max(outAlpha, coastLine.mul(coastAlpha)));

    const validMask = step(float(-1.5), bestDot);
    return vec4(outRgb, outAlpha.mul(validMask));
  })();
}

function getSharedVoronoiColorNode(atlasTexture: THREE.DataArrayTexture | null) {
  if (!atlasTexture) {
    if (!noAtlasColorNode) noAtlasColorNode = buildVoronoiColorNode(null);
    return noAtlasColorNode;
  }
  const cached = atlasColorNodeCache.get(atlasTexture);
  if (cached) return cached;
  const built = buildVoronoiColorNode(atlasTexture);
  atlasColorNodeCache.set(atlasTexture, built);
  return built;
}

export function createTSLVoronoiOverlayMaterial(
  options: TSLVoronoiOverlayOptions = {}
): TSLVoronoiOverlayHandle {
  const slot = allocateSlot();
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
  });

  const ud = material.userData;
  const layers = options.faceLayers ?? [0, 1, 2, 3, 4, 5];
  ud.layers0 = new THREE.Vector4(layers[0], layers[1], layers[2], layers[3]);
  ud.layers1 = new THREE.Vector4(layers[4], layers[5], 0, 0);
  ud.seaLevel = options.seaLevel ?? 0.5;
  ud.hasOcean = options.hasOcean ? 1.0 : 0.0;
  ud.hasAtlas = options.faceLayers ? 1.0 : 0.0;
  ud.siteCount = 0;
  ud.poolOffset = slot * SLOT_VEC4S;

  material.colorNode = getSharedVoronoiColorNode(options.atlasTexture ?? null);

  const updateSites = (sites: readonly GlobeVoronoiSiteData[]) => {
    const count = Math.min(sites.length, MAX_VORONOI_SITES);
    const baseFloat = slot * SLOT_FLOATS;
    for (let i = 0; i < count; i++) {
      const s = sites[i];
      const off = baseFloat + i * FLOATS_PER_SITE;
      voronoiPoolData[off] = s.dir[0];
      voronoiPoolData[off + 1] = s.dir[1];
      voronoiPoolData[off + 2] = s.dir[2];
      voronoiPoolData[off + 3] = s.isOcean ? 1.0 : 0.0;
      const [r, g, b] = hexToRgb01(s.colorHex);
      voronoiPoolData[off + 4] = r;
      voronoiPoolData[off + 5] = g;
      voronoiPoolData[off + 6] = b;
      voronoiPoolData[off + 7] = s.state;
    }
    if (count > 0) {
      queuePoolRange();
    }
    ud.siteCount = count;
  };

  const applyAtlasLayers = (
    nextLayers: readonly [number, number, number, number, number, number],
    seaLevel: number,
    hasOcean: boolean
  ) => {
    (ud.layers0 as THREE.Vector4).set(nextLayers[0], nextLayers[1], nextLayers[2], nextLayers[3]);
    (ud.layers1 as THREE.Vector4).set(nextLayers[4], nextLayers[5], 0, 0);
    ud.seaLevel = seaLevel;
    ud.hasOcean = hasOcean ? 1.0 : 0.0;
    ud.hasAtlas = 1.0;
  };

  return {
    material,
    updateSites,
    applyAtlasLayers,
    dispose: () => {
      releaseSlot(slot);
      material.dispose();
    },
  };
}
