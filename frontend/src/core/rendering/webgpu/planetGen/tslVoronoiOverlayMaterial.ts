/**
 * Zook Astro — Analytical GPU-Shader Spherical Voronoi Overlay (TSL / WebGPU + WebGL2)
 *
 * Renders:
 *   1. `material`      — crisp screen-space anti-aliased Voronoi colony & coastline borders
 *                        (elevated above clouds).
 *   2. `ruralMaterial` — tile-scoped Agriculture (1), Mining (2), and Solar/Energy (3)
 *                        rural surface zones strictly inside built tiles (below clouds).
 *
 * Both materials share a single pooled `StorageBufferAttribute` slot (zero duplicate uploads).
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
  cameraViewMatrix,
  clamp,
  dFdx,
  dFdy,
  dot,
  float,
  floor,
  int,
  length,
  materialReference,
  max,
  mix,
  normalView,
  normalize,
  positionLocal,
  positionWorld,
  smoothstep,
  step,
  storage,
  texture,
  uint,
  uv,
  vec3,
  vec4,
  wgslFn,
} from 'three/tsl';
import { TILE_ALLOC_SIZE, TILE_INTERIOR_SIZE } from './tileAtlasAllocator';
import { wgslEvalTileRural } from './tslVoronoiRuralWgsl';

export const MAX_VORONOI_SITES = 128;

export interface GlobeVoronoiSiteData {
  dir: [number, number, number];
  isOcean: boolean;
  /** Water-barrier landmass id (Earth: 1=Ocean, 2..13=continents/islands; procedural: contiguous components). */
  landmassId?: number;
  colorHex: string;
  /** 0 = unclaimed, 1 = owned, 2 = queued order, 3 = selected, 4 = hovered */
  state: 0 | 1 | 2 | 3 | 4;
  /** 0 = none, 1 = agriculture, 2 = mining/extraction, 3 = solar/energy, 4 = urban metropolis, 5 = industrial/spaceport */
  ruralKind?: 0 | 1 | 2 | 3 | 4 | 5;
}

export interface TSLVoronoiOverlayOptions {
  atlasTexture?: THREE.DataArrayTexture | null;
  faceLayers?: readonly [number, number, number, number, number, number];
  seaLevel?: number;
  hasOcean?: boolean;
  useEarthRegions?: boolean;
  lightDir?: THREE.Vector3;
  displayLayer?: number;
  planetSeedF?: number;
  overlayOpacity?: number;
  overlayContrast?: number;
  iceFreezeK?: number;
}

interface ValueRef<T> {
  value: T;
}

export interface TSLVoronoiOverlayHandle {
  material: MeshBasicNodeMaterial;
  ruralMaterial: MeshBasicNodeMaterial;
  ruralUniforms: {
    lightDir: ValueRef<THREE.Vector3>;
    displayLayer: ValueRef<number>;
    planetSeedF: ValueRef<number>;
  };
  borderUniforms: {
    overlayOpacity: ValueRef<number>;
    overlayContrast: ValueRef<number>;
    iceFreezeK: ValueRef<number>;
  };
  updateSites: (sites: readonly GlobeVoronoiSiteData[]) => void;
  setOverlayOpacity: (opacity: number) => void;
  setOverlayContrast: (contrast: number) => void;
  applyAtlasLayers: (
    layers: readonly [number, number, number, number, number, number],
    seaLevel: number,
    hasOcean: boolean,
    useEarthRegions?: boolean
  ) => void;
  dispose: () => void;
}

const POOL_SLOTS = 4;
const VEC4S_PER_SITE = 2; // [dir.xyz, isOcean], [rgb, state + ruralKind * 4]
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

function makePropRef<T>(ud: Record<string, unknown>, key: string): ValueRef<T> {
  return {
    get value(): T { return ud[key] as T; },
    set value(v: T) { ud[key] = v; },
  };
}

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0.35, 0.77, 1.0];
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const borderNodeCache = new WeakMap<THREE.DataArrayTexture, ReturnType<ReturnType<typeof Fn>>>();
let noAtlasBorderNode: ReturnType<ReturnType<typeof Fn>> | null = null;

