/**
 * Zook Astro — Stage 3 Unified TSL `RGBA16F` Tile-Atlas Planet Material
 *
 * Thin TSL shell delegating all heavy biome, district, road, rural Voronoi,
 * night-light, and overlay math to pure native WGSL (`tslAtlasPlanetWgslHelpers.ts`)
 * so `WGSLNodeBuilder` skips massive JS AST traversal (cutting Surface View open lag
 * from ~850 ms down to <30 ms).
 *
 * Branches in-fragment on `displayLayer: u32`:
 *   0 = Satellite, 1 = Biomes, 2 = Topography, 3 = Temperature, 4 = Moisture
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial, StorageBufferAttribute } from 'three/webgpu';
import {
  Fn, If, Loop, Break, attribute, storage, texture, uv, int, uint, float,
  vec2, vec3, vec4, mix, clamp, smoothstep, step, mod, pow, dot, cross, atan,
  asin, floor, min, max, length, normalize, dFdx, dFdy, positionLocal,
  positionWorld, normalView, positionViewDirection, cameraViewMatrix,
  modelNormalMatrix, modelWorldMatrixInverse,
} from 'three/tsl';
import type Node from 'three/src/nodes/core/Node.js';
import { matRef } from '../tslCompat';
import { TILE_ALLOC_SIZE, TILE_INTERIOR_SIZE } from './tileAtlasAllocator';
import { evalOrbitalRingShadow } from '../splats/gslGlobeRingShadow';
import { evalOrbitalCastCloudShadow } from './tslGlobeCloudField';
import type { PlanetParams } from './planetParams';
import type { PlanetVisualPalette } from './planetParamsBuilder';
import {
  CITY_POINT_FLOATS,
  MAX_COLONY_CITIES,
  MAX_INTER_CITY_ROADS,
  MAX_ROAD_SEGMENTS,
  ROAD_SEGMENT_FLOATS,
  packCityPointsStorage,
  packRoadSegmentsStorage,
  type CityPoint,
  type RoadSegment,
} from './planetCityField';
import {
  wgslApplyOverlays,
  wgslBlendCityBiome,
  wgslBlendRoadColor,
  wgslEvalCityCoreSuburb,
  wgslEvalCityDistricts,
  wgslEvalDiagLayer,
  wgslEvalNaturalBiome,
  wgslEvalNightLights,
  wgslEvalRoadSegment,
  wgslEvalRuralOverlay,
  wgslEvalSurfaceMasks,
} from './tslAtlasPlanetWgslHelpers';

const CITY_POOL_SLOTS = 64;
const CITY_VEC4S_PER_SLOT = MAX_COLONY_CITIES * 4;
const cityPoolData = new Float32Array(CITY_POOL_SLOTS * MAX_COLONY_CITIES * CITY_POINT_FLOATS);
const cityPoolAttr = new StorageBufferAttribute(cityPoolData, 4);
const cityPoolFreeSlots: number[] = Array.from({ length: CITY_POOL_SLOTS }, (_, i) => CITY_POOL_SLOTS - 1 - i);
const cityPoolStorageNode = storage(cityPoolAttr, 'vec4').toReadOnly();

const ROAD_POOL_SLOTS = 17;
const ROAD_VEC4S_PER_SLOT = MAX_ROAD_SEGMENTS * 2;
const roadPoolData = new Float32Array(ROAD_POOL_SLOTS * MAX_ROAD_SEGMENTS * ROAD_SEGMENT_FLOATS);
const roadPoolAttr = new StorageBufferAttribute(roadPoolData, 4);
const roadPoolFreeSlots: number[] = Array.from({ length: ROAD_POOL_SLOTS - 1 }, (_, i) => ROAD_POOL_SLOTS - 1 - i);
const roadPoolStorageNode = storage(roadPoolAttr, 'vec4').toReadOnly();

function queueBufferRange(attr: StorageBufferAttribute, start: number, count: number): void {
  if (count <= 0) return;
  const end = start + count;
  for (let i = 0; i < attr.updateRanges.length; i++) {
    const r = attr.updateRanges[i];
    if (start <= r.start + r.count && end >= r.start) {
      const nextStart = Math.min(r.start, start);
      const nextEnd = Math.max(r.start + r.count, end);
      r.start = nextStart;
      r.count = nextEnd - nextStart;
      attr.needsUpdate = true;
      return;
    }
  }
  attr.addUpdateRange(start, count);
  attr.needsUpdate = true;
}

function allocateRoadPoolSlot(): number {
  return roadPoolFreeSlots.length > 0 ? roadPoolFreeSlots.pop()! : 0;
}

function releaseRoadPoolSlot(slot: number): void {
  if (slot > 0 && slot < ROAD_POOL_SLOTS && !roadPoolFreeSlots.includes(slot)) {
    const floatOff = slot * MAX_ROAD_SEGMENTS * ROAD_SEGMENT_FLOATS;
    roadPoolData.fill(0, floatOff, floatOff + MAX_ROAD_SEGMENTS * ROAD_SEGMENT_FLOATS);
    queueBufferRange(roadPoolAttr, floatOff, ROAD_SEGMENT_FLOATS);
    roadPoolFreeSlots.push(slot);
  }
}

function allocateCityPoolSlot(): number {
  return cityPoolFreeSlots.length > 0 ? cityPoolFreeSlots.pop()! : 0;
}

function releaseCityPoolSlot(slot: number): void {
  if (slot >= 0 && slot < CITY_POOL_SLOTS && !cityPoolFreeSlots.includes(slot)) {
    cityPoolFreeSlots.push(slot);
  }
}

export interface ValueRef<T> {
  value: T;
}

export interface TSLAtlasPlanetOptions {
  atlasTexture: THREE.DataArrayTexture;
  faceLayers?: readonly [number, number, number, number, number, number];
  params?: PlanetParams;
  palette?: PlanetVisualPalette;
  displayLayer?: number;
  cloudCoverage?: number;
  overlayFlags?: number;
  lightDir?: THREE.Vector3;
  starColorHex?: string;
  baseColorHex?: string;
  colonyIntensity?: number;
  cityColorHex?: string;
  bumpScale?: number;
  hasAtlas?: boolean;
  opacity?: number;
  simplified?: boolean | number;
  isWorldLight?: boolean;
  /** When false (default), surface shader stays cloud-free so a separate elevated 3D cloud shell owns clouds. */
  renderSurfaceClouds?: boolean;
  /** Optional pre-programmed equirectangular albedo texture replacing satellite biome color. */
  customAlbedoTexture?: THREE.Texture | null;
}

