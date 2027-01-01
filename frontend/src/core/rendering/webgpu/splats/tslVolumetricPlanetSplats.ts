/**
 * Zook Astro — TSL 2DGS Orbital Planet Surface Surfels (WebGPU + WebGL2)
 *
 * Replaces the orbital globe polygon sphere in `'full'` Gaussian Splat mode with
 * `60k..450k` oriented, tangent-aligned 2D Gaussian surfels sampled directly from
 * the shared `RGBA16F` cube-sphere tile atlas via integer `textureLoad` (proven
 * safe in vertex shaders on both WebGPU and WebGL2).
 *
 * Land surfels are physically displaced radially by `1.0 + altNorm * 0.024` so
 * continents, mountain ranges, and rims emerge in real 3D relief along the limb.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  attribute,
  materialReference,
  textureLoad,
  varying,
  int,
  ivec2,
  float,
  vec2,
  vec3,
  vec4,
  mix,
  clamp,
  smoothstep,
  step,
  pow,
  sin,
  cos,
  exp,
  abs,
  dot,
  cross,
  max,
  fract,
  floor,
  normalize,
  positionLocal,
  modelViewMatrix,
  cameraProjectionMatrix,
  cameraViewMatrix,
} from 'three/tsl';
import { TILE_ALLOC_SIZE, TILE_INTERIOR_SIZE } from '../planetGen/tileAtlasAllocator';
import type { PlanetParams } from '../planetGen/planetParams';
import type { PlanetVisualPalette } from '../planetGen/planetParamsBuilder';
import {
  GLOBE_SURFACE_MAX_CAPACITY,
  generateGlobeSurfaceSplatAttributes,
} from './splatConfig';

export interface TSLPlanetSplatRef<T> {
  value: T;
}

export interface TSLVolumetricPlanetSplatsOptions {
  radius?: number;
  count?: number;
  capacity?: number;
  seed?: number;
  atlasTexture?: THREE.DataArrayTexture | null;
  faceLayers?: readonly [number, number, number, number, number, number];
  params?: PlanetParams;
  palette?: PlanetVisualPalette;
  lightDir?: THREE.Vector3;
  starColorHex?: string;
  sizeScale?: number;
  hasAtlas?: boolean;
}

export interface TSLVolumetricPlanetSplatsHandle {
  mesh: THREE.Mesh;
  material: MeshBasicNodeMaterial;
  uniforms: {
    lightDir: TSLPlanetSplatRef<THREE.Vector3>;
    starColor: TSLPlanetSplatRef<THREE.Color>;
    hasAtlas: TSLPlanetSplatRef<number>;
    radius: TSLPlanetSplatRef<number>;
    sizeScale: TSLPlanetSplatRef<number>;
  };
  applyAtlasLayers: (
    layers: readonly [number, number, number, number, number, number],
    params: PlanetParams,
    palette: PlanetVisualPalette
  ) => void;
  applyBody: (params: PlanetParams, palette: PlanetVisualPalette) => void;
  setInstanceCount: (count: number) => void;
  dispose: () => void;
}

function makePropRef<T>(ud: Record<string, unknown>, key: string): TSLPlanetSplatRef<T> {
  return {
    get value(): T { return ud[key] as T; },
    set value(v: T) { ud[key] = v; },
  };
}

function hash3(p: ReturnType<typeof vec3>) {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453123));
}

function noise3(p: ReturnType<typeof vec3>) {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0)));
  const nx00 = mix(hash3(i), hash3(i.add(vec3(1, 0, 0))), u.x);
  const nx10 = mix(hash3(i.add(vec3(0, 1, 0))), hash3(i.add(vec3(1, 1, 0))), u.x);
  const nx01 = mix(hash3(i.add(vec3(0, 0, 1))), hash3(i.add(vec3(1, 0, 1))), u.x);
  const nx11 = mix(hash3(i.add(vec3(0, 1, 1))), hash3(i.add(vec3(1, 1, 1))), u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

function loadCubeAtlasSample(
  atlasTexture: THREE.DataArrayTexture,
  dir: ReturnType<typeof vec3>,
  uLayers0: ReturnType<typeof materialReference>,
  uLayers1: ReturnType<typeof materialReference>
) {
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
  const layerIdx = int(layerF.add(0.5));

  const texelF = clamp(
    vec2(fu, fv).mul(TILE_INTERIOR_SIZE).add(1.0),
    vec2(0.0),
    vec2(TILE_ALLOC_SIZE - 1.0)
  );
  return textureLoad(atlasTexture, ivec2(texelF)).depth(layerIdx);
}

function buildSurfaceSplatGeo(capacity: number, seed: number): THREE.InstancedBufferGeometry {
  const base = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry();
  const idx = base.getIndex();
  if (idx) geo.setIndex(idx.clone());
  geo.setAttribute('position', base.getAttribute('position').clone());
  base.dispose();

  const attrs = generateGlobeSurfaceSplatAttributes(capacity, seed);
  geo.setAttribute('aCenterDir', new THREE.InstancedBufferAttribute(attrs.centerDir, 3));
  geo.setAttribute('aSurfelMeta', new THREE.InstancedBufferAttribute(attrs.surfelMeta, 4));
  geo.instanceCount = capacity;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 2.2);
  return geo;
}

const atlasSurfCache = new WeakMap<THREE.DataArrayTexture, { vertexNode: unknown; colorNode: unknown }>();
let fallbackSurfCache: { vertexNode: unknown; colorNode: unknown } | null = null;

function createPlanetSplatNodes(atlasTexture: THREE.DataArrayTexture | null) {
  const uLayers0 = materialReference('userData.layers0', 'vec4');
  const uLayers1 = materialReference('userData.layers1', 'vec4');
  const uHasAtlas = materialReference('userData.hasAtlas', 'float');
  const uLightDir = materialReference('userData.lightDir', 'vec3');
  const uStarColor = materialReference('userData.starColor', 'color');
  const uOceanDeep = materialReference('userData.oceanDeep', 'color');
  const uOceanShallow = materialReference('userData.oceanShallow', 'color');
  const uLandLow = materialReference('userData.landLow', 'color');
  const uLandHigh = materialReference('userData.landHigh', 'color');
  const uFlora = materialReference('userData.flora', 'color');
  const uIce = materialReference('userData.ice', 'color');
  const uAtmo = materialReference('userData.atmo', 'color');
  const uAtmoOpacity = materialReference('userData.atmoOpacity', 'float');
  const uSeaLevel = materialReference('userData.seaLevel', 'float');
  const uFreezingK = materialReference('userData.freezingK', 'float');
  const uHasBiosphere = materialReference('userData.hasBiosphere', 'float');
  const uHasLiquid = materialReference('userData.hasLiquid', 'float');
  const uIsMolten = materialReference('userData.isMolten', 'float');
  const uRadius = materialReference('userData.radius', 'float');
  const uSizeScale = materialReference('userData.sizeScale', 'float');
  const uSeedLow = materialReference('userData.seedLow', 'float');

  const aCenterDir = attribute('aCenterDir', 'vec3');
  const aSurfelMeta = attribute('aSurfelMeta', 'vec4');

  const vQuad = varying(vec2(0.0), 'vPSQuad');
  const vRaw = varying(vec4(0.5, 288.0, 0.5, 0.0), 'vPSRaw');
  const vNormalView = varying(vec3(0.0, 1.0, 0.0), 'vPSNormView');
  const vViewPos = varying(vec3(0.0), 'vPSViewPos');
  const vJitter = varying(float(0.0), 'vPSJitter');

  const vertexNode = Fn(() => {
    const dir = normalize(aCenterDir);
    const seedShift = uSeedLow.mul(0.017);
    const np = dir.mul(3.1).add(vec3(seedShift, seedShift.negate().mul(0.5), seedShift.mul(0.7)));
    const fElev = clamp(noise3(np).mul(0.62).add(noise3(np.mul(2.3)).mul(0.38)), 0.0, 1.0);
    const fTemp = float(288.0).sub(abs(dir.y).mul(52.0));
    const fMoist = clamp(noise3(np.mul(1.8).add(vec3(7.1, -3.2, 2.5))), 0.0, 1.0);
    const raw = vec4(fElev, fTemp, fMoist, 0.0).toVar();

    if (atlasTexture) {
      If(uHasAtlas.greaterThan(0.5), () => {
        raw.assign(loadCubeAtlasSample(atlasTexture, dir, uLayers0, uLayers1));
      });
    }

    const elev = clamp(raw.x, 0.0, 1.0);
    const hasOcean = uHasLiquid.mul(step(0.001, uSeaLevel));
    const altNorm = max(float(0.0), elev.sub(uSeaLevel).div(max(float(0.01), float(1.0).sub(uSeaLevel)))).mul(hasOcean).add(elev.mul(float(1.0).sub(hasOcean)));
    // Real 3D radial relief displacement along continents, mountain ranges, and limb silhouettes!
    const reliefR = uRadius.mul(float(1.0).add(altNorm.mul(0.024)));
    const centerLocal = dir.mul(reliefR);

    // Cull back-hemisphere surfels cleanly in view space to double throughput.
    const mvCenter = modelViewMatrix.mul(vec4(centerLocal, 1.0));
    const mvOrigin = modelViewMatrix.mul(vec4(0.0, 0.0, 0.0, 1.0));
    const nView = normalize(mvCenter.xyz.sub(mvOrigin.xyz));
    const toCam = normalize(mvOrigin.xyz.negate());
    // Keep generous back-limb margin so horizon silhouette stays smooth & round.
    const frontMask = step(float(-0.42), dot(nView, toCam));

    // Build orthonormal tangent basis (T, B) strictly on the sphere surface for 2DGS orientation.
    const upRef = mix(vec3(0.0, 1.0, 0.0), vec3(1.0, 0.0, 0.0), step(float(0.85), abs(dir.y)));
    const T0 = normalize(cross(upRef, dir));
    const B0 = normalize(cross(dir, T0));
    const ang = aSurfelMeta.z;
    const ca = cos(ang);
    const sa = sin(ang);
    const T = T0.mul(ca).add(B0.mul(sa));
    const B = B0.mul(ca).sub(T0.mul(sa));

    const rad = aSurfelMeta.x.mul(uRadius).mul(clamp(uSizeScale, 0.5, 1.8)).mul(frontMask);
    const aspect = aSurfelMeta.y;
    const q = positionLocal.xy;
    const localPos = centerLocal.add(T.mul(q.x.mul(rad).mul(aspect))).add(B.mul(q.y.mul(rad)));
    const outMv = modelViewMatrix.mul(vec4(localPos, 1.0));

    vQuad.assign(q);
    vRaw.assign(raw);
    vNormalView.assign(nView);
    vViewPos.assign(outMv.xyz);
    vJitter.assign(aSurfelMeta.w);

    return cameraProjectionMatrix.mul(outMv);
  })();

  const colorNode = Fn(() => {
    const r2 = dot(vQuad, vQuad);
    const gauss = exp(r2.mul(-1.9)).mul(step(r2, float(1.0)));

    const elev = clamp(vRaw.x, 0.0, 1.0);
    const tempK = vRaw.y;
    const moist = clamp(vRaw.z, 0.0, 1.0);
    const hasOcean = uHasLiquid.mul(step(0.001, uSeaLevel));
    const isOcean = hasOcean.mul(smoothstep(uSeaLevel.add(0.008), uSeaLevel.sub(0.008), elev));
    const depthNorm = clamp(uSeaLevel.sub(elev).div(max(float(0.01), uSeaLevel)), 0.0, 1.0);
    const altNorm = clamp(elev.sub(uSeaLevel).div(max(float(0.01), float(1.0).sub(uSeaLevel))), 0.0, 1.0);

    const hasFreeze = step(1.0, uFreezingK).mul(float(1.0).sub(uIsMolten));
    const seaIce = smoothstep(uFreezingK.add(2.0), uFreezingK.sub(12.0), tempK).mul(hasFreeze).mul(isOcean);
    const landSnow = smoothstep(uFreezingK.add(4.0), uFreezingK.sub(18.0), tempK).mul(hasFreeze).mul(float(1.0).sub(isOcean));
    const forest = smoothstep(0.36, 0.56, moist).mul(float(1.0).sub(smoothstep(0.38, 0.72, altNorm))).mul(uHasBiosphere);

    const oceanCol = mix(vec3(uOceanShallow), vec3(uOceanDeep), smoothstep(0.0, 0.65, depthNorm));
    const landCol = mix(vec3(uLandLow), vec3(uLandHigh), smoothstep(0.18, 0.72, altNorm)).toVar();
    landCol.assign(mix(landCol, vec3(uFlora), forest.mul(0.88)));
    landCol.assign(mix(landCol, vec3(uIce), landSnow.mul(0.95)));
    const surfCol = mix(landCol, mix(oceanCol, vec3(uIce), seaIce), isOcean);
    const jittered = surfCol.mul(float(0.97).add(vJitter.mul(0.06)));

    const N = normalize(vNormalView);
    const V = normalize(vViewPos.negate());
    const L = normalize(cameraViewMatrix.mul(vec4(normalize(uLightDir), 0.0)).xyz);
    const ndl = max(float(0.0), dot(N, L));
    const H = normalize(L.add(V));
    const spec = isOcean.mul(float(1.0).sub(seaIce)).mul(pow(max(float(0.0), dot(N, H)), 32.0)).mul(0.65).mul(ndl);
    const rim = pow(float(1.0).sub(max(float(0.0), dot(N, V))), 3.4).mul(uAtmoOpacity).mul(0.55).mul(smoothstep(-0.2, 0.45, dot(N, L)));
    const starTint = mix(vec3(1.0), vec3(uStarColor), 0.30);

    const lit = jittered.mul(float(0.04).add(ndl.mul(1.24))).mul(starTint).add(vec3(spec)).add(vec3(uAtmo).mul(rim));
    return vec4(lit, gauss);
  })();

  return { vertexNode, colorNode };
}

export function createTSLVolumetricPlanetSplats(
  opts: TSLVolumetricPlanetSplatsOptions = {}
): TSLVolumetricPlanetSplatsHandle {
  const atlasTexture = opts.atlasTexture ?? null;
  let cached = atlasTexture ? atlasSurfCache.get(atlasTexture) : fallbackSurfCache;
  if (!cached) {
    cached = createPlanetSplatNodes(atlasTexture);
    if (atlasTexture) atlasSurfCache.set(atlasTexture, cached);
    else fallbackSurfCache = cached;
  }

  const material = new MeshBasicNodeMaterial({
    transparent: false,
    depthWrite: true,
    alphaTest: 0.16,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const ud = material.userData;
  const f = opts.faceLayers ?? [0, 1, 2, 3, 4, 5];
  const pal = opts.palette;
  ud.layers0 = new THREE.Vector4(f[0], f[1], f[2], f[3]);
  ud.layers1 = new THREE.Vector4(f[4], f[5], 0, 0);
  ud.hasAtlas = opts.hasAtlas !== undefined ? (opts.hasAtlas ? 1.0 : 0.0) : atlasTexture ? 1.0 : 0.0;
  ud.lightDir = (opts.lightDir ?? new THREE.Vector3(24, 10, 14)).clone();
  ud.starColor = new THREE.Color(opts.starColorHex ?? pal?.starColorHex ?? '#fff4e6');
  ud.oceanDeep = new THREE.Color(pal?.oceanDeepHex ?? '#072452');
  ud.oceanShallow = new THREE.Color(pal?.oceanShallowHex ?? '#1d7db8');
  ud.landLow = new THREE.Color(pal?.landLowHex ?? '#8a7154');
  ud.landHigh = new THREE.Color(pal?.landHighHex ?? '#5a504d');
  ud.flora = new THREE.Color(pal?.floraHex ?? '#2f6e3c');
  ud.ice = new THREE.Color(pal?.iceHex ?? '#dce9f7');
  ud.atmo = new THREE.Color(pal?.atmoHex ?? '#60a5fa');
  ud.atmoOpacity = pal?.atmosphereOpacity ?? 0.35;
  ud.seaLevel = opts.params?.seaLevel ?? 0.48;
  ud.freezingK = pal?.freezingPointK ?? 273.15;
  ud.hasBiosphere = pal?.hasBiosphere ? 1.0 : 0.0;
  ud.hasLiquid = pal?.hasLiquid ? 1.0 : 0.0;
  ud.isMolten = pal?.isMolten ? 1.0 : 0.0;
  ud.radius = opts.radius ?? 1.0;
  ud.sizeScale = opts.sizeScale ?? 1.0;
  ud.seedLow = opts.params ? opts.params.planetSeed & 0xffff : 42;

  material.vertexNode = cached.vertexNode as MeshBasicNodeMaterial['vertexNode'];
  material.colorNode = cached.colorNode as MeshBasicNodeMaterial['colorNode'];

  const capacity = Math.min(GLOBE_SURFACE_MAX_CAPACITY, Math.max(10_000, Math.floor(opts.capacity ?? GLOBE_SURFACE_MAX_CAPACITY)));
  const geometry = buildSurfaceSplatGeo(capacity, opts.seed ?? 1337);
  if (opts.count !== undefined) {
    geometry.instanceCount = Math.min(capacity, Math.max(0, Math.floor(opts.count)));
  }

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'volumetric-planet-surface-splats';
  mesh.frustumCulled = false;
  mesh.renderOrder = 0;
  mesh.raycast = () => null;

  const applyPalette = (p: PlanetParams, pl: PlanetVisualPalette) => {
    (ud.oceanDeep as THREE.Color).set(pl.oceanDeepHex);
    (ud.oceanShallow as THREE.Color).set(pl.oceanShallowHex);
    (ud.landLow as THREE.Color).set(pl.landLowHex);
    (ud.landHigh as THREE.Color).set(pl.landHighHex);
    (ud.flora as THREE.Color).set(pl.floraHex);
    (ud.ice as THREE.Color).set(pl.iceHex);
    (ud.atmo as THREE.Color).set(pl.atmoHex);
    (ud.starColor as THREE.Color).set(pl.starColorHex);
    ud.atmoOpacity = pl.atmosphereOpacity;
    ud.seaLevel = p.seaLevel;
    ud.freezingK = pl.freezingPointK;
    ud.hasBiosphere = pl.hasBiosphere ? 1.0 : 0.0;
    ud.hasLiquid = pl.hasLiquid ? 1.0 : 0.0;
    ud.isMolten = pl.isMolten ? 1.0 : 0.0;
    ud.seedLow = p.planetSeed & 0xffff;
  };

  return {
    mesh,
    material,
    uniforms: {
      lightDir: makePropRef<THREE.Vector3>(ud, 'lightDir'),
      starColor: makePropRef<THREE.Color>(ud, 'starColor'),
      hasAtlas: makePropRef<number>(ud, 'hasAtlas'),
      radius: makePropRef<number>(ud, 'radius'),
      sizeScale: makePropRef<number>(ud, 'sizeScale'),
    },
    applyAtlasLayers(layers, p, pl) {
      (ud.layers0 as THREE.Vector4).set(layers[0], layers[1], layers[2], layers[3]);
      (ud.layers1 as THREE.Vector4).set(layers[4], layers[5], 0, 0);
      applyPalette(p, pl);
      ud.hasAtlas = atlasTexture ? 1.0 : 0.0;
    },
    applyBody: applyPalette,
    setInstanceCount(count: number) {
      geometry.instanceCount = Math.min(capacity, Math.max(0, Math.floor(count)));
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