const ruralNodeCache = new WeakMap<THREE.DataArrayTexture, ReturnType<ReturnType<typeof Fn>>>();
let noAtlasRuralNode: ReturnType<ReturnType<typeof Fn>> | null = null;

/**
 * Native WGSL water-barrier landmass classifier matching `getEarthLandmassIdAtLatLon`
 * in `src/game/sim/earthLandMask.ts` verbatim (13 landmasses, Red Sea / Med / Channel /
 * Korea Strait / South China Sea / Singapore Strait / Caribbean barriers).
 */
const wgslEvalEarthLandmass = wgslFn(`
  fn evalEarthLandmass(p: vec3<f32>, pixelIsOcean: f32, useEarthRegions: f32) -> f32 {
    if (useEarthRegions < 0.5) {
      return pixelIsOcean;
    }
    if (pixelIsOcean > 0.5) {
      return 1.0;
    }
    let rad2deg: f32 = 57.2957795;
    let latDeg = asin(clamp(p.y, -1.0, 1.0)) * rad2deg;
    let lonDeg = atan2(p.x, p.z) * rad2deg;

    if (latDeg < -60.0) { return 13.0; }
    if (latDeg >= 59.0 && lonDeg >= -74.0 && lonDeg <= -11.0) { return 5.0; }
    if (latDeg >= 11.2 && latDeg <= 23.6 && lonDeg >= -85.2 && lonDeg <= -59.5 && !(latDeg < 18.0 && lonDeg < -82.5)) { return 4.0; }
    if (lonDeg >= -83.0 && lonDeg <= -33.0 && latDeg >= -60.0 && (latDeg < 8.5 || (latDeg < 12.6 && lonDeg > -77.5))) { return 3.0; }
    if (lonDeg >= -168.5 && lonDeg < -30.0 && latDeg >= 6.0) { return 2.0; }
    if (latDeg >= 49.9 && latDeg <= 61.2 && lonDeg >= -11.0 && lonDeg <= 2.1 && (latDeg > 50.95 || lonDeg < -0.5)) { return 7.0; }

    var medLat: f32 = 33.2;
    if (lonDeg < 3.0) { medLat = 35.95; }
    else if (lonDeg < 12.2) { medLat = 37.35; }
    else if (lonDeg < 20.0) { medLat = 35.2; }
    let redSeaLon = 32.55 + (30.0 - latDeg) * 0.618;
    if (latDeg >= -36.0 && latDeg <= medLat && lonDeg >= -20.0 && lonDeg <= 52.0 && (latDeg <= 12.4 || lonDeg < redSeaLon)) { return 8.0; }

    if (latDeg >= 24.0 && latDeg <= 45.6 && lonDeg >= 129.4 && lonDeg <= 146.5) { return 9.0; }
    if (latDeg >= 5.5 && latDeg <= 21.5 && lonDeg >= 117.0 && lonDeg <= 127.5) { return 10.0; }
    if (latDeg >= -11.5 && latDeg <= 5.5 && lonDeg >= 95.0 && lonDeg <= 141.0 && !(latDeg > 1.25 && lonDeg < 104.5)) { return 11.0; }
    if (latDeg >= -60.0 && latDeg < -10.5 && lonDeg >= 110.0) { return 12.0; }

    return 6.0;
  }
`);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildPixelRegionNode(p: any, pixelIsOcean: any, uUseEarthRegions: any) {
  return wgslEvalEarthLandmass({
    p,
    pixelIsOcean,
    useEarthRegions: uUseEarthRegions,
  });
}