export interface TSLAtlasPlanetHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    displayLayer: ValueRef<number>;
    cloudCoverage: ValueRef<number>;
    overlayFlags: ValueRef<number>;
    hasAtlas: ValueRef<number>;
    opacity: ValueRef<number>;
    simplified: ValueRef<number>;
    lightDir: ValueRef<THREE.Vector3>;
    lightDir2: ValueRef<THREE.Vector3>;
    starColor2: ValueRef<THREE.Vector3>;
    ringShadowParams: ValueRef<THREE.Vector4>;
    ringAxis: ValueRef<THREE.Vector3>;
    starColor: ValueRef<THREE.Color>;
    colonyIntensity: ValueRef<number>;
    cityColor: ValueRef<THREE.Color>;
    bumpScale: ValueRef<number>;
    time: ValueRef<number>;
    cloudDriftY: ValueRef<number>;
    cloudShadowEnabled: ValueRef<number>;
  };
  applyAtlasLayers: (
    layers: readonly [number, number, number, number, number, number],
    params: PlanetParams,
    palette: PlanetVisualPalette
  ) => void;
  applyCitySites: (
    sites: readonly CityPoint[],
    floatingMode?: number,
    popFactor?: number,
    mineDensity?: number,
    roads?: readonly RoadSegment[],
    interCityCount?: number,
    resolvedRadiusM?: number
  ) => void;
  dispose: () => void;
}

function makePropRef<T>(ud: Record<string, unknown>, key: string): ValueRef<T> {
  return {
    get value(): T { return ud[key] as T; },
    set value(v: T) { ud[key] = v; },
  };
}

const colorNodeCache = new WeakMap<THREE.DataArrayTexture, Node<'vec4'>>();
const albedoColorNodeCache = new WeakMap<
  THREE.DataArrayTexture,
  WeakMap<THREE.Texture, Node<'vec4'>>
>();

function getSharedAtlasColorNode(
  atlasTexture: THREE.DataArrayTexture,
  customAlbedoTexture?: THREE.Texture | null
): Node<'vec4'> {
  if (customAlbedoTexture) {
    let perAtlas = albedoColorNodeCache.get(atlasTexture);
    if (perAtlas?.has(customAlbedoTexture)) return perAtlas.get(customAlbedoTexture)!;
    if (!perAtlas) {
      perAtlas = new WeakMap();
      albedoColorNodeCache.set(atlasTexture, perAtlas);
    }
    const albedoNode = buildAtlasColorNode(atlasTexture, customAlbedoTexture);
    perAtlas.set(customAlbedoTexture, albedoNode);
    return albedoNode;
  }
  const cached = colorNodeCache.get(atlasTexture);
  if (cached) return cached;
  const node = buildAtlasColorNode(atlasTexture, null);
  colorNodeCache.set(atlasTexture, node);
  return node;
}

