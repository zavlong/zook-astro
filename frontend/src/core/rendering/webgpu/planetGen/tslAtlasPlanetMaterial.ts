/**
 * Zook Astro — Stage 3 Unified TSL `RGBA16F` Tile-Atlas Planet Material
 *
 * Single cached `colorNode` per `THREE.DataArrayTexture` shared across Orrery 3D
 * planets, moons, and `SurfaceGlobe3D` — zero shader recompilation on layer, cloud,
 * overlay, or world switches.
 *
 * Branches in-fragment on `displayLayer: u32`:
 *   0 = Satellite (smoothstep biomes + relief + cloudCoverage * .w + specular + rim + city lights)
 *   1 = Biomes    (clean smoothstep biomes, cloud-free)
 *   2 = Topography (hypsometric bathymetry / elevation ramp)
 *   3 = Temperature (Kelvin thermal ramp)
 *   4 = Moisture   (hydrologic ramp)
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial, StorageBufferAttribute } from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  Break,
  attribute,
  materialReference,
  storage,
  texture,
  uv,
  int,
  uint,
  float,
  vec2,
  vec3,
  vec4,
  mix,
  clamp,
  smoothstep,
  step,
  abs,
  mod,
  pow,
  sin,
  dot,
  cross,
  floor,
  min,
  max,
  length,
  fract,
  normalize,
  dFdx,
  dFdy,
  positionLocal,
  positionWorld,
  normalView,
  positionViewDirection,
  cameraViewMatrix,
  modelNormalMatrix,
} from 'three/tsl';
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

const CITY_POOL_SLOTS = 64;
const CITY_VEC4S_PER_SLOT = MAX_COLONY_CITIES * 4; // 256 vec4s = 4096 B per planet
const CITY_POOL_TOTAL_VEC4S = CITY_POOL_SLOTS * CITY_VEC4S_PER_SLOT;
const cityPoolData = new Float32Array(CITY_POOL_SLOTS * MAX_COLONY_CITIES * CITY_POINT_FLOATS);
const cityPoolAttr = new StorageBufferAttribute(cityPoolData, 4);
const cityPoolFreeSlots: number[] = Array.from({ length: CITY_POOL_SLOTS }, (_, i) => CITY_POOL_SLOTS - 1 - i);
const cityPoolStorageNode = storage(cityPoolAttr, 'vec4', CITY_POOL_TOTAL_VEC4S).toReadOnly();

// Lazy-allocated road segment pool: slot 0 is permanently zeroed, slots 1..16 allocated on demand.
const ROAD_POOL_SLOTS = 17;
const ROAD_VEC4S_PER_SLOT = MAX_ROAD_SEGMENTS * 2; // 8192 vec4s = 131072 B per colony
const ROAD_POOL_TOTAL_VEC4S = ROAD_POOL_SLOTS * ROAD_VEC4S_PER_SLOT;
const roadPoolData = new Float32Array(ROAD_POOL_SLOTS * MAX_ROAD_SEGMENTS * ROAD_SEGMENT_FLOATS);
const roadPoolAttr = new StorageBufferAttribute(roadPoolData, 4);
const roadPoolFreeSlots: number[] = Array.from({ length: ROAD_POOL_SLOTS - 1 }, (_, i) => ROAD_POOL_SLOTS - 1 - i);
const roadPoolStorageNode = storage(roadPoolAttr, 'vec4', ROAD_POOL_TOTAL_VEC4S).toReadOnly();

function allocateRoadPoolSlot(): number {
  return roadPoolFreeSlots.length > 0 ? roadPoolFreeSlots.pop()! : 0;
}

function releaseRoadPoolSlot(slot: number): void {
  if (slot > 0 && slot < ROAD_POOL_SLOTS && !roadPoolFreeSlots.includes(slot)) {
    const floatOff = slot * MAX_ROAD_SEGMENTS * ROAD_SEGMENT_FLOATS;
    roadPoolData.fill(0, floatOff, floatOff + MAX_ROAD_SEGMENTS * ROAD_SEGMENT_FLOATS);
    roadPoolAttr.needsUpdate = true;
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

// Smooth 3D value noise for organic TSL Suburbs tendrils & speckled night-lights
function tslHash31(p: ReturnType<typeof vec3>) {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453123));
}

function tslNoise3D(p: ReturnType<typeof vec3>) {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  const n000 = tslHash31(i);
  const n100 = tslHash31(i.add(vec3(1.0, 0.0, 0.0)));
  const n010 = tslHash31(i.add(vec3(0.0, 1.0, 0.0)));
  const n110 = tslHash31(i.add(vec3(1.0, 1.0, 0.0)));
  const n001 = tslHash31(i.add(vec3(0.0, 0.0, 1.0)));
  const n101 = tslHash31(i.add(vec3(1.0, 0.0, 1.0)));
  const n011 = tslHash31(i.add(vec3(0.0, 1.0, 1.0)));
  const n111 = tslHash31(i.add(vec3(1.0, 1.0, 1.0)));
  const nx00 = mix(n000, n100, u.x);
  const nx10 = mix(n010, n110, u.x);
  const nx01 = mix(n001, n101, u.x);
  const nx11 = mix(n011, n111, u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

function tslFbm3D(p: ReturnType<typeof vec3>) {
  const o0 = tslNoise3D(p).mul(0.5);
  const o1 = tslNoise3D(p.mul(2.03).add(vec3(5.3, 1.7, 9.2))).mul(0.25);
  const o2 = tslNoise3D(p.mul(4.12).add(vec3(11.1, 7.4, 3.8))).mul(0.125);
  return o0.add(o1).add(o2).div(0.875);
}

// Pure 3D Worley/Voronoi on unit sphere (27-neighbor constant-bound flat Loop, zero global grids)
function tslAgriVoronoi3D(p: ReturnType<typeof vec3>) {
  const ip = floor(p);
  const fp = fract(p);
  const d1 = float(1e9).toVar();
  const d2 = float(1e9).toVar();
  const id1 = float(0.0).toVar();
  const id2 = float(0.0).toVar();

  Loop({ start: uint(0), end: uint(27), type: 'uint', condition: '<' }, ({ i }) => {
    const fi = float(i);
    const dx = mod(fi, float(3.0)).sub(1.0);
    const dy = mod(floor(fi.div(3.0)), float(3.0)).sub(1.0);
    const dz = floor(fi.div(9.0)).sub(1.0);
    const off = vec3(dx, dy, dz);
    const cell = ip.add(off);
    const jx = float(0.12).add(tslHash31(cell.add(vec3(1.1, 2.3, 3.7))).mul(0.76));
    const jy = float(0.12).add(tslHash31(cell.add(vec3(5.9, 1.7, 4.3))).mul(0.76));
    const jz = float(0.12).add(tslHash31(cell.add(vec3(2.9, 7.1, 6.1))).mul(0.76));
    const diff = off.add(vec3(jx, jy, jz)).sub(fp);
    const dist = length(diff);
    const cid = tslHash31(cell.add(vec3(13.7, 9.2, 4.1)));
    If(dist.lessThan(d1), () => {
      d2.assign(d1);
      id2.assign(id1);
      d1.assign(dist);
      id1.assign(cid);
    }).ElseIf(dist.lessThan(d2), () => {
      d2.assign(dist);
      id2.assign(cid);
    });
  });
  return vec3(id1, clamp(d2.sub(d1), 0.0, 1.0), id2);
}

export interface ValueRef<T> {
  value: T;
}

// Pure algebraic C² quintic Hermite helper matching WGSL `smootherstep(lo, hi, x)`.
// Accepts either plain JS numbers or TSL float nodes without adding uniforms.
function smootherstep(lo: unknown, hi: unknown, x: unknown) {
  const loN = typeof lo === 'number' ? float(lo) : (lo as ReturnType<typeof float>);
  const hiN = typeof hi === 'number' ? float(hi) : (hi as ReturnType<typeof float>);
  const xN = typeof x === 'number' ? float(x) : (x as ReturnType<typeof float>);
  const t = clamp(xN.sub(loN).div(max(float(1e-5), hiN.sub(loN))), 0.0, 1.0);
  return t.mul(t).mul(t).mul(t.mul(t.mul(6.0).sub(15.0)).add(10.0));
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
    starColor: ValueRef<THREE.Color>;
    colonyIntensity: ValueRef<number>;
    cityColor: ValueRef<THREE.Color>;
    bumpScale: ValueRef<number>;
    time: ValueRef<number>;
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
    get value(): T {
      return ud[key] as T;
    },
    set value(v: T) {
      ud[key] = v;
    },
  };
}

const colorNodeCache = new WeakMap<THREE.DataArrayTexture, ReturnType<ReturnType<typeof Fn>>>();

function getSharedAtlasColorNode(atlasTexture: THREE.DataArrayTexture) {
  const cached = colorNodeCache.get(atlasTexture);
  if (cached) return cached;

  const node = Fn(() => {
    const uLayers0 = materialReference('userData.layers0', 'vec4');
    const uLayers1 = materialReference('userData.layers1', 'vec4');
    const uDisplayLayer = materialReference('userData.displayLayer', 'uint');
    const uCloudCoverage = materialReference('userData.cloudCoverage', 'float');
    const uOverlayFlags = materialReference('userData.overlayFlags', 'uint');
    const uHasAtlas = materialReference('userData.hasAtlas', 'float');
    const uOpacity = materialReference('userData.opacity', 'float');
    const uSimplified = materialReference('userData.simplified', 'float');
    const uLightDir = materialReference('userData.lightDir', 'vec3');
    const uStarColor = materialReference('userData.starColor', 'color');
    const uBaseColor = materialReference('userData.baseColor', 'color');
    const uOceanDeep = materialReference('userData.oceanDeep', 'color');
    const uOceanShallow = materialReference('userData.oceanShallow', 'color');
    const uLandLow = materialReference('userData.landLow', 'color');
    const uLandHigh = materialReference('userData.landHigh', 'color');
    const uFlora = materialReference('userData.flora', 'color');
    const uIce = materialReference('userData.ice', 'color');
    const uCloud = materialReference('userData.cloud', 'color');
    const uAtmo = materialReference('userData.atmo', 'color');
    const uAtmoOpacity = materialReference('userData.atmoOpacity', 'float');
    const uSeaLevel = materialReference('userData.seaLevel', 'float');
    const uFreezingK = materialReference('userData.freezingK', 'float');
    const uHasBiosphere = materialReference('userData.hasBiosphere', 'float');
    const uHasLiquid = materialReference('userData.hasLiquid', 'float');
    const uIsMolten = materialReference('userData.isMolten', 'float');
    const uIsNoSurface = materialReference('userData.isNoSurface', 'float');
    const uColonyIntensity = materialReference('userData.colonyIntensity', 'float');
    const uCityColor = materialReference('userData.cityColor', 'color');
    const uCityCount = materialReference('userData.cityCount', 'uint');
    const uCityOffset = materialReference('userData.cityOffset', 'uint');
    const uRoadPoolOffset = materialReference('userData.roadPoolOffset', 'uint');
    const uCityFloatingMode = materialReference('userData.cityFloatingMode', 'float');
    const uPlanetSeedF = materialReference('userData.planetSeedF', 'float');
    const uPopFactor = materialReference('userData.popFactor', 'float');
    const uMineDensity = materialReference('userData.mineDensity', 'float');
    const uBumpScale = materialReference('userData.bumpScale', 'float');
    const uIsWorldLight = materialReference('userData.isWorldLight', 'float');

    // Select atlas layer for this cube-sphere face (0..5)
    const faceId = attribute('aFace', 'float');
    const layerF = uLayers0.x.toVar();
    layerF.assign(mix(layerF, uLayers0.y, step(0.5, faceId)));
    layerF.assign(mix(layerF, uLayers0.z, step(1.5, faceId)));
    layerF.assign(mix(layerF, uLayers0.w, step(2.5, faceId)));
    layerF.assign(mix(layerF, uLayers1.x, step(3.5, faceId)));
    layerF.assign(mix(layerF, uLayers1.y, step(4.5, faceId)));
    const layerIdx = int(layerF.add(0.5));

    // Gutter-safe UV mapping: edge 0 -> 1/130, edge 1 -> 129/130
    const baseUv = uv();
    const atlasUV = baseUv.mul(128.0).add(1.0).div(130.0);

    // Uniform top-level texture samples + gutter-safe 4-tap UV gradient (WGSL Tint-safe)
    const raw = texture(atlasTexture, atlasUV).depth(layerIdx);
    const texelStep = float(1.0 / 130.0);
    const hL = texture(atlasTexture, atlasUV.add(vec2(texelStep.negate(), 0.0))).depth(layerIdx).r;
    const hR = texture(atlasTexture, atlasUV.add(vec2(texelStep, 0.0))).depth(layerIdx).r;
    const hD = texture(atlasTexture, atlasUV.add(vec2(0.0, texelStep.negate()))).depth(layerIdx).r;
    const hU = texture(atlasTexture, atlasUV.add(vec2(0.0, texelStep))).depth(layerIdx).r;
    const dHdu = hR.sub(hL).mul(65.0);
    const dHdv = hU.sub(hD).mul(65.0);
    const dUvX = dFdx(atlasUV);
    const dUvY = dFdy(atlasUV);
    const dHx = dHdu.mul(dUvX.x).add(dHdv.mul(dUvX.y));
    const dHy = dHdu.mul(dUvY.x).add(dHdv.mul(dUvY.y));
    const p = normalize(positionLocal);
    const dPx = dFdx(p);
    const dPy = dFdy(p);

    const geomN = normalize(normalView);
    const N = geomN.toVar();
    const V = normalize(positionViewDirection);
    const L = normalize(cameraViewMatrix.mul(vec4(uLightDir, 0.0)).xyz).toVar();
    If(uIsWorldLight.greaterThan(0.5), () => {
      const worldL = normalize(uLightDir.sub(positionWorld));
      L.assign(normalize(cameraViewMatrix.mul(vec4(worldL, 0.0)).xyz));
    });

    const outRgb = vec3(uBaseColor).toVar();
    const spec = float(0.0).toVar();
    const emissive = vec3(0.0, 0.0, 0.0).toVar();
    const geomNdl = dot(geomN, L);
    const ndl = max(float(0.0), geomNdl).toVar();
    const dayGate = smoothstep(-0.04, 0.14, geomNdl);
    const isSat = uDisplayLayer.equal(uint(0));
    const isDiag = uDisplayLayer.notEqual(uint(0));

    const starTint = mix(vec3(1.0, 1.0, 1.0), vec3(uStarColor), 0.32);

    If(uHasAtlas.greaterThan(0.5).and(uSimplified.lessThanEqual(0.5)), () => {
      const elev = clamp(raw.r, 0.0, 1.0);
      const tempK = raw.g;
      const moist = clamp(raw.b, 0.0, 1.0);
      const cloudD = clamp(raw.a, 0.0, 1.0);

      const hasOceanNow = uHasLiquid.mul(step(0.001, uSeaLevel));
      const hasFreeze = step(1.0, uFreezingK).mul(float(1.0).sub(uIsMolten));
      const oceanMask = float(1.0)
        .sub(smootherstep(uSeaLevel.sub(0.004), uSeaLevel.add(0.004), elev))
        .mul(hasOceanNow);
      const altNorm = clamp(
        elev.sub(uSeaLevel).div(max(float(0.01), float(1.0).sub(uSeaLevel))),
        0.0,
        1.0
      );
      const depthNorm = clamp(uSeaLevel.sub(elev).div(max(float(0.01), uSeaLevel)), 0.0, 1.0);

      // Two-stage bathymetry: luminous shallow coastal shelf -> mid-ocean -> oceanDeep
      const shallowShelf = float(1.0).sub(smootherstep(0.0, 0.24, depthNorm));
      const oceanCol = mix(uOceanShallow, uOceanDeep, smootherstep(0.02, 0.78, depthNorm));
      const oceanShelfCol = mix(oceanCol, uOceanShallow.mul(1.15), shallowShelf.mul(0.55));

      // Two-stage sea-ice transition (thin translucent pack ice -> thick bright pack ice)
      const seaIceMask = float(1.0)
        .sub(smootherstep(uFreezingK.sub(18.0), uFreezingK.add(4.0), tempK))
        .mul(hasFreeze);
      const thinIceCol = mix(uOceanShallow, uIce, 0.58);
      const seaIceCol = mix(thinIceCol, uIce, smootherstep(0.45, 1.0, seaIceMask));
      const waterCol = mix(oceanShelfCol, seaIceCol, smootherstep(0.0, 0.55, seaIceMask));
      const iceMask = seaIceMask;

      // Moisture- & altitude-coupled snowpack / glacier (no hard white walls)
      const snowBase = float(1.0)
        .sub(smootherstep(uFreezingK.sub(22.0), uFreezingK.add(6.0), tempK))
        .mul(hasFreeze);
      const alpineSnow = smootherstep(0.50, 0.90, altNorm)
        .mul(float(1.0).sub(smootherstep(uFreezingK.sub(6.0), uFreezingK.add(18.0), tempK)))
        .mul(hasFreeze);
      const landSnowMask = clamp(
        snowBase.mul(float(0.42).add(smootherstep(0.08, 0.55, moist).mul(0.68))).add(alpineSnow.mul(0.72)),
        0.0,
        1.0
      );

      // C² 5-biome vegetated shading: Shrubland, Grassland/Savanna, Subarctic Boreal, Temperate Broadleaf, Tropical Rainforest
      const dT = mix(tempK.sub(273.15), tempK.sub(uFreezingK), step(0.5, hasFreeze));
      const heatBioW = float(1.0).sub(smootherstep(52.0, 74.0, dT));
      const scorchedMask = smootherstep(58.0, 88.0, dT)
        .mul(float(1.0).sub(landSnowMask))
        .mul(float(1.0).sub(uIsMolten));
      const aridMask = max(
        float(1.0).sub(smootherstep(0.10, 0.28, moist)).mul(smootherstep(-4.0, 22.0, dT)),
        scorchedMask.mul(0.65)
      );
      const shrubMask = smootherstep(0.14, 0.24, moist)
        .mul(float(1.0).sub(smootherstep(0.28, 0.38, moist)))
        .mul(float(1.0).sub(smootherstep(0.32, 0.64, altNorm)))
        .mul(uHasBiosphere)
        .mul(heatBioW);
      const grassMask = smootherstep(0.26, 0.36, moist)
        .mul(float(1.0).sub(smootherstep(0.46, 0.56, moist)))
        .mul(smootherstep(6.0, 14.0, dT))
        .mul(float(1.0).sub(smootherstep(0.32, 0.66, altNorm)))
        .mul(uHasBiosphere)
        .mul(heatBioW);
      const forestMask = smootherstep(0.40, 0.54, moist)
        .mul(float(1.0).sub(smootherstep(0.36, 0.74, altNorm)))
        .mul(uHasBiosphere)
        .mul(heatBioW);
      const borealCol = uFlora.mul(vec3(0.62, 0.80, 0.88));
      const tropCol = uFlora.mul(vec3(0.76, 1.12, 0.78));
      const forestCol = mix(
        mix(borealCol, uFlora, smootherstep(10.0, 18.0, dT)),
        tropCol,
        smootherstep(22.0, 30.0, dT)
      );
      const shrubCol = mix(uLandLow.mul(1.02), uFlora.mul(0.76), 0.34);
      const grassCol = mix(
        uLandLow.mul(vec3(1.06, 1.04, 0.74)),
        uFlora.mul(vec3(1.14, 1.08, 0.68)),
        0.58
      );
      const scorchedCol = mix(
        uLandLow.mul(vec3(1.18, 0.92, 0.68)),
        uLandHigh.mul(vec3(1.08, 0.84, 0.62)),
        0.35
      );
      const tundraMask = float(1.0)
        .sub(smootherstep(-8.0, 6.0, dT))
        .mul(hasFreeze);
      const beachMask = float(1.0)
        .sub(smootherstep(0.0, 0.065, altNorm))
        .mul(hasOceanNow)
        .mul(float(1.0).sub(uIsMolten))
        .mul(float(1.0).sub(landSnowMask.mul(0.7)));

      const desertCol = uLandLow.mul(vec3(1.16, 1.06, 0.86));
      const sandTint = mix(uLandLow.mul(1.18), vec3(0.78, 0.73, 0.59), 0.45);
      const midlandCol = mix(uLandLow, uLandHigh, 0.45).mul(vec3(1.03, 1.01, 0.97));
      const alpineRockCol = mix(uLandHigh, uIce.mul(0.72).add(vec3(0.22, 0.23, 0.25)), 0.34);
      const landCol = mix(uLandLow, desertCol, aridMask.mul(float(1.0).sub(landSnowMask))).toVar();
      landCol.assign(mix(landCol, midlandCol, smootherstep(0.06, 0.42, altNorm)));
      landCol.assign(mix(landCol, uLandHigh, smootherstep(0.32, 0.74, altNorm)));
      landCol.assign(mix(landCol, alpineRockCol, smootherstep(0.64, 0.96, altNorm)));
      landCol.assign(mix(landCol, shrubCol, shrubMask.mul(float(1.0).sub(landSnowMask))));
      landCol.assign(mix(landCol, grassCol, grassMask.mul(float(1.0).sub(landSnowMask))));
      landCol.assign(mix(landCol, forestCol, forestMask.mul(float(1.0).sub(landSnowMask))));
      landCol.assign(mix(landCol, sandTint, beachMask.mul(0.72)));
      landCol.assign(mix(landCol, scorchedCol, scorchedMask.mul(0.75)));
      landCol.assign(mix(landCol, mix(uLandHigh.mul(0.82), uIce.mul(0.76), 0.42), tundraMask.mul(0.60)));
      landCol.assign(mix(landCol, uIce, landSnowMask));
      // Stain large planetary-scale cryotectonic ice fissures deep sapphire-cyan (visible from Orrery!)
      const valleyCurv = max(float(0.0), hL.add(hR).add(hD).add(hU).mul(0.25).sub(elev));
      const dryIceTrough = float(1.0)
        .sub(smootherstep(0.08, 0.44, altNorm))
        .mul(float(1.0).sub(hasOceanNow));
      const iceFissureMask = clamp(
        smootherstep(0.006, 0.040, valleyCurv).mul(0.95).add(dryIceTrough.mul(0.65)),
        0.0,
        1.0
      )
        .mul(landSnowMask)
        .mul(float(1.0).sub(uIsMolten));
      const fissureCol = mix(vec3(0.09, 0.34, 0.60), vec3(0.18, 0.56, 0.80), smootherstep(0.15, 0.85, valleyCurv.mul(22.0)));
      landCol.assign(mix(landCol, fissureCol, iceFissureMask.mul(0.88)));
      const biomeCol = mix(landCol, waterCol, oceanMask).toVar();

      // Gas/ice giant banded continuous envelope override (runs BEFORE cloud cities so cities sit on top!)
      If(uIsNoSurface.greaterThan(0.5), () => {
        const bandT = smootherstep(0.28, 0.72, sin(p.y.mul(18.0).add(raw.r.mul(6.0))).mul(0.5).add(0.5));
        biomeCol.assign(mix(uOceanDeep, uLandLow, bandT));
        biomeCol.assign(mix(biomeCol, uCloud, cloudD.mul(0.45)));
      });

      // Discrete CityPoint Storage-Buffer Biomes & Districts: Spaceport (4), OceanPort (5), Downtown (1), Suburbs (2)
      const atlasSlope = length(vec2(hR.sub(hL), hU.sub(hD)));
      const isIce = landSnowMask.greaterThanEqual(0.08).or(seaIceMask.greaterThanEqual(0.08));
      const isFlatLand = uIsNoSurface
        .lessThan(0.5)
        .and(uIsMolten.lessThan(0.5))
        .and(oceanMask.lessThan(0.04))
        .and(altNorm.lessThanEqual(0.48))
        .and(atlasSlope.lessThan(0.075));
      const isLandCityOk = uCityFloatingMode.lessThan(0.5).and(isFlatLand).and(isIce.not());
      const bestCore = float(0.0).toVar();
      const bestSuburb = float(0.0).toVar();
      const bestSpaceport = float(0.0).toVar();
      const bestSpClear = float(0.0).toVar();
      const bestSpRing = float(0.0).toVar();
      const bestOceanPort = float(0.0).toVar();
      const bestFloat = float(0.0).toVar();
      const bestDome = float(0.0).toVar();
      const bestDomeRing = float(0.0).toVar();
      const agriMask = float(0.0).toVar();
      const mineMask = float(0.0).toVar();
      const solarMask = float(0.0).toVar();
      const roadMask = float(0.0).toVar();
      const roadTypeF = float(0.0).toVar();
      const tslPxFoot = max(length(dPx), length(dPy));
      If(
        uCityCount
          .greaterThan(uint(0))
          .and(uColonyIntensity.greaterThan(0.01))
          .and(uIsMolten.lessThan(0.5)),
        () => {
          const isOceanRoadF = oceanMask.greaterThanEqual(0.04);
          const roadHdr = roadPoolStorageNode.element(uRoadPoolOffset);
          const interCnt = min(uint(max(float(0.0), roadHdr.x).add(0.5)), uint(MAX_INTER_CITY_ROADS));
          const totalCnt = min(uint(max(float(0.0), roadHdr.y).add(0.5)), uint(MAX_ROAD_SEGMENTS - 1));
          const hwMinW = clamp(tslPxFoot.mul(1.15), 0.00025, 0.0055);
          const stMinW = clamp(tslPxFoot.mul(0.72), 0.00016, 0.0032);
          If(uRoadPoolOffset.greaterThan(uint(0)).and(interCnt.greaterThan(uint(0))), () => {
            Loop({ start: uint(1), end: uint(MAX_INTER_CITY_ROADS + 1), type: 'uint', condition: '<' }, ({ i }) => {
              If(uint(i).greaterThan(interCnt), () => { Break(); });
              const segIdx = uRoadPoolOffset.add(uint(i).mul(uint(2)));
              const aW = roadPoolStorageNode.element(segIdx);
              const bT = roadPoolStorageNode.element(segIdx.add(uint(1)));
              const effW = max(aW.w, hwMinW);
              const mid = aW.xyz.add(bT.xyz).mul(0.5);
              const ab = bT.xyz.sub(aW.xyz);
              const halfL = length(ab).mul(0.5);
              const nearSeg = length(p.sub(mid)).lessThan(halfL.add(effW.mul(1.6)));
              const rT = floor(max(float(0.0), bT.w).add(0.5));
              const isCauseway = rT.greaterThan(2.5).and(rT.lessThan(3.5));
              const isDomeCor = rT.greaterThan(3.5).and(rT.lessThan(4.5));
              const isSubTube = rT.greaterThan(4.5);
              const surfOk = isCauseway.and(isIce.not())
                .or(isDomeCor.and(isOceanRoadF.not()))
                .or(isSubTube.and(isIce.not()).and(isOceanRoadF))
                .or(isCauseway.not().and(isDomeCor.not()).and(isSubTube.not()).and(isFlatLand).and(isIce.not()));
              If(nearSeg.and(surfOk), () => {
                const tP = clamp(dot(p.sub(aW.xyz), ab).div(max(float(1e-12), dot(ab, ab))), 0.0, 1.0);
                const dSeg = length(p.sub(normalize(aW.xyz.add(ab.mul(tP)))));
                const m = float(1.0).sub(smoothstep(effW.mul(0.35), effW.mul(1.15), dSeg));
                If(m.greaterThan(roadMask), () => {
                  roadMask.assign(m);
                  roadTypeF.assign(rT);
                });
              });
            });
          });
          Loop({ start: uint(0), end: uint(MAX_COLONY_CITIES), type: 'uint', condition: '<' }, ({ i }) => {
            If(uint(i).greaterThanEqual(uCityCount), () => {
              Break();
            });
            const baseIdx = uCityOffset.add(uint(i).mul(uint(4)));
            const dirAndCore = cityPoolStorageNode.element(baseIdx);
            const radiiAndMeta = cityPoolStorageNode.element(baseIdx.add(uint(1)));
            const spaceportVec = cityPoolStorageNode.element(baseIdx.add(uint(2)));
            const oceanPortVec = cityPoolStorageNode.element(baseIdx.add(uint(3)));
            const coreR = dirAndCore.w;
            const suburbR = radiiAndMeta.x;
            const sSeed = radiiAndMeta.y;
            const flagsF = floor(max(float(0.0), radiiAndMeta.z).add(0.5));
            const cFloat = mod(flagsF, float(2.0)).greaterThan(0.5);
            const cDomed = mod(floor(flagsF.mul(0.5)), float(2.0)).greaterThan(0.5);
            const isCloudCity = uCityFloatingMode.greaterThanEqual(1.5).and(uIsNoSurface.greaterThan(0.5));
            const isFloatOcean = uIsNoSurface.lessThan(0.5).and(isIce.not());
            const cityOk = isFlatLand
              .and(isIce.not().or(cDomed))
              .and(cFloat.not())
              .or(cFloat.and(isCloudCity.or(uCityFloatingMode.lessThan(1.5).and(isFloatOcean))));
            const portOceanOk = uIsNoSurface
              .lessThan(0.5)
              .and(isIce.not())
              .and(cFloat.or(depthNorm.lessThan(0.24)));

            // Spaceport district
            const spR = spaceportVec.w;
            If(cityOk.and(spR.greaterThan(0.0001)), () => {
              const spDist = length(p.sub(spaceportVec.xyz));
              If(spDist.lessThan(spR.mul(1.60)), () => {
                const spM = float(1.0).sub(smoothstep(spR.mul(0.72), spR.mul(1.04), spDist));
                const spClr = float(1.0).sub(smoothstep(spR.mul(1.05), spR.mul(1.55), spDist));
                const uR = spDist.div(spR);
                const spRng = smoothstep(0.50, 0.72, uR).mul(float(1.0).sub(smoothstep(0.78, 0.96, uR)));
                bestSpaceport.assign(max(bestSpaceport, spM));
                bestSpClear.assign(max(bestSpClear, spClr));
                bestSpRing.assign(max(bestSpRing, spRng));
              });
            });

            // OceanPort district
            const opR = oceanPortVec.w;
            If(portOceanOk.and(opR.greaterThan(0.0001)), () => {
              const opDist = length(p.sub(oceanPortVec.xyz));
              If(opDist.lessThan(opR.mul(1.20)), () => {
                const opM = float(1.0).sub(smoothstep(opR.mul(0.72), opR.mul(1.04), opDist));
                bestOceanPort.assign(max(bestOceanPort, opM));
              });
            });

            // Downtown & Suburbs footprint
            const d = length(p.sub(dirAndCore.xyz));
            // Local intra-urban roads inside this city's suburbRadius (pure float decode — NO bitAnd in Loop!)
            const packedRoad = floor(max(float(0.0), radiiAndMeta.w).add(0.5));
            const rOffF = floor(packedRoad.div(256.0));
            const rCntF = mod(packedRoad, float(256.0));
            If(
              uRoadPoolOffset
                .greaterThan(uint(0))
                .and(rCntF.greaterThan(0.5))
                .and(tslPxFoot.lessThan(0.008))
                .and(d.lessThan(suburbR.mul(1.45))),
              () => {
                const rOffU = uint(rOffF.add(0.5));
                const rCntU = min(uint(rCntF.add(0.5)), uint(128));
                Loop({ start: uint(0), end: uint(128), type: 'uint', condition: '<' }, ({ i: li }) => {
                  const localIdx = uint(li);
                  const segRel = rOffU.add(localIdx);
                  If(localIdx.greaterThanEqual(rCntU).or(segRel.greaterThan(totalCnt)), () => { Break(); });
                  const segIdx = uRoadPoolOffset.add(segRel.mul(uint(2)));
                  const aW = roadPoolStorageNode.element(segIdx);
                  const bT = roadPoolStorageNode.element(segIdx.add(uint(1)));
                  const effW = max(aW.w, stMinW);
                  const ab = bT.xyz.sub(aW.xyz);
                  const mid = aW.xyz.add(bT.xyz).mul(0.5);
                  const nearSeg = length(p.sub(mid)).lessThan(length(ab).mul(0.5).add(effW.mul(1.5)));
                  const rT = floor(max(float(0.0), bT.w).add(0.5));
                  const isCauseway = rT.greaterThan(2.5).and(rT.lessThan(3.5));
                  const isDomeCor = rT.greaterThan(3.5).and(rT.lessThan(4.5));
                  const isSubTube = rT.greaterThan(4.5);
                  const surfOk = isCauseway.and(isIce.not())
                    .or(isDomeCor.and(isOceanRoadF.not()))
                    .or(isSubTube.and(isIce.not()).and(isOceanRoadF))
                    .or(isCauseway.not().and(isDomeCor.not()).and(isSubTube.not()).and(isFlatLand).and(isIce.not()));
                  If(nearSeg.and(surfOk), () => {
                    const tP = clamp(dot(p.sub(aW.xyz), ab).div(max(float(1e-12), dot(ab, ab))), 0.0, 1.0);
                    const dSeg = length(p.sub(normalize(aW.xyz.add(ab.mul(tP)))));
                    const m = float(1.0).sub(smoothstep(effW.mul(0.32), effW.mul(1.10), dSeg));
                    If(m.greaterThan(roadMask), () => {
                      roadMask.assign(m);
                      roadTypeF.assign(rT);
                    });
                  });
                });
              }
            );
            If(cityOk.and(suburbR.greaterThan(0.0001)).and(d.lessThan(suburbR.mul(1.90))), () => {
              const siteOff = vec3(
                sSeed.mul(17.3).add(uPlanetSeedF.mul(0.013)),
                sSeed.mul(19.7),
                sSeed.mul(23.1)
              );
              const f1 = tslFbm3D(p.mul(28.0).add(siteOff));
              const f2 = tslFbm3D(p.mul(72.0).sub(siteOff.mul(1.7)));
              const t1 = clamp(f1.sub(0.5).mul(3.0).add(0.5), 0.0, 1.0);
              const t2 = clamp(f2.sub(0.5).mul(3.4).add(0.5), 0.0, 1.0);
              const effCoreR = max(float(0.0005), coreR.mul(float(0.72).add(t1.mul(0.56))));
              const effSuburbR = max(
                effCoreR.mul(1.25),
                suburbR.mul(float(0.42).add(t1.mul(0.68)).add(t2.mul(0.72)))
              );
              const cMask = float(1.0).sub(smoothstep(effCoreR.mul(0.55), effCoreR.mul(1.05), d));
              const sMask = float(1.0).sub(smoothstep(effCoreR.mul(0.85), effSuburbR, d));
              If(cMask.greaterThan(bestCore), () => {
                bestCore.assign(cMask);
                If(cFloat, () => { bestFloat.assign(1.0); });
                If(cDomed, () => {
                  bestDome.assign(max(bestDome, cMask));
                  bestDomeRing.assign(
                    max(bestDomeRing, smoothstep(0.24, 0.42, cMask).mul(float(1.0).sub(smoothstep(0.46, 0.68, cMask))))
                  );
                });
              });
              If(sMask.greaterThan(bestSuburb), () => {
                bestSuburb.assign(sMask);
                If(cFloat.and(bestCore.lessThanEqual(0.35)), () => { bestFloat.assign(1.0); });
                If(cDomed, () => { bestDome.assign(max(bestDome, sMask.mul(0.45))); });
              });
            });
          });
          bestSuburb.assign(bestSuburb.mul(float(1.0).sub(bestSpClear.mul(0.92))));
          const isSp = bestSpaceport.greaterThan(0.35);
          const isOp = isSp.not().and(bestOceanPort.greaterThan(0.35));
          const isDowntown = isSp.not().and(isOp.not()).and(bestCore.greaterThan(0.35));
          const isSuburb = isSp.not().and(isOp.not()).and(isDowntown.not()).and(bestSuburb.greaterThan(0.14));
          const subT = smoothstep(0.14, 0.82, bestSuburb);
          const coreT = smoothstep(0.32, 0.78, bestCore);
          const spT = smoothstep(0.32, 0.72, bestSpaceport);
          const opT = smoothstep(0.32, 0.72, bestOceanPort);
          If(isSp.or(isOp).or(isDowntown).or(isSuburb), () => {
            If(uDisplayLayer.equal(uint(1)), () => {
              If(isSp, () => {
                biomeCol.assign(mix(biomeCol, vec3(0.22, 0.74, 0.97), max(spT, float(0.92))));
                biomeCol.assign(mix(biomeCol, vec3(0.88, 0.97, 1.0), bestSpRing.mul(0.75)));
              }).ElseIf(isOp, () => {
                biomeCol.assign(mix(biomeCol, vec3(0.08, 0.72, 0.65), max(opT, float(0.90))));
              }).Else(() => {
                const dtBase = mix(
                  mix(vec3(0.88, 0.62, 0.24), vec3(0.48, 0.78, 0.91), bestFloat),
                  vec3(0.85, 0.71, 0.41),
                  step(1.5, uCityFloatingMode)
                );
                const subBase = mix(
                  mix(vec3(0.49, 0.55, 0.64), vec3(0.36, 0.56, 0.68), bestFloat),
                  vec3(0.62, 0.56, 0.42),
                  step(1.5, uCityFloatingMode)
                );
                biomeCol.assign(mix(biomeCol, subBase, subT.mul(0.85)));
                If(isDowntown, () => {
                  biomeCol.assign(mix(biomeCol, mix(dtBase, vec3(uCityColor), 0.28), max(coreT, float(0.88))));
                });
                If(bestDome.greaterThan(0.08), () => {
                  biomeCol.assign(mix(biomeCol, vec3(0.45, 0.92, 1.0), clamp(bestDomeRing.mul(0.85).add(bestDome.mul(0.18)), 0.0, 0.85)));
                });
              });
            }).ElseIf(isSat, () => {
              If(isSp, () => {
                const spAlb = mix(vec3(0.15, 0.18, 0.23), vec3(0.55, 0.92, 1.0), bestSpRing.mul(0.85));
                biomeCol.assign(mix(biomeCol, spAlb, max(spT, float(0.92))));
              }).ElseIf(isOp, () => {
                const opAlb = mix(vec3(0.17, 0.38, 0.40), vec3(0.18, 0.76, 0.70), 0.32);
                biomeCol.assign(mix(biomeCol, opAlb, max(opT, float(0.88))));
              }).Else(() => {
                const subAlb = mix(vec3(0.46, 0.45, 0.43), vec3(uCityColor), 0.08);
                const dtAlb = mix(vec3(0.24, 0.26, 0.31), vec3(uCityColor), 0.14);
                biomeCol.assign(mix(biomeCol, subAlb, subT.mul(0.52)));
                If(isDowntown, () => {
                  biomeCol.assign(mix(biomeCol, dtAlb, max(coreT, float(0.82)).mul(0.92)));
                });
                If(bestDome.greaterThan(0.08), () => {
                  biomeCol.assign(mix(biomeCol, vec3(0.52, 0.90, 1.0), clamp(bestDome.mul(0.22).add(bestDomeRing.mul(0.72)), 0.0, 0.80)));
                });
              });
            });
          });
        }
      );

      // Rural Solar Array (7), Extraction / Mine (6) & Rural Agriculture (3): strictly below city districts
      If(
        bestSpaceport
          .lessThanEqual(0.35)
          .and(bestOceanPort.lessThanEqual(0.35))
          .and(bestCore.lessThanEqual(0.35))
          .and(bestSuburb.lessThanEqual(0.14))
          .and(uIsNoSurface.lessThan(0.5))
          .and(uIsMolten.lessThan(0.5))
          .and(oceanMask.lessThan(0.04))
          .and(uCityFloatingMode.lessThan(0.5))
          .and(uColonyIntensity.greaterThan(0.01)),
        () => {
          const agriPopF = max(float(0.0), uPopFactor);
          const solarPopF = max(float(0.0), uPopFactor.negate());
          const altBandM = smoothstep(0.02, 0.14, altNorm).mul(float(1.0).sub(smoothstep(0.76, 0.94, altNorm)));
          const slopeBandM = float(1.0).sub(smoothstep(0.24, 0.42, atlasSlope.mul(2.2)));
          const veinN = tslFbm3D(p.mul(9.5).add(vec3(6.1, 2.3, uPlanetSeedF.mul(0.023).add(4.7))));
          const mineScore = clamp(altBandM.mul(slopeBandM).mul(smoothstep(0.36, 0.68, veinN)).mul(uMineDensity), 0.0, 1.0);

          const isLandCityOkF = float(0.0).toVar();
          If(isLandCityOk, () => { isLandCityOkF.assign(1.0); });

          const sHeatW = smoothstep(2.0, 26.0, dT).mul(float(0.65).add(smoothstep(24.0, 62.0, dT).mul(0.35)));
          const sDryW = float(1.0).sub(smoothstep(0.18, 0.72, moist).mul(0.72));
          const sPatchN = tslFbm3D(p.mul(8.2).add(vec3(2.9, 5.1, uPlanetSeedF.mul(0.019).add(1.7))));
          const sPatchMask = smoothstep(0.28, 0.64, sPatchN);
          const solarScore = clamp(
            sHeatW.mul(sDryW).mul(float(0.30).add(sPatchMask.mul(0.70))).mul(solarPopF),
            0.0,
            1.0
          ).mul(isLandCityOkF);

          const tempBand = smoothstep(3.0, 13.0, dT).mul(float(1.0).sub(smoothstep(36.0, 54.0, dT)));
          const moistBand = smoothstep(0.15, 0.30, moist).mul(float(1.0).sub(smoothstep(0.76, 0.94, moist)));
          const patchN = tslFbm3D(p.mul(7.5).add(vec3(3.7, 1.9, uPlanetSeedF.mul(0.031).add(5.3))));
          const patchMask = smoothstep(0.30, 0.66, patchN);
          const agriScore = clamp(
            tempBand.mul(moistBand).mul(float(0.28).add(patchMask.mul(0.72))).mul(agriPopF),
            0.0,
            1.0
          ).mul(isLandCityOkF);

          const isSolar = solarScore.greaterThan(0.32).and(solarScore.greaterThanEqual(mineScore)).and(isLandCityOk).and(solarPopF.greaterThan(0.01));
          const isMine = isSolar.not().and(mineScore.greaterThan(0.32)).and(mineScore.greaterThanEqual(agriScore).or(isLandCityOk.not()));
          If(isSolar, () => {
            solarMask.assign(smoothstep(0.32, 0.64, solarScore));
            If(uDisplayLayer.equal(uint(1)), () => {
              biomeCol.assign(mix(biomeCol, vec3(0.12, 0.23, 0.38), solarMask.mul(0.90)));
            }).ElseIf(isSat, () => {
              const pxFootprint = max(length(dPx), length(dPy));
              const vorFade = float(1.0).sub(smoothstep(0.005, 0.025, pxFootprint));
              const vor = tslAgriVoronoi3D(p.mul(95.0).add(vec3(uPlanetSeedF.mul(0.037), 2.1, 0.7)));
              const sBase = mix(vec3(0.04, 0.07, 0.13), vec3(0.08, 0.16, 0.30), smoothstep(0.12, 0.85, vor.x));
              const sSlate = mix(sBase, vec3(0.11, 0.21, 0.36), smoothstep(0.58, 0.94, vor.z).mul(0.55));
              const sCell = mix(vec3(0.07, 0.14, 0.25), sSlate, vorFade);
              const busBorder = float(1.0).sub(smoothstep(0.0, 0.11, vor.y));
              biomeCol.assign(mix(biomeCol, mix(sCell, vec3(0.24, 0.28, 0.34), busBorder.mul(0.38).mul(vorFade)), solarMask.mul(0.92)));
            });
          }).ElseIf(isMine, () => {
            mineMask.assign(smoothstep(0.32, 0.64, mineScore));
            If(uDisplayLayer.equal(uint(1)), () => {
              biomeCol.assign(mix(biomeCol, vec3(0.61, 0.40, 0.27), mineMask.mul(0.88)));
            }).ElseIf(isSat, () => {
              const pxFootprint = max(length(dPx), length(dPy));
              const vorFade = float(1.0).sub(smoothstep(0.005, 0.025, pxFootprint));
              const vor = tslAgriVoronoi3D(p.mul(85.0).add(vec3(uPlanetSeedF.mul(0.029), 1.3, 0.0)));
              const terr = abs(fract(vor.y.mul(5.0)).sub(0.5)).mul(2.0);
              const qBase = mix(vec3(0.30, 0.28, 0.27), vec3(0.54, 0.34, 0.22), smoothstep(0.18, 0.85, vor.x));
              const qCol = mix(qBase, mix(vec3(0.21, 0.17, 0.15), qBase.mul(1.12), smoothstep(0.25, 0.78, terr)), vorFade.mul(0.85));
              biomeCol.assign(mix(biomeCol, qCol, mineMask.mul(0.88)));
            });
          }).ElseIf(agriScore.greaterThan(0.32).and(isLandCityOk).and(agriPopF.greaterThan(0.01)), () => {
            agriMask.assign(smoothstep(0.32, 0.64, agriScore));
            If(uDisplayLayer.equal(uint(1)), () => {
              biomeCol.assign(mix(biomeCol, vec3(0.72, 0.66, 0.29), agriMask.mul(0.88)));
            }).ElseIf(isSat, () => {
              const pxFootprint = max(length(dPx), length(dPy));
              const vorFade = float(1.0).sub(smoothstep(0.005, 0.025, pxFootprint));
              const vor = tslAgriVoronoi3D(p.mul(95.0).add(vec3(uPlanetSeedF.mul(0.017), 0.0, 0.0)));
              const cOlive = vec3(0.54, 0.53, 0.24);
              const cGold = vec3(0.68, 0.59, 0.27);
              const cPasture = vec3(0.44, 0.50, 0.24);
              const cFallow = vec3(0.55, 0.47, 0.30);
              const meanCol = vec3(0.55, 0.52, 0.26);
              const fieldBase = mix(cOlive, cGold, smoothstep(0.15, 0.85, vor.x)).toVar();
              fieldBase.assign(mix(fieldBase, cPasture, smoothstep(0.62, 0.92, vor.z).mul(0.55)));
              fieldBase.assign(mix(fieldBase, cFallow, float(1.0).sub(smoothstep(0.05, 0.26, vor.x)).mul(0.55)));
              fieldBase.assign(mix(meanCol, fieldBase, vorFade));
              const softBorder = float(1.0).sub(smoothstep(0.0, 0.14, vor.y));
              fieldBase.assign(mix(fieldBase, vec3(0.29, 0.35, 0.19), softBorder.mul(0.22).mul(vorFade)));
              biomeCol.assign(mix(biomeCol, fieldBase, agriMask.mul(0.86)));
            });
          });
        }
      );

      // Blend road albedo cleanly across Satellite & Biomes
      If(roadMask.greaterThan(0.02).and(isSat.or(uDisplayLayer.equal(uint(1)))), () => {
        const isCw = roadTypeF.greaterThan(2.5).and(roadTypeF.lessThan(3.5));
        const isDc = roadTypeF.greaterThan(3.5).and(roadTypeF.lessThan(4.5));
        const isUt = roadTypeF.greaterThan(4.5);
        const rBioCol = mix(
          mix(vec3(0.92, 0.80, 0.44), vec3(0.28, 0.86, 0.90), step(2.5, roadTypeF)),
          vec3(0.68, 0.90, 1.0),
          step(3.5, roadTypeF).mul(float(1.0).sub(step(4.5, roadTypeF)))
        );
        const rSatCol = mix(
          vec3(0.76, 0.68, 0.46),
          mix(vec3(0.34, 0.56, 0.62), vec3(0.56, 0.78, 0.90), step(3.5, roadTypeF).mul(float(1.0).sub(step(4.5, roadTypeF)))),
          step(2.5, roadTypeF)
        );
        const rCol = mix(rSatCol, rBioCol, step(0.5, float(uDisplayLayer)));
        const rBlend = roadMask.mul(mix(float(0.84), float(0.45), step(4.5, roadTypeF)));
        If(isCw.or(isDc).or(isUt).or(uDisplayLayer.equal(uint(1))).or(isSat), () => {
          biomeCol.assign(mix(biomeCol, rCol, rBlend));
        });
      });

      If(isSat, () => {
        // Bump normal relief on solid terrain
        If(uBumpScale.greaterThan(0.001).and(uIsNoSurface.lessThan(0.5)), () => {
          const r1 = cross(dPy, p);
          const r2 = cross(p, dPx);
          const det = dot(dPx, r1);
          const gradLocal = r1.mul(dHx).add(r2.mul(dHy));
          const landBumpWeight = float(1.0).sub(oceanMask);
          const gain = uBumpScale.mul(0.030).mul(landBumpWeight.mul(landBumpWeight));
          If(det.mul(det).greaterThan(1e-12), () => {
            const rawPert = gradLocal.mul(gain.div(det));
            const pLen = length(rawPert);
            const clPert = rawPert.mul(min(float(0.52), pLen).div(max(pLen, float(1e-5))));
            const bumpedLocal = normalize(p.sub(clPert));
            N.assign(
              normalize(cameraViewMatrix.mul(vec4(modelNormalMatrix.mul(bumpedLocal), 0.0)).xyz)
            );
          });
        });

        const cloudAlpha = clamp(cloudD.mul(uCloudCoverage).mul(float(1.0).sub(uIsNoSurface)), 0.0, 0.92);
        const surfCol = mix(biomeCol, uCloud, cloudAlpha);
        ndl.assign(max(float(0.0), dot(N, L)));

        const H = normalize(L.add(V));
        spec.assign(
          oceanMask
            .mul(float(1.0).sub(cloudAlpha))
            .mul(float(1.0).sub(iceMask))
            .mul(float(1.0).sub(uIsMolten))
            .mul(pow(max(float(0.0), dot(N, H)), 36.0))
            .mul(0.65)
            .mul(ndl)
            .mul(dayGate)
            .add(
              solarMask
                .mul(float(1.0).sub(cloudAlpha))
                .mul(pow(max(float(0.0), dot(N, H)), 56.0))
                .mul(0.85)
                .mul(ndl)
                .mul(dayGate)
            )
        );

        // Self-luminous molten magma seas
        If(uIsMolten.greaterThan(0.5), () => {
          emissive.addAssign(oceanCol.mul(oceanMask).mul(0.95));
        });

        // Atmospheric Fresnel limb scattering
        If(uAtmoOpacity.greaterThan(0.01), () => {
          const rim = pow(float(1.0).sub(max(float(0.0), dot(geomN, V))), 3.4);
          const dayLimb = smoothstep(-0.22, 0.45, geomNdl);
          emissive.addAssign(uAtmo.mul(rim).mul(uAtmoOpacity).mul(0.62).mul(dayLimb));
        });

        // Nightside city lights: Spaceport cyan, OceanPort teal, Downtown warm + dome rim, Suburbs speckle, Roads
        const nightMask = smoothstep(0.12, -0.22, geomNdl);
        If(uColonyIntensity.greaterThan(0.01).and(nightMask.greaterThan(0.01)), () => {
          If(roadMask.greaterThan(0.04), () => {
            const isWaterRoadG = roadTypeF.greaterThan(2.5);
            const rGlowCol = mix(mix(vec3(1.0, 0.78, 0.42), vec3(uCityColor), 0.35), vec3(0.24, 0.90, 0.96), step(2.5, roadTypeF));
            const rGlowGain = mix(float(0.52), float(0.30), step(4.5, roadTypeF));
            emissive.addAssign(rGlowCol.mul(roadMask).mul(rGlowGain).mul(uColonyIntensity).mul(nightMask));
            If(isWaterRoadG.not(), () => {});
          });
          If(bestSpaceport.greaterThan(0.35), () => {
            const spGlow = float(0.95).add(bestSpRing.mul(0.85));
            emissive.addAssign(vec3(0.55, 0.92, 1.0).mul(spGlow).mul(uColonyIntensity).mul(nightMask));
          }).ElseIf(bestOceanPort.greaterThan(0.35), () => {
            emissive.addAssign(vec3(0.28, 0.92, 0.82).mul(0.95).mul(uColonyIntensity).mul(nightMask));
          }).ElseIf(bestCore.greaterThan(0.35), () => {
            const dtGlow = float(0.85).add(bestCore.mul(0.70));
            emissive.addAssign(uCityColor.mul(dtGlow).mul(uColonyIntensity).mul(nightMask));
            emissive.addAssign(vec3(0.35, 0.88, 1.0).mul(bestDomeRing).mul(0.45).mul(nightMask));
          }).ElseIf(bestSuburb.greaterThan(0.14), () => {
            const spA = tslNoise3D(p.mul(210.0).add(vec3(uPlanetSeedF.mul(0.17), 3.1, 7.3)));
            const spB = tslNoise3D(p.mul(460.0).add(vec3(1.9, uPlanetSeedF.mul(0.23), 4.7)));
            const speckle = smoothstep(0.42, 0.82, spA.mul(0.55).add(spB.mul(0.45)));
            const subGlow = smoothstep(0.14, 0.82, bestSuburb).mul(speckle).mul(0.38);
            emissive.addAssign(uCityColor.mul(subGlow).mul(uColonyIntensity).mul(nightMask));
          }).ElseIf(solarMask.greaterThan(0.05), () => {
            const s1 = tslNoise3D(p.mul(160.0).add(vec3(uPlanetSeedF.mul(0.15), 2.1, 6.7)));
            const s2 = tslNoise3D(p.mul(340.0).add(vec3(5.3, uPlanetSeedF.mul(0.19), 1.9)));
            const sp = smoothstep(0.70, 0.92, s1.mul(0.54).add(s2.mul(0.46)));
            const sGlowCol = mix(vec3(0.25, 0.82, 1.0), vec3(1.0, 0.78, 0.32), 0.25);
            emissive.addAssign(sGlowCol.mul(sp.mul(sp).mul(0.38)).mul(solarMask).mul(uColonyIntensity).mul(nightMask));
          }).ElseIf(mineMask.greaterThan(0.05), () => {
            const m1 = tslNoise3D(p.mul(165.0).add(vec3(uPlanetSeedF.mul(0.13), 4.1, 2.3)));
            const m2 = tslNoise3D(p.mul(350.0).add(vec3(3.1, uPlanetSeedF.mul(0.21), 6.5)));
            const mp = smoothstep(0.68, 0.90, m1.mul(0.52).add(m2.mul(0.48)));
            emissive.addAssign(vec3(1.0, 0.68, 0.34).mul(mp.mul(mp).mul(0.42)).mul(mineMask).mul(uColonyIntensity).mul(nightMask));
          }).ElseIf(agriMask.greaterThan(0.05), () => {
            const r1 = tslNoise3D(p.mul(145.0).add(vec3(uPlanetSeedF.mul(0.11), 2.7, 5.1)));
            const r2 = tslNoise3D(p.mul(320.0).add(vec3(4.3, uPlanetSeedF.mul(0.19), 8.2)));
            const rp = smoothstep(0.74, 0.94, r1.mul(0.55).add(r2.mul(0.45)));
            const pin = rp.mul(rp).mul(0.22);
            const rCol = mix(vec3(1.0, 0.84, 0.52), vec3(uCityColor), 0.35);
            emissive.addAssign(rCol.mul(pin).mul(agriMask).mul(uColonyIntensity).mul(nightMask));
          });
        });

        outRgb.assign(surfCol.mul(float(0.03).add(ndl.mul(1.26))).mul(starTint).add(vec3(spec)).add(emissive));
      }).ElseIf(uDisplayLayer.equal(uint(1)), () => {
        outRgb.assign(biomeCol);
      }).ElseIf(uDisplayLayer.equal(uint(2)), () => {
        // Smooth 6-stop hypsometric bathymetry + elevation ramp (C² quintic blending)
        const oceanMid = mix(
          vec3(0.14, 0.56, 0.80),
          vec3(0.05, 0.24, 0.52),
          smootherstep(0.0, 0.52, depthNorm)
        );
        const oceanRamp = mix(
          oceanMid,
          vec3(0.02, 0.06, 0.20),
          smootherstep(0.38, 1.0, depthNorm)
        );
        const landRamp = mix(
          vec3(0.18, 0.52, 0.30),
          vec3(0.44, 0.64, 0.32),
          smootherstep(0.0, 0.28, altNorm)
        ).toVar();
        landRamp.assign(mix(landRamp, vec3(0.76, 0.66, 0.38), smootherstep(0.20, 0.54, altNorm)));
        landRamp.assign(mix(landRamp, vec3(0.62, 0.42, 0.28), smootherstep(0.46, 0.78, altNorm)));
        landRamp.assign(mix(landRamp, vec3(0.95, 0.97, 0.99), smootherstep(0.70, 1.0, altNorm)));
        const oceanMaskTopo = float(1.0)
          .sub(smootherstep(uSeaLevel.sub(0.008), uSeaLevel.add(0.008), elev))
          .mul(hasOceanNow);
        outRgb.assign(mix(landRamp, oceanRamp, oceanMaskTopo));
      }).ElseIf(uDisplayLayer.equal(uint(3)), () => {
        const t = clamp(tempK.sub(200.0).div(140.0), 0.0, 1.0);
        const cold = mix(vec3(0.08, 0.14, 0.56), vec3(0.18, 0.62, 0.92), smoothstep(0.0, 0.33, t));
        const mid = mix(cold, vec3(0.96, 0.80, 0.24), smoothstep(0.33, 0.66, t));
        outRgb.assign(mix(mid, vec3(0.92, 0.18, 0.12), smoothstep(0.66, 1.0, t)));
      }).Else(() => {
        const mLow = mix(vec3(0.78, 0.58, 0.30), vec3(0.58, 0.52, 0.38), smoothstep(0.0, 0.35, moist));
        const mMid = mix(mLow, vec3(0.18, 0.66, 0.54), smoothstep(0.35, 0.70, moist));
        outRgb.assign(mix(mMid, vec3(0.08, 0.36, 0.78), smoothstep(0.70, 1.0, moist)));
      });

      // Soft diagnostic lighting for layers 1..4 so 3D form stays readable without glare
      If(isDiag, () => {
        const dShade = float(0.62).add(max(float(0.0), geomNdl).mul(0.42));
        outRgb.assign(outRgb.mul(dShade));
      });
    }).Else(() => {
      // Class-shaded fallback while atlas initializes or simplified (<12 px) LOD crossfade
      outRgb.assign(uBaseColor.mul(float(0.03).add(ndl.mul(1.26))).mul(starTint));
    });

    // Procedural spherical Hex Tiles overlay: bit 0 (`1 << 0`)
    If(uOverlayFlags.bitAnd(uint(1)).notEqual(uint(0)), () => {
      const q = baseUv.mul(2.0).sub(1.0).mul(8.5);
      const r = vec2(1.0, 1.7320508);
      const h = r.mul(0.5);
      const a = mod(q, r).sub(h);
      const b = mod(q.sub(h), r).sub(h);
      const useA = step(dot(a, a), dot(b, b));
      const gv = abs(mix(b, a, useA));
      const hexDist = max(dot(gv, normalize(r)), gv.x);
      const edgeMask = smoothstep(0.455, 0.495, hexDist);
      outRgb.assign(mix(outRgb, vec3(0.84, 0.91, 0.98), edgeMask.mul(0.34)));
    });

    // Procedural spherical Lat/Lon Graticule overlay: bit 1 (`1 << 1`)
    If(uOverlayFlags.bitAnd(uint(2)).notEqual(uint(0)), () => {
      const latFrac = abs(fract(p.y.mul(3.0).add(0.5)).sub(0.5));
      const lonAng = abs(fract(p.x.div(max(float(0.15), length(vec2(p.x, p.z)))).mul(1.5).add(0.5)).sub(0.5));
      const latLine = float(1.0).sub(smoothstep(0.008, 0.025, latFrac));
      const eqLine = float(1.0).sub(smoothstep(0.006, 0.018, abs(p.y)));
      const pmLine = float(1.0).sub(smoothstep(0.006, 0.018, abs(p.x))).mul(step(0.0, p.z));
      const minor = max(latLine, float(1.0).sub(smoothstep(0.008, 0.024, lonAng)));
      outRgb.assign(mix(outRgb, vec3(1.0, 1.0, 1.0), minor.mul(0.14)));
      outRgb.assign(mix(outRgb, vec3(0.22, 0.74, 0.97), max(eqLine, pmLine).mul(0.42)));
    });

    return vec4(outRgb, clamp(uOpacity, 0.0, 1.0));
  })();

  colorNodeCache.set(atlasTexture, node);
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
  ud.hasBiosphere = pal?.hasBiosphere ? 1.0 : 0.0;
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
  ud.time = 0.0;

  material.colorNode = getSharedAtlasColorNode(options.atlasTexture);

  const applyAtlasLayers: TSLAtlasPlanetHandle['applyAtlasLayers'] = (
    nextLayers,
    nextParams,
    nextPal
  ) => {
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
    ud.hasBiosphere = nextPal.hasBiosphere ? 1.0 : 0.0;
    ud.hasLiquid = nextPal.hasLiquid ? 1.0 : 0.0;
    ud.isMolten = nextPal.isMolten ? 1.0 : 0.0;
    ud.isNoSurface = nextPal.isNoSurface ? 1.0 : 0.0;
    ud.planetSeedF = (nextParams.planetSeed & 0xfff) * 1.0;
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
    const count = packCityPointsStorage(sites, cityPoolData, floatOff);
    ud.cityCount = count;
    ud.cityFloatingMode = floatingMode;
    ud.popFactor = popFactor;
    ud.mineDensity = mineDensity;
    cityPoolAttr.needsUpdate = true;

    if (roads && roads.length > 0) {
      if (roadPoolSlot === 0) roadPoolSlot = allocateRoadPoolSlot();
      if (roadPoolSlot > 0) {
        packRoadSegmentsStorage(
          roads,
          interCityCount,
          resolvedRadiusM,
          roadPoolData,
          roadPoolSlot * MAX_ROAD_SEGMENTS * ROAD_SEGMENT_FLOATS
        );
        roadPoolAttr.needsUpdate = true;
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
      starColor: makePropRef<THREE.Color>(ud, 'starColor'),
      colonyIntensity: makePropRef<number>(ud, 'colonyIntensity'),
      cityColor: makePropRef<THREE.Color>(ud, 'cityColor'),
      bumpScale: makePropRef<number>(ud, 'bumpScale'),
      time: makePropRef<number>(ud, 'time'),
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