function buildVoronoiBorderColorNode(atlasTexture: THREE.DataArrayTexture | null) {
  return Fn(() => {
    const uLayers0 = materialReference('userData.layers0', 'vec4');
    const uLayers1 = materialReference('userData.layers1', 'vec4');
    const uSeaLevel = materialReference('userData.seaLevel', 'float');
    const uHasOcean = materialReference('userData.hasOcean', 'float');
    const uHasAtlas = materialReference('userData.hasAtlas', 'float');
    const uUseEarthRegions = materialReference('userData.useEarthRegions', 'float');
    const uSiteCount = materialReference('userData.siteCount', 'uint');
    const uPoolOffset = materialReference('userData.poolOffset', 'uint');
    const uOverlayOpacity = clamp(materialReference('userData.overlayOpacity', 'float'), float(0.0), float(1.0));
    const uOverlayContrast = clamp(materialReference('userData.overlayContrast', 'float'), float(0.2), float(2.0));
    const uIceFreezeK = materialReference('userData.iceFreezeK', 'float');

    const p = normalize(positionLocal).toVar();
    // Compute screen-space derivatives in top-level uniform control flow (WGSL rule).
    const pxFoot = max(max(length(dFdx(p)), length(dFdy(p))), float(0.00012)).toVar();
    const elev = float(1.0).toVar();
    const elevGrad = float(0.0008).toVar();
    const pixelIsOcean = float(0.0).toVar();
    const pixelIsIce = float(0.0).toVar();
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
      const atlasSample = texture(atlasTexture, atlasUV).depth(layerIdx);
      const sampledElev = clamp(atlasSample.r, 0.0, 1.0);
      const sampledTempK = atlasSample.g;
      const sampledGrad = max(abs(dFdx(sampledElev)).add(abs(dFdy(sampledElev))), float(0.0008));
      If(uHasAtlas.greaterThan(0.5), () => {
        elev.assign(sampledElev);
        elevGrad.assign(sampledGrad);
        oceanActive.assign(uHasOcean);
        pixelIsOcean.assign(step(sampledElev, uSeaLevel).mul(uHasOcean));
        If(uUseEarthRegions.lessThan(0.5).and(uIceFreezeK.greaterThan(1.0)), () => {
          pixelIsIce.assign(step(sampledTempK, uIceFreezeK));
        });
      });
    }

    const baseRegion = buildPixelRegionNode(p, pixelIsOcean, uUseEarthRegions).toVar();
    const pixelRegion = mix(baseRegion, float(2.0), pixelIsIce).toVar();
    const domainClipActive = max(oceanActive, step(1.0, uIceFreezeK).mul(float(1.0).sub(uUseEarthRegions)));

    const bestDot = float(-2.0).toVar();
    const secondDot = float(-2.0).toVar();
    const bestDir = vec3(0.0, 1.0, 0.0).toVar();
    const secondDir = vec3(0.0, 1.0, 0.0).toVar();
    const bestRgb = vec3(0.92, 0.95, 1.0).toVar();
    const bestPacked = float(0.0).toVar();

    Loop({ start: uint(0), end: uint(MAX_VORONOI_SITES), type: 'uint', condition: '<' }, ({ i }) => {
      If(uint(i).greaterThanEqual(uSiteCount), () => { Break(); });
      const baseIdx = uPoolOffset.add(uint(i).mul(uint(VEC4S_PER_SITE)));
      const sitePos = voronoiPoolStorageNode.element(baseIdx);
      const domainMatch = domainClipActive.lessThan(0.5).or(abs(sitePos.w.sub(pixelRegion)).lessThan(0.5));
      If(domainMatch, () => {
        const d = dot(p, sitePos.xyz);
        If(d.greaterThan(bestDot), () => {
          secondDot.assign(bestDot);
          secondDir.assign(bestDir);
          bestDot.assign(d);
          bestDir.assign(sitePos.xyz);
          const siteCol = voronoiPoolStorageNode.element(baseIdx.add(uint(1)));
          bestRgb.assign(siteCol.xyz);
          bestPacked.assign(siteCol.w);
        }).ElseIf(d.greaterThan(secondDot), () => {
          secondDot.assign(d);
          secondDir.assign(sitePos.xyz);
        });
      });
    });

    // Unpack state (0..4) + ruralKind * 8
    const bestState = bestPacked.sub(floor(bestPacked.add(0.25).div(8.0)).mul(8.0));
    const hasSecond = step(float(-1.5), secondDot);
    const edgeDist = bestDot.sub(secondDot).div(max(float(0.001), length(bestDir.sub(secondDir))));
    const distPx = mix(float(10.0), edgeDist.div(pxFoot), hasSecond);

    const isOwned = step(float(0.5), bestState).mul(step(bestState, float(1.5)));
    const isQueued = step(float(1.5), bestState).mul(step(bestState, float(2.5)));
    const isSelected = step(float(2.5), bestState).mul(step(bestState, float(3.5)));
    const isHovered = step(float(3.5), bestState);
    const isAnyClaimed = max(isOwned, max(isQueued, max(isSelected, isHovered)));

    // Contrast + saturation shaping applied directly to tile fill color.
    const contrastedRgb = clamp(bestRgb.sub(0.5).mul(uOverlayContrast).add(0.5), float(0.0), float(1.0));
    const luma = dot(contrastedRgb, vec3(0.2126, 0.7152, 0.0722));
    const satScale = clamp(uOverlayContrast.mul(0.65).add(0.35), float(0.2), float(2.2));
    const styledRgb = clamp(mix(vec3(luma, luma, luma), contrastedRgb, satScale), float(0.0), float(1.0));

    // Full 0%..100% fill opacity scale (0% = invisible tile fill, 100% = solid opaque).
    // Queued / pending-colonization tiles (`state == 2`) render with diagonal stripes.
    const stripePhase = p.x.add(p.y).add(p.z).mul(48.0);
    const stripeMask = step(float(0.45), stripePhase.sub(floor(stripePhase)));
    const ownedFill = uOverlayOpacity;
    const queuedFill = uOverlayOpacity.mul(mix(float(0.28), float(0.88), stripeMask));
    const hoveredFill = clamp(uOverlayOpacity.mul(0.95).add(0.06), float(0.0), float(1.0));
    const selectedFill = clamp(uOverlayOpacity.mul(0.98).add(0.08), float(0.0), float(1.0));
    const fillAlpha = isSelected.mul(selectedFill)
      .add(isHovered.mul(hoveredFill))
      .add(isQueued.mul(queuedFill))
      .add(isOwned.mul(ownedFill));
    const borderFade = mix(float(0.65), float(1.0), uOverlayOpacity);

    // Crisp bold outlines on owned/queued territories, hairline on unclaimed.
    const unclaimedWidth = mix(float(0.72), float(0.55), pixelIsOcean);
    const borderWidthPx = mix(unclaimedWidth, float(2.0), isOwned).toVar();
    borderWidthPx.assign(mix(borderWidthPx, float(1.7), isQueued));
    borderWidthPx.assign(mix(borderWidthPx, float(2.2), isHovered));
    borderWidthPx.assign(mix(borderWidthPx, float(2.6), isSelected));

    const borderMask = float(1.0).sub(
      smoothstep(borderWidthPx.sub(0.45), borderWidthPx.add(0.45), distPx)
    );

    const unclaimedAlpha = mix(float(0.24), float(0.12), pixelIsOcean);
    const baseBorderAlpha = mix(unclaimedAlpha, float(0.88), isOwned).toVar();
    baseBorderAlpha.assign(mix(baseBorderAlpha, float(0.80), isQueued));
    baseBorderAlpha.assign(mix(baseBorderAlpha, float(0.94), isHovered));
    baseBorderAlpha.assign(mix(baseBorderAlpha, float(1.0), isSelected));
    baseBorderAlpha.assign(baseBorderAlpha.mul(borderFade));

    const unclaimedCol = mix(vec3(0.84, 0.90, 0.96), vec3(0.55, 0.78, 0.96), pixelIsOcean);
    const ownedBorderCol = mix(styledRgb, vec3(1.0, 1.0, 1.0), 0.14);
    const hovBorderCol = mix(styledRgb, vec3(1.0, 1.0, 1.0), 0.35);
    const selBorderCol = mix(styledRgb, vec3(1.0, 0.94, 0.68), 0.60);
    const borderCol = mix(unclaimedCol, ownedBorderCol, isAnyClaimed).toVar();
    borderCol.assign(mix(borderCol, hovBorderCol, isHovered));
    borderCol.assign(mix(borderCol, selBorderCol, isSelected));

    const outRgb = mix(styledRgb, borderCol, borderMask).toVar();
    const outAlpha = max(fillAlpha, borderMask.mul(baseBorderAlpha)).toVar();

    const coastDistPx = abs(elev.sub(uSeaLevel)).div(elevGrad);
    const coastLine = float(1.0).sub(smoothstep(0.3, 1.25, coastDistPx)).mul(oceanActive);
    const coastColBase = mix(vec3(0.76, 0.91, 1.0), ownedBorderCol, isOwned);
    const coastCol = mix(coastColBase, vec3(1.0, 0.93, 0.72), max(isSelected, isHovered.mul(0.5)));
    const coastAlphaBase = mix(float(0.32), float(0.88), isOwned);
    const coastAlpha = mix(coastAlphaBase, float(0.96), max(isSelected, isHovered.mul(0.7))).mul(borderFade);
    outRgb.assign(mix(outRgb, coastCol, coastLine.mul(0.88)));
    outAlpha.assign(max(outAlpha, coastLine.mul(coastAlpha)));

    const validMask = step(float(-1.5), bestDot);
    return vec4(outRgb, outAlpha.mul(validMask));
  })();
}