function buildAtlasColorNode(
  atlasTexture: THREE.DataArrayTexture,
  customAlbedoTexture: THREE.Texture | null
): Node<'vec4'> {
  const node = Fn(() => {
    const uLayers0 = matRef('userData.layers0', 'vec4');
    const uLayers1 = matRef('userData.layers1', 'vec4');
    const uDisplayLayer = matRef('userData.displayLayer', 'uint');
    const uCloudCoverage = matRef('userData.cloudCoverage', 'float');
    const uOverlayFlags = matRef('userData.overlayFlags', 'uint');
    const uHasAtlas = matRef('userData.hasAtlas', 'float');
    const uOpacity = matRef('userData.opacity', 'float');
    const uSimplified = matRef('userData.simplified', 'float');
    const uLightDir = matRef('userData.lightDir', 'vec3');
    const uLightDir2 = matRef('userData.lightDir2', 'vec3');
    const uStarColor2 = matRef('userData.starColor2', 'vec3');
    const uRingShadowParams = matRef('userData.ringShadowParams', 'vec4');
    const uRingAxis = matRef('userData.ringAxis', 'vec3');
    const uStarColor = matRef('userData.starColor', 'color');
    const uBaseColor = matRef('userData.baseColor', 'color');
    const uOceanDeep = matRef('userData.oceanDeep', 'color');
    const uOceanShallow = matRef('userData.oceanShallow', 'color');
    const uLandLow = matRef('userData.landLow', 'color');
    const uLandHigh = matRef('userData.landHigh', 'color');
    const uFlora = matRef('userData.flora', 'color');
    const uIce = matRef('userData.ice', 'color');
    const uCloud = matRef('userData.cloud', 'color');
    const uAtmo = matRef('userData.atmo', 'color');
    const uAtmoOpacity = matRef('userData.atmoOpacity', 'float');
    const uSeaLevel = matRef('userData.seaLevel', 'float');
    const uFreezingK = matRef('userData.freezingK', 'float');
    const uHasBiosphere = matRef('userData.hasBiosphere', 'float');
    const uHasLiquid = matRef('userData.hasLiquid', 'float');
    const uIsMolten = matRef('userData.isMolten', 'float');
    const uIsNoSurface = matRef('userData.isNoSurface', 'float');
    const uColonyIntensity = matRef('userData.colonyIntensity', 'float');
    const uCityColor = matRef('userData.cityColor', 'color');
    const uCityCount = matRef('userData.cityCount', 'uint');
    const uCityOffset = matRef('userData.cityOffset', 'uint');
    const uRoadPoolOffset = matRef('userData.roadPoolOffset', 'uint');
    const uCityFloatingMode = matRef('userData.cityFloatingMode', 'float');
    const uPlanetSeedF = matRef('userData.planetSeedF', 'float');
    const uPopFactor = matRef('userData.popFactor', 'float');
    const uMineDensity = matRef('userData.mineDensity', 'float');
    const uBumpScale = matRef('userData.bumpScale', 'float');
    const uIsWorldLight = matRef('userData.isWorldLight', 'float');
    const uSurfaceCloudMix = matRef('userData.surfaceCloudMix', 'float');
    const uTime = matRef('userData.time', 'float');
    const uCloudDriftY = matRef('userData.cloudDriftY', 'float');
    const uCloudBandFactor = matRef('userData.cloudBandFactor', 'float');
    const uCloudShadowEnabled = matRef('userData.cloudShadowEnabled', 'float');
    const uCloudIsLocked = matRef('userData.cloudIsLocked', 'float');

    // Select cube-sphere atlas layer (0..5)
    const faceId = attribute('aFace', 'float');
    const layerF = uLayers0.x.toVar();
    layerF.assign(mix(layerF, uLayers0.y, step(0.5, faceId)));
    layerF.assign(mix(layerF, uLayers0.z, step(1.5, faceId)));
    layerF.assign(mix(layerF, uLayers0.w, step(2.5, faceId)));
    layerF.assign(mix(layerF, uLayers1.x, step(3.5, faceId)));
    layerF.assign(mix(layerF, uLayers1.y, step(4.5, faceId)));
    const layerIdx = int(layerF.add(0.5));

    // Gutter-safe atlas sampling (uniform top-level for Tint)
    const baseUv = uv();
    const atlasUV = baseUv.mul(TILE_INTERIOR_SIZE).add(1.0).div(TILE_ALLOC_SIZE);
    const raw = texture(atlasTexture, atlasUV).depth(layerIdx).toVar();
    const tStep = float(1.0 / TILE_ALLOC_SIZE);
    const resScale = TILE_INTERIOR_SIZE / 128.0;
    const hL = texture(atlasTexture, atlasUV.add(vec2(tStep.negate(), 0.0))).depth(layerIdx).r.toVar();
    const hR = texture(atlasTexture, atlasUV.add(vec2(tStep, 0.0))).depth(layerIdx).r.toVar();
    const hD = texture(atlasTexture, atlasUV.add(vec2(0.0, tStep.negate()))).depth(layerIdx).r.toVar();
    const hU = texture(atlasTexture, atlasUV.add(vec2(0.0, tStep))).depth(layerIdx).r.toVar();
    const dUvX = dFdx(atlasUV);
    const dUvY = dFdy(atlasUV);
    const dHdu = hR.sub(hL).mul(TILE_ALLOC_SIZE * 0.5);
    const dHdv = hU.sub(hD).mul(TILE_ALLOC_SIZE * 0.5);
    const dHx = dHdu.mul(dUvX.x).add(dHdv.mul(dUvX.y));
    const dHy = dHdu.mul(dUvY.x).add(dHdv.mul(dUvY.y));
    const p = normalize(positionLocal).toVar();
    const dPx = dFdx(p);
    const dPy = dFdy(p);

    const geomN = normalize(normalView).toVar();
    const N = geomN.toVar();
    const V = normalize(positionViewDirection).toVar();
    const L = normalize(cameraViewMatrix.mul(vec4(uLightDir, 0.0)).xyz).toVar();
    If(uIsWorldLight.greaterThan(0.5), () => {
      L.assign(normalize(cameraViewMatrix.mul(vec4(normalize(uLightDir.sub(positionWorld)), 0.0)).xyz));
    });

    const outRgb = vec3(uBaseColor).toVar();
    const geomNdl = dot(geomN, L).toVar();
    const ndl = max(float(0.0), geomNdl).toVar();
    const starTint = mix(vec3(1.0), vec3(uStarColor), 0.32).toVar();
    const dispF = float(uDisplayLayer).toVar();

    If(uHasAtlas.greaterThan(0.5).and(uSimplified.lessThanEqual(0.5)), () => {
      const elev = clamp(raw.r, 0.0, 1.0);
      const valleyCurv = max(float(0.0), hL.add(hR).add(hD).add(hU).mul(0.25).sub(elev)).mul(resScale * 1.45);
      const physA = vec4(uSeaLevel, uFreezingK, uHasBiosphere, uHasLiquid).toVar();
      const physB = vec4(uIsMolten, uIsNoSurface, valleyCurv, 0.0).toVar();
      const masks = wgslEvalSurfaceMasks({ raw, physA, physB }).toVar();
      const oceanMask = masks.x;
      const seaIceMask = masks.y;
      const landSnowMask = masks.z;
      const altNorm = masks.w;
      const hasOceanNow = uHasLiquid.mul(step(0.001, uSeaLevel));
      const hasFreeze = step(1.0, uFreezingK).mul(float(1.0).sub(uIsMolten));
      const dT = mix(raw.g.sub(273.15), raw.g.sub(uFreezingK), step(0.5, hasFreeze)).toVar();
      const depthNorm = clamp(uSeaLevel.sub(elev).div(max(float(0.01), uSeaLevel)), 0.0, 1.0);
      const atlasSlope = length(vec2(hR.sub(hL), hU.sub(hD))).mul(resScale).toVar();
      const pxFoot = max(length(dPx), length(dPy)).toVar();
      const isSat = uDisplayLayer.equal(uint(0));
      const isSatOrBiome = isSat.or(uDisplayLayer.equal(uint(1)));

      const biomeCol = vec3(0.0).toVar();
      const bestCore = float(0.0).toVar();
      const bestSuburb = float(0.0).toVar();
      const bestSp = float(0.0).toVar();
      const bestSpClear = float(0.0).toVar();
      const bestSpRing = float(0.0).toVar();
      const bestOp = float(0.0).toVar();
      const bestFloat = float(0.0).toVar();
      const bestDome = float(0.0).toVar();
      const bestDomeRing = float(0.0).toVar();
      const ruralEnc = float(0.0).toVar();
      const roadMask = float(0.0).toVar();
      const roadTypeF = float(0.0).toVar();

      If(isSatOrBiome, () => {
        biomeCol.assign(
          wgslEvalNaturalBiome({
            p, raw, masks, physA, physB,
            oceanDeep: vec3(uOceanDeep),
            oceanShallow: vec3(uOceanShallow),
            landLow: vec3(uLandLow),
            landHigh: vec3(uLandHigh),
            flora: vec3(uFlora),
            iceCol: vec3(uIce),
            cloudCol: vec3(uCloud),
          })
        );
        if (customAlbedoTexture) {
          const eqLon = atan(p.x, p.z);
          const eqLat = asin(clamp(p.y, -1.0, 1.0));
          const eqU = eqLon.div(6.283185307).add(0.5);
          const eqV = clamp(eqLat.div(3.141592653).add(0.5), 0.001, 0.999);
          const albSample = texture(customAlbedoTexture, vec2(eqU, eqV)).rgb;
          If(isSat, () => {
            biomeCol.assign(albSample);
          });
        }

        const isIce = landSnowMask.greaterThanEqual(0.08).or(seaIceMask.greaterThanEqual(0.08));
        const isFlatLand = uIsNoSurface.lessThan(0.5)
          .and(uIsMolten.lessThan(0.5))
          .and(oceanMask.lessThan(0.04))
          .and(altNorm.lessThanEqual(0.48))
          .and(atlasSlope.lessThan(0.075));
        const isFlatF = float(0.0).toVar();
        const isIceF = float(0.0).toVar();
        const isOceanF = float(0.0).toVar();
        const isLandCityOkF = float(0.0).toVar();
        If(isFlatLand, () => { isFlatF.assign(1.0); });
        If(isIce, () => { isIceF.assign(1.0); });
        If(oceanMask.greaterThanEqual(0.04), () => { isOceanF.assign(1.0); });
        If(uCityFloatingMode.lessThan(0.5).and(isFlatLand).and(isIce.not()), () => { isLandCityOkF.assign(1.0); });

        If(
          uCityCount.greaterThan(uint(0))
            .and(uColonyIntensity.greaterThan(0.01))
            .and(uIsMolten.lessThan(0.5)),
          () => {
            const roadHdr = roadPoolStorageNode.element(uRoadPoolOffset);
            const interCnt = uint(min(max(float(0.0), roadHdr.x).add(0.5), float(MAX_INTER_CITY_ROADS)));
            const totalCnt = uint(min(max(float(0.0), roadHdr.y).add(0.5), float(MAX_ROAD_SEGMENTS - 1)));
            const hwMinW = clamp(pxFoot.mul(1.15), 0.00025, 0.0055).toVar();
            const stMinW = clamp(pxFoot.mul(0.72), 0.00016, 0.0032).toVar();
            const hwSurf = vec4(isFlatF, isIceF, isOceanF, 0.0).toVar();
            const stSurf = vec4(isFlatF, isIceF, isOceanF, 1.0).toVar();

            If(uRoadPoolOffset.greaterThan(uint(0)).and(interCnt.greaterThan(uint(0))), () => {
              Loop({ start: uint(1), end: uint(MAX_INTER_CITY_ROADS + 1), type: 'uint', condition: '<' }, ({ i }) => {
                If(uint(i).greaterThan(interCnt), () => { Break(); });
                const segIdx = uRoadPoolOffset.add(uint(i).mul(uint(2)));
                const res = wgslEvalRoadSegment({
                  p,
                  aW: roadPoolStorageNode.element(segIdx),
                  bT: roadPoolStorageNode.element(segIdx.add(uint(1))),
                  minW: hwMinW,
                  surfBits: hwSurf,
                });
                If(res.x.greaterThan(roadMask), () => {
                  roadMask.assign(res.x);
                  roadTypeF.assign(res.y);
                });
              });
            });

            Loop({ start: uint(0), end: uint(MAX_COLONY_CITIES), type: 'uint', condition: '<' }, ({ i }) => {
              If(uint(i).greaterThanEqual(uCityCount), () => { Break(); });
              const baseIdx = uCityOffset.add(uint(i).mul(uint(4)));
              const dirAndCore = cityPoolStorageNode.element(baseIdx);
              const radiiAndMeta = cityPoolStorageNode.element(baseIdx.add(uint(1)));
              const spaceportVec = cityPoolStorageNode.element(baseIdx.add(uint(2)));
              const oceanPortVec = cityPoolStorageNode.element(baseIdx.add(uint(3)));
              const flagsF = floor(max(float(0.0), radiiAndMeta.z).add(0.5));
              const cFloat = mod(flagsF, float(2.0)).greaterThan(0.5);
              const cDomed = mod(floor(flagsF.mul(0.5)), float(2.0)).greaterThan(0.5);
              const isCloudOk = uCityFloatingMode.greaterThanEqual(1.5).and(uIsNoSurface.greaterThan(0.5));
              const isFloatOcean = uIsNoSurface.lessThan(0.5).and(isIce.not());
              const cityOk = isFlatLand.and(isIce.not().or(cDomed)).and(cFloat.not())
                .or(cFloat.and(isCloudOk.or(uCityFloatingMode.lessThan(1.5).and(isFloatOcean))));
              const opOk = uIsNoSurface.lessThan(0.5).and(isIce.not()).and(cFloat.or(depthNorm.lessThan(0.24)));
              const cOkF = float(0.0).toVar();
              const opOkF = float(0.0).toVar();
              const cDomedF = float(0.0).toVar();
              If(cityOk, () => { cOkF.assign(1.0); });
              If(opOk, () => { opOkF.assign(1.0); });
              If(cDomed, () => { cDomedF.assign(1.0); });

              const dOut = wgslEvalCityDistricts({
                p, spaceportVec, oceanPortVec, flagsVec: vec4(cOkF, opOkF, 0.0, 0.0),
              });
              bestSp.assign(max(bestSp, dOut.x));
              bestSpClear.assign(max(bestSpClear, dOut.y));
              bestOp.assign(max(bestOp, dOut.z));
              bestSpRing.assign(max(bestSpRing, dOut.w));

              If(cityOk, () => {
                const cOut = wgslEvalCityCoreSuburb({
                  p, dirAndCore, cityMeta: vec4(radiiAndMeta.x, radiiAndMeta.y, uPlanetSeedF, cDomedF),
                });
                If(cOut.x.greaterThan(bestCore), () => {
                  bestCore.assign(cOut.x);
                  If(cFloat, () => { bestFloat.assign(1.0); });
                  bestDome.assign(max(bestDome, cOut.z));
                  bestDomeRing.assign(max(bestDomeRing, cOut.w));
                });
                If(cOut.y.greaterThan(bestSuburb), () => {
                  bestSuburb.assign(cOut.y);
                  If(cFloat.and(bestCore.lessThanEqual(0.35)), () => { bestFloat.assign(1.0); });
                  bestDome.assign(max(bestDome, cOut.z.mul(0.45)));
                });
              });

              const packedRoad = floor(max(float(0.0), radiiAndMeta.w).add(0.5));
              const rOffF = floor(packedRoad.div(256.0));
              const rCntF = mod(packedRoad, float(256.0));
              If(
                uRoadPoolOffset.greaterThan(uint(0))
                  .and(rCntF.greaterThan(0.5))
                  .and(pxFoot.lessThan(0.008))
                  .and(length(p.sub(dirAndCore.xyz)).lessThan(radiiAndMeta.x.mul(1.45))),
                () => {
                  const rOffU = uint(rOffF.add(0.5));
                  const rCntU = uint(min(rCntF.add(0.5), float(128)));
                  Loop({ start: uint(0), end: uint(128), type: 'uint', condition: '<' }, ({ i: li }) => {
                    const localIdx = uint(li);
                    const segRel = rOffU.add(localIdx);
                    If(localIdx.greaterThanEqual(rCntU).or(segRel.greaterThan(totalCnt)), () => { Break(); });
                    const segIdx = uRoadPoolOffset.add(segRel.mul(uint(2)));
                    const res = wgslEvalRoadSegment({
                      p,
                      aW: roadPoolStorageNode.element(segIdx),
                      bT: roadPoolStorageNode.element(segIdx.add(uint(1))),
                      minW: stMinW,
                      surfBits: stSurf,
                    });
                    If(res.x.greaterThan(roadMask), () => {
                      roadMask.assign(res.x);
                      roadTypeF.assign(res.y);
                    });
                  });
                }
              );
            });

            bestSuburb.assign(bestSuburb.mul(float(1.0).sub(bestSpClear.mul(0.92))));
            biomeCol.assign(
              wgslBlendCityBiome({
                biomeCol,
                cityColor: vec3(uCityColor),
                masks4: vec4(bestCore, bestSuburb, bestSp, bestOp),
                extra4: vec4(bestSpRing, bestFloat, bestDome, bestDomeRing),
                cfg: vec4(dispF, uCityFloatingMode, 0.0, 0.0),
              })
            );
          }
        );

        If(
          bestSp.lessThanEqual(0.35)
            .and(bestOp.lessThanEqual(0.35))
            .and(bestCore.lessThanEqual(0.35))
            .and(bestSuburb.lessThanEqual(0.14))
            .and(uIsNoSurface.lessThan(0.5))
            .and(uIsMolten.lessThan(0.5))
            .and(oceanMask.lessThan(0.04))
            .and(uCityFloatingMode.lessThan(0.5))
            .and(uColonyIntensity.greaterThan(0.01)),
          () => {
            const rOut = wgslEvalRuralOverlay({
              biomeCol,
              p,
              env4: vec4(dT, clamp(raw.b, 0.0, 1.0), altNorm, atlasSlope),
              cfg4: vec4(pxFoot, uPopFactor, uMineDensity, uPlanetSeedF),
              mode4: vec4(dispF, isLandCityOkF, 0.0, 0.0),
            });
            biomeCol.assign(rOut.xyz);
            ruralEnc.assign(rOut.w);
          }
        );

        biomeCol.assign(
          wgslBlendRoadColor({ biomeCol, roadMask, roadTypeF, displayLayerF: dispF })
        );
      });

      If(isSat, () => {
        If(uBumpScale.greaterThan(0.001).and(uIsNoSurface.lessThan(0.5)), () => {
          const r1 = cross(dPy, p);
          const r2 = cross(p, dPx);
          const det = dot(dPx, r1);
          const landW = float(1.0).sub(oceanMask);
          const gain = uBumpScale.mul(0.030).mul(landW.mul(landW));
          If(det.mul(det).greaterThan(1e-12), () => {
            const rawPert = r1.mul(dHx).add(r2.mul(dHy)).mul(gain.div(det));
            const pLen = length(rawPert);
            const bumpedLocal = normalize(p.sub(rawPert.mul(min(float(0.52), pLen).div(max(pLen, float(1e-5))))));
            N.assign(normalize(cameraViewMatrix.mul(vec4(modelNormalMatrix.mul(bumpedLocal), 0.0)).xyz));
          });
        });

        const rawCloud = clamp(raw.a, 0.0, 1.0);
        const shroudW = smoothstep(0.88, 0.96, uCloudCoverage);
        const cloudMaxAlpha = mix(float(0.94), float(0.99), shroudW);
        const cloudAlpha = clamp(rawCloud.mul(uCloudCoverage).mul(float(1.0).sub(uIsNoSurface)), 0.0, cloudMaxAlpha)
          .mul(uSurfaceCloudMix);
        // Suppress rocky bump relief under opaque Venusian / cyclone cloud tops when composited on surface.
        N.assign(normalize(mix(N, geomN, smoothstep(0.28, 0.78, cloudAlpha))));
        const shroudTone = mix(vec3(0.76, 0.68, 0.54), vec3(1.06), smoothstep(0.74, 0.98, rawCloud));
        const stormTopTone = vec3(mix(float(0.86), float(1.05), smoothstep(0.35, 0.92, rawCloud)));
        const cloudShadeCol = vec3(uCloud).mul(mix(stormTopTone, shroudTone, shroudW));
        const shadowedBiome = biomeCol.mul(float(1.0).sub(cloudAlpha.mul(float(1.0).sub(shroudW)).mul(0.18)));
        const surfCol = mix(shadowedBiome, cloudShadeCol, cloudAlpha);
        const worldP = normalize(modelNormalMatrix.mul(p));
        const worldL = normalize(mix(uLightDir, uLightDir.sub(positionWorld), uIsWorldLight));
        const localL = normalize(modelWorldMatrixInverse.mul(vec4(worldL, 0.0)).xyz);
        const ringTrans = evalOrbitalRingShadow(worldP, worldL, uRingAxis, uRingShadowParams);
        const cloudShad = evalOrbitalCastCloudShadow({
          atlasTexture, localDir: p, localL, rawNdl: geomNdl, uLayers0, uLayers1, hasAtlas: uHasAtlas,
          cloudCoverage: uCloudCoverage, bandFactor: uCloudBandFactor, seedShift: uPlanetSeedF.mul(0.013),
          timeSec: uTime, cloudDriftY: uCloudDriftY, isLocked: uCloudIsLocked, isNoSurface: uIsNoSurface,
          shadowEnabled: uCloudShadowEnabled, seaLevel: uSeaLevel, hasLiquid: uHasLiquid,
        });
        const effTrans = ringTrans.mul(cloudShad);
        ndl.assign(max(float(0.0), dot(N, L)));
        const dayGate = smoothstep(-0.04, 0.14, geomNdl);
        const H = normalize(L.add(V));
        const solarMask = max(float(0.0), ruralEnc.sub(4.0)).mul(step(4.05, ruralEnc));
        const spec = oceanMask.mul(float(1.0).sub(cloudAlpha)).mul(float(1.0).sub(seaIceMask))
          .mul(float(1.0).sub(uIsMolten)).mul(pow(max(float(0.0), dot(N, H)), 36.0)).mul(0.65).mul(ndl).mul(dayGate).mul(effTrans)
          .add(solarMask.mul(float(1.0).sub(cloudAlpha)).mul(pow(max(float(0.0), dot(N, H)), 56.0)).mul(0.85).mul(ndl).mul(dayGate).mul(effTrans));

        const em = vec3(0.0).toVar();
        If(uIsMolten.greaterThan(0.5), () => {
          em.addAssign(mix(vec3(uOceanShallow), vec3(uOceanDeep), clamp(uSeaLevel.sub(elev).div(max(float(0.01), uSeaLevel)), 0.0, 1.0)).mul(oceanMask).mul(0.95));
        });
        If(uAtmoOpacity.greaterThan(0.01), () => {
          const rim = pow(float(1.0).sub(max(float(0.0), dot(geomN, V))), 3.4);
          em.addAssign(vec3(uAtmo).mul(rim).mul(uAtmoOpacity).mul(0.62).mul(smoothstep(-0.22, 0.45, geomNdl)));
        });
        em.addAssign(
          wgslEvalNightLights({
            p,
            cityColor: vec3(uCityColor),
            masks4: vec4(bestCore, bestSuburb, bestSp, bestOp),
            extra4: vec4(bestSpRing, bestDomeRing, roadMask, roadTypeF),
            cfg4: vec4(uColonyIntensity, smoothstep(0.12, -0.22, geomNdl), uPlanetSeedF, ruralEnc),
          })
        );
        const geomNdl2 = dot(geomN, normalize(cameraViewMatrix.mul(vec4(uLightDir2, 0.0)).xyz));
        const L2 = normalize(cameraViewMatrix.mul(vec4(uLightDir2, 0.0)).xyz);
        const ndl2 = max(float(0.0), dot(N, L2));
        const H2 = normalize(L2.add(V));
        const spec2 = oceanMask.mul(float(1.0).sub(cloudAlpha)).mul(float(1.0).sub(seaIceMask))
          .mul(float(1.0).sub(uIsMolten)).mul(pow(max(float(0.0), dot(N, H2)), 36.0)).mul(0.55).mul(ndl2);
        const rim2 = pow(float(1.0).sub(max(float(0.0), dot(geomN, V))), 3.4)
          .mul(uAtmoOpacity).mul(0.42).mul(smoothstep(-0.22, 0.45, geomNdl2));
        const compLit = surfCol.mul(ndl2.mul(1.12)).mul(uStarColor2)
          .add(uStarColor2.mul(spec2)).add(vec3(uAtmo).mul(uStarColor2).mul(rim2));
        outRgb.assign(surfCol.mul(float(0.03).add(ndl.mul(1.26).mul(effTrans))).mul(starTint).add(vec3(spec)).add(em).add(compLit));
      }).ElseIf(uDisplayLayer.equal(uint(1)), () => {
        outRgb.assign(biomeCol.mul(float(0.62).add(max(float(0.0), geomNdl).mul(0.42))));
      }).Else(() => {
        const diagCol = wgslEvalDiagLayer({ raw, seaLevel: uSeaLevel, hasOceanNow, displayLayerF: dispF });
        outRgb.assign(diagCol.mul(float(0.62).add(max(float(0.0), geomNdl).mul(0.42))));
      });
    }).Else(() => {
      const L2s = normalize(cameraViewMatrix.mul(vec4(uLightDir2, 0.0)).xyz);
      const ndl2s = max(float(0.0), dot(geomN, L2s));
      outRgb.assign(vec3(uBaseColor).mul(float(0.03).add(ndl.mul(1.26))).mul(starTint)
        .add(vec3(uBaseColor).mul(ndl2s.mul(1.12)).mul(uStarColor2)));
    });

    const finalRgb = wgslApplyOverlays({ rgb: outRgb, baseUv, p, flagsF: float(uOverlayFlags) });
    return vec4(finalRgb, clamp(uOpacity, 0.0, 1.0));
  })();

  return node;
}