function buildVoronoiRuralColorNode(atlasTexture: THREE.DataArrayTexture | null) {
  return Fn(() => {
    const uLayers0 = materialReference('userData.layers0', 'vec4');
    const uLayers1 = materialReference('userData.layers1', 'vec4');
    const uSeaLevel = materialReference('userData.seaLevel', 'float');
    const uHasOcean = materialReference('userData.hasOcean', 'float');
    const uHasAtlas = materialReference('userData.hasAtlas', 'float');
    const uUseEarthRegions = materialReference('userData.useEarthRegions', 'float');
    const uSiteCount = materialReference('userData.siteCount', 'uint');
    const uPoolOffset = materialReference('userData.poolOffset', 'uint');
    const uLightDir = materialReference('userData.lightDir', 'vec3');
    const uDisplayLayer = materialReference('userData.displayLayer', 'float');
    const uPlanetSeedF = materialReference('userData.planetSeedF', 'float');

    const p = normalize(positionLocal).toVar();
    const pxFoot = max(max(length(dFdx(p)), length(dFdy(p))), float(0.00012)).toVar();
    const elev = float(1.0).toVar();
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
      If(uHasAtlas.greaterThan(0.5), () => {
        elev.assign(sampledElev);
        oceanActive.assign(uHasOcean);
        pixelIsOcean.assign(step(sampledElev, uSeaLevel).mul(uHasOcean));
      });
    }

    const pixelRegion = buildPixelRegionNode(p, pixelIsOcean, uUseEarthRegions).toVar();

    const bestDot = float(-2.0).toVar();
    const secondDot = float(-2.0).toVar();
    const bestDir = vec3(0.0, 1.0, 0.0).toVar();
    const secondDir = vec3(0.0, 1.0, 0.0).toVar();
    const bestPacked = float(0.0).toVar();

    Loop({ start: uint(0), end: uint(MAX_VORONOI_SITES), type: 'uint', condition: '<' }, ({ i }) => {
      If(uint(i).greaterThanEqual(uSiteCount), () => { Break(); });
      const baseIdx = uPoolOffset.add(uint(i).mul(uint(VEC4S_PER_SITE)));
      const sitePos = voronoiPoolStorageNode.element(baseIdx);
      const domainMatch = oceanActive.lessThan(0.5).or(abs(sitePos.w.sub(pixelRegion)).lessThan(0.5));
      If(domainMatch, () => {
        const d = dot(p, sitePos.xyz);
        If(d.greaterThan(bestDot), () => {
          secondDot.assign(bestDot);
          secondDir.assign(bestDir);
          bestDot.assign(d);
          bestDir.assign(sitePos.xyz);
          bestPacked.assign(voronoiPoolStorageNode.element(baseIdx.add(uint(1))).w);
        }).ElseIf(d.greaterThan(secondDot), () => {
          secondDot.assign(d);
          secondDir.assign(sitePos.xyz);
        });
      });
    });

    const ruralKind = floor(bestPacked.add(0.25).div(8.0));
    const hasSecond = step(float(-1.5), secondDot);
    const edgeDist = mix(
      float(1.0),
      bestDot.sub(secondDot).div(max(float(0.001), length(bestDir.sub(secondDir)))),
      hasSecond
    );

    const geomN = normalize(normalView);
    const L = normalize(cameraViewMatrix.mul(vec4(normalize(uLightDir.sub(positionWorld)), 0.0)).xyz);
    const geomNdl = dot(geomN, L);
    const ndl = max(float(0.0), geomNdl);
    const nightMask = smoothstep(0.12, -0.22, geomNdl);

    const outCol = wgslEvalTileRural({
      p,
      siteDir: bestDir,
      meta4: vec4(ruralKind, edgeDist, elev, uSeaLevel),
      cfg4: vec4(oceanActive, pxFoot, uDisplayLayer, uPlanetSeedF),
      lit4: vec4(ndl, nightMask, 0.0, 0.0),
    });

    const validMask = step(float(-1.5), bestDot).mul(float(1.0).sub(pixelIsOcean.mul(oceanActive)));
    return vec4(outCol.xyz, outCol.w.mul(validMask));
  })();
}

function getSharedBorderNode(atlasTexture: THREE.DataArrayTexture | null) {
  if (!atlasTexture) {
    if (!noAtlasBorderNode) noAtlasBorderNode = buildVoronoiBorderColorNode(null);
    return noAtlasBorderNode;
  }
  const cached = borderNodeCache.get(atlasTexture);
  if (cached) return cached;
  const built = buildVoronoiBorderColorNode(atlasTexture);
  borderNodeCache.set(atlasTexture, built);
  return built;
}

function getSharedRuralNode(atlasTexture: THREE.DataArrayTexture | null) {
  if (!atlasTexture) {
    if (!noAtlasRuralNode) noAtlasRuralNode = buildVoronoiRuralColorNode(null);
    return noAtlasRuralNode;
  }
  const cached = ruralNodeCache.get(atlasTexture);
  if (cached) return cached;
  const built = buildVoronoiRuralColorNode(atlasTexture);
  ruralNodeCache.set(atlasTexture, built);
  return built;
}

export function createTSLVoronoiOverlayMaterial(
  options: TSLVoronoiOverlayOptions = {}
): TSLVoronoiOverlayHandle {
  const slot = allocateSlot();
  const layers = options.faceLayers ?? [0, 1, 2, 3, 4, 5];

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
  });
  const ruralMaterial = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  const ud = material.userData;
  const rud = ruralMaterial.userData;

  const initShared = (target: Record<string, unknown>) => {
    target.layers0 = new THREE.Vector4(layers[0], layers[1], layers[2], layers[3]);
    target.layers1 = new THREE.Vector4(layers[4], layers[5], 0, 0);
    target.seaLevel = options.seaLevel ?? 0.5;
    target.hasOcean = options.hasOcean ? 1.0 : 0.0;
    target.hasAtlas = options.faceLayers ? 1.0 : 0.0;
    target.useEarthRegions = options.useEarthRegions ? 1.0 : 0.0;
    target.siteCount = 0;
    target.poolOffset = slot * SLOT_VEC4S;
  };
  initShared(ud);
  initShared(rud);
  ud.overlayOpacity = Math.max(0, Math.min(1, options.overlayOpacity ?? 0.4));
  ud.overlayContrast = Math.max(0.2, Math.min(2, options.overlayContrast ?? 1.0));
  ud.iceFreezeK = Math.max(0, options.iceFreezeK ?? 0);

  rud.lightDir = options.lightDir?.clone() ?? new THREE.Vector3(24, 10, 14);
  rud.displayLayer = options.displayLayer ?? 0;
  rud.planetSeedF = options.planetSeedF ?? 0;

  const atlasTex = options.atlasTexture ?? null;
  material.colorNode = getSharedBorderNode(atlasTex);
  ruralMaterial.colorNode = getSharedRuralNode(atlasTex);

  const updateSites = (sites: readonly GlobeVoronoiSiteData[]) => {
    const count = Math.min(sites.length, MAX_VORONOI_SITES);
    const baseFloat = slot * SLOT_FLOATS;
    for (let i = 0; i < count; i++) {
      const s = sites[i];
      const off = baseFloat + i * FLOATS_PER_SITE;
      voronoiPoolData[off] = s.dir[0];
      voronoiPoolData[off + 1] = s.dir[1];
      voronoiPoolData[off + 2] = s.dir[2];
      voronoiPoolData[off + 3] = s.landmassId !== undefined ? s.landmassId : s.isOcean ? 1.0 : 0.0;
      const [r, g, b] = hexToRgb01(s.colorHex);
      voronoiPoolData[off + 4] = r;
      voronoiPoolData[off + 5] = g;
      voronoiPoolData[off + 6] = b;
      voronoiPoolData[off + 7] = s.state + (s.ruralKind ?? 0) * 8;
    }
    if (count > 0) {
      queuePoolRange();
    }
    ud.siteCount = count;
    rud.siteCount = count;
  };

  const applyAtlasLayers = (
    nextLayers: readonly [number, number, number, number, number, number],
    seaLevel: number,
    hasOcean: boolean,
    useEarthRegions?: boolean
  ) => {
    for (const target of [ud, rud]) {
      (target.layers0 as THREE.Vector4).set(nextLayers[0], nextLayers[1], nextLayers[2], nextLayers[3]);
      (target.layers1 as THREE.Vector4).set(nextLayers[4], nextLayers[5], 0, 0);
      target.seaLevel = seaLevel;
      target.hasOcean = hasOcean ? 1.0 : 0.0;
      target.hasAtlas = 1.0;
      if (useEarthRegions !== undefined) {
        target.useEarthRegions = useEarthRegions ? 1.0 : 0.0;
      }
    }
  };

  return {
    material,
    ruralMaterial,
    ruralUniforms: {
      lightDir: makePropRef<THREE.Vector3>(rud, 'lightDir'),
      displayLayer: makePropRef<number>(rud, 'displayLayer'),
      planetSeedF: makePropRef<number>(rud, 'planetSeedF'),
    },
    borderUniforms: {
      overlayOpacity: makePropRef<number>(ud, 'overlayOpacity'),
      overlayContrast: makePropRef<number>(ud, 'overlayContrast'),
      iceFreezeK: makePropRef<number>(ud, 'iceFreezeK'),
    },
    updateSites,
    setOverlayOpacity: (opacity: number) => {
      ud.overlayOpacity = Math.max(0, Math.min(1, opacity));
    },
    setOverlayContrast: (contrast: number) => {
      ud.overlayContrast = Math.max(0.2, Math.min(2, contrast));
    },
    applyAtlasLayers,
    dispose: () => {
      releaseSlot(slot);
      material.dispose();
      ruralMaterial.dispose();
    },
  };
}