export function createTSLAtlasPlanetMaterial(
  options: TSLAtlasPlanetOptions
): TSLAtlasPlanetHandle {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: true,
  });
  const ud = material.userData;
  const layers = options.faceLayers ?? [0, 1, 2, 3, 4, 5];
  const params = options.params;
  const pal = options.palette;

  ud.layers0 = new THREE.Vector4(layers[0], layers[1], layers[2], layers[3]);
  ud.layers1 = new THREE.Vector4(layers[4], layers[5], 0, 0);
  ud.displayLayer = (options.displayLayer ?? 0) >>> 0;
  ud.cloudCoverage = clampNum(options.cloudCoverage ?? pal?.defaultCloudCoverage ?? 0, 0, 1);
  ud.overlayFlags = (options.overlayFlags ?? 0) >>> 0;
  ud.hasAtlas = options.hasAtlas ? 1.0 : 0.0;
  ud.opacity = options.opacity ?? 1.0;
  ud.simplified =
    typeof options.simplified === 'boolean' ? (options.simplified ? 1.0 : 0.0) : (options.simplified ?? 0.0);
  ud.lightDir = options.lightDir?.clone() ?? new THREE.Vector3(1, 0.2, 0).normalize();
  ud.lightDir2 = new THREE.Vector3(0, 1, 0);
  ud.starColor2 = new THREE.Vector3(0, 0, 0);
  ud.ringShadowParams = new THREE.Vector4(0, 0, 0, 0);
  ud.ringAxis = new THREE.Vector3(0, 1, 0);
  ud.starColor = new THREE.Color(options.starColorHex || pal?.starColorHex || '#fff4e6');
  ud.baseColor = new THREE.Color(options.baseColorHex || pal?.landLowHex || '#64748b');
  ud.oceanDeep = new THREE.Color(pal?.oceanDeepHex || '#072452');
  ud.oceanShallow = new THREE.Color(pal?.oceanShallowHex || '#1d7db8');
  ud.landLow = new THREE.Color(pal?.landLowHex || '#8a7154');
  ud.landHigh = new THREE.Color(pal?.landHighHex || '#5a504d');
  ud.flora = new THREE.Color(pal?.floraHex || '#2f6e3c');
  ud.ice = new THREE.Color(pal?.iceHex || '#dce9f7');
  ud.cloud = new THREE.Color(pal?.cloudHex || '#f1f5f9');
  ud.atmo = new THREE.Color(pal?.atmoHex || '#60a5fa');
  ud.atmoOpacity = pal?.atmosphereOpacity ?? 0.3;
  ud.seaLevel = params?.seaLevel ?? 0.48;
  ud.freezingK = pal?.freezingPointK ?? 273.15;
  ud.hasBiosphere = pal?.hasTerrestrialFlora ? 1.0 : 0.0;
  ud.hasLiquid = pal?.hasLiquid ? 1.0 : 0.0;
  ud.isMolten = pal?.isMolten ? 1.0 : 0.0;
  ud.isNoSurface = pal?.isNoSurface ? 1.0 : 0.0;
  const cityPoolSlot = allocateCityPoolSlot();
  let roadPoolSlot = 0;
  ud.colonyIntensity = options.colonyIntensity ?? 0.0;
  ud.cityColor = new THREE.Color(options.cityColorHex || '#ffbe5c');
  ud.cityCount = 0;
  ud.cityOffset = cityPoolSlot * CITY_VEC4S_PER_SLOT;
  ud.roadPoolOffset = 0;
  ud.cityFloatingMode = 0.0;
  ud.popFactor = 0.0;
  ud.mineDensity = 0.0;
  ud.planetSeedF = ((params?.planetSeed ?? 0) & 0xfff) * 1.0;
  ud.bumpScale = options.bumpScale ?? 2.2;
  ud.isWorldLight = options.isWorldLight ? 1.0 : 0.0;
  ud.surfaceCloudMix = options.renderSurfaceClouds ? 1.0 : 0.0;
  ud.time = 0.0;
  ud.cloudDriftY = 0.0;
  ud.cloudBandFactor = clampNum(((params?.rotationBands ?? 3.0) - 1) / 8, 0, 1);
  ud.cloudShadowEnabled = 0.0;
  ud.cloudIsLocked = (params?.rotationBands ?? 3.0) <= 0.25 ? 1.0 : 0.0;

  material.colorNode = getSharedAtlasColorNode(options.atlasTexture, options.customAlbedoTexture);

  const applyAtlasLayers: TSLAtlasPlanetHandle['applyAtlasLayers'] = (nextLayers, nextParams, nextPal) => {
    (ud.layers0 as THREE.Vector4).set(nextLayers[0], nextLayers[1], nextLayers[2], nextLayers[3]);
    (ud.layers1 as THREE.Vector4).set(nextLayers[4], nextLayers[5], 0, 0);
    (ud.oceanDeep as THREE.Color).set(nextPal.oceanDeepHex);
    (ud.oceanShallow as THREE.Color).set(nextPal.oceanShallowHex);
    (ud.landLow as THREE.Color).set(nextPal.landLowHex);
    (ud.landHigh as THREE.Color).set(nextPal.landHighHex);
    (ud.flora as THREE.Color).set(nextPal.floraHex);
    (ud.ice as THREE.Color).set(nextPal.iceHex);
    (ud.cloud as THREE.Color).set(nextPal.cloudHex);
    (ud.atmo as THREE.Color).set(nextPal.atmoHex);
    (ud.starColor as THREE.Color).set(nextPal.starColorHex);
    ud.atmoOpacity = nextPal.atmosphereOpacity;
    ud.seaLevel = nextParams.seaLevel;
    ud.freezingK = nextPal.freezingPointK;
    ud.hasBiosphere = nextPal.hasTerrestrialFlora ? 1.0 : 0.0;
    ud.hasLiquid = nextPal.hasLiquid ? 1.0 : 0.0;
    ud.isMolten = nextPal.isMolten ? 1.0 : 0.0;
    ud.isNoSurface = nextPal.isNoSurface ? 1.0 : 0.0;
    ud.planetSeedF = (nextParams.planetSeed & 0xfff) * 1.0;
    ud.cloudBandFactor = clampNum((nextParams.rotationBands - 1) / 8, 0, 1);
    ud.cloudIsLocked = nextParams.rotationBands <= 0.25 ? 1.0 : 0.0;
    ud.hasAtlas = 1.0;
  };

  const applyCitySites: TSLAtlasPlanetHandle['applyCitySites'] = (
    sites,
    floatingMode = 0,
    popFactor = 0,
    mineDensity = 0,
    roads,
    interCityCount = 0,
    resolvedRadiusM = 637_100
  ) => {
    const floatOff = cityPoolSlot * MAX_COLONY_CITIES * CITY_POINT_FLOATS;
    ud.cityCount = packCityPointsStorage(sites, cityPoolData, floatOff);
    ud.cityFloatingMode = floatingMode;
    ud.popFactor = popFactor;
    ud.mineDensity = mineDensity;
    queueBufferRange(cityPoolAttr, floatOff, MAX_COLONY_CITIES * CITY_POINT_FLOATS);

    if (roads && roads.length > 0) {
      if (roadPoolSlot === 0) roadPoolSlot = allocateRoadPoolSlot();
      if (roadPoolSlot > 0) {
        const roadFloatOff = roadPoolSlot * MAX_ROAD_SEGMENTS * ROAD_SEGMENT_FLOATS;
        const packedCount = packRoadSegmentsStorage(roads, interCityCount, resolvedRadiusM, roadPoolData, roadFloatOff);
        queueBufferRange(roadPoolAttr, roadFloatOff, (1 + packedCount) * ROAD_SEGMENT_FLOATS);
      }
      ud.roadPoolOffset = roadPoolSlot * ROAD_VEC4S_PER_SLOT;
    } else if (roadPoolSlot > 0) {
      releaseRoadPoolSlot(roadPoolSlot);
      roadPoolSlot = 0;
      ud.roadPoolOffset = 0;
    }
  };

  return {
    material,
    uniforms: {
      displayLayer: makePropRef<number>(ud, 'displayLayer'),
      cloudCoverage: makePropRef<number>(ud, 'cloudCoverage'),
      overlayFlags: makePropRef<number>(ud, 'overlayFlags'),
      hasAtlas: makePropRef<number>(ud, 'hasAtlas'),
      opacity: makePropRef<number>(ud, 'opacity'),
      simplified: makePropRef<number>(ud, 'simplified'),
      lightDir: makePropRef<THREE.Vector3>(ud, 'lightDir'),
      lightDir2: makePropRef<THREE.Vector3>(ud, 'lightDir2'),
      starColor2: makePropRef<THREE.Vector3>(ud, 'starColor2'),
      ringShadowParams: makePropRef<THREE.Vector4>(ud, 'ringShadowParams'),
      ringAxis: makePropRef<THREE.Vector3>(ud, 'ringAxis'),
      starColor: makePropRef<THREE.Color>(ud, 'starColor'),
      colonyIntensity: makePropRef<number>(ud, 'colonyIntensity'),
      cityColor: makePropRef<THREE.Color>(ud, 'cityColor'),
      bumpScale: makePropRef<number>(ud, 'bumpScale'),
      time: makePropRef<number>(ud, 'time'),
      cloudDriftY: makePropRef<number>(ud, 'cloudDriftY'),
      cloudShadowEnabled: makePropRef<number>(ud, 'cloudShadowEnabled'),
    },
    applyAtlasLayers,
    applyCitySites,
    dispose: () => {
      releaseCityPoolSlot(cityPoolSlot);
      if (roadPoolSlot > 0) releaseRoadPoolSlot(roadPoolSlot);
      material.dispose();
    },
  };
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
