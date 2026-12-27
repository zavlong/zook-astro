/**
 * Zook Astro — Dedicated Separate 3D Cloud Shell Material (WebGPU Atlas + WebGL2 Fallback)
 *
 * Renders planetary clouds on their own elevated sphere (`radius * 1.016`, `depthWrite: false`,
 * transparent) strictly separate from the underlying surface mesh so clouds exhibit real
 * parallax, independent super-rotation/drift, soft terminator warmth, and limb thickness.
 *
 * WebGPU path samples the shared `386×386` `RGBA16F` tile atlas `.a` channel directly.
 * WebGL2 fallback uses seamless 3D lattice noise (zero `sampleSphereNoise` plaid artifacts).
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  attribute,
  materialReference,
  texture,
  uv,
  int,
  float,
  vec3,
  vec4,
  mix,
  clamp,
  smoothstep,
  step,
  pow,
  sin,
  cos,
  acos,
  exp,
  dot,
  max,
  fract,
  floor,
  normalize,
  positionLocal,
  positionWorld,
  normalView,
  positionViewDirection,
  cameraViewMatrix,
  atan,
} from 'three/tsl';
import { TILE_ALLOC_SIZE, TILE_INTERIOR_SIZE } from './tileAtlasAllocator';
import type { PlanetParams } from './planetParams';
import type { PlanetVisualPalette } from './planetParamsBuilder';

export interface TSLCloudValueRef<T> {
  value: T;
}

export interface TSLPlanetCloudLayerHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    lightDir: TSLCloudValueRef<THREE.Vector3>;
    starColor: TSLCloudValueRef<THREE.Color>;
    cloudColor: TSLCloudValueRef<THREE.Color>;
    cloudCoverage: TSLCloudValueRef<number>;
    opacity: TSLCloudValueRef<number>;
    hasAtlas: TSLCloudValueRef<number>;
  };
  applyAtlasLayers?: (
    layers: readonly [number, number, number, number, number, number],
    params: PlanetParams,
    palette: PlanetVisualPalette
  ) => void;
  applyBody?: (params: PlanetParams, palette: PlanetVisualPalette) => void;
  dispose: () => void;
}

export interface TSLAtlasCloudLayerOptions {
  atlasTexture: THREE.DataArrayTexture;
  faceLayers?: readonly [number, number, number, number, number, number];
  palette?: PlanetVisualPalette;
  cloudCoverage?: number;
  lightDir?: THREE.Vector3;
  starColorHex?: string;
  opacity?: number;
  hasAtlas?: boolean;
  isWorldLight?: boolean;
}

export interface TSLFallbackCloudLayerOptions {
  params?: PlanetParams;
  palette?: PlanetVisualPalette;
  cloudCoverage?: number;
  lightDir?: THREE.Vector3;
  starColorHex?: string;
  opacity?: number;
  isWorldLight?: boolean;
}

function makePropRef<T>(ud: Record<string, unknown>, key: string): TSLCloudValueRef<T> {
  return {
    get value(): T {
      return ud[key] as T;
    },
    set value(v: T) {
      ud[key] = v;
    },
  };
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function hash3(p: ReturnType<typeof vec3>) {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453123));
}

function noise3(p: ReturnType<typeof vec3>) {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0)));
  const n000 = hash3(i);
  const n100 = hash3(i.add(vec3(1.0, 0.0, 0.0)));
  const n010 = hash3(i.add(vec3(0.0, 1.0, 0.0)));
  const n110 = hash3(i.add(vec3(1.0, 1.0, 0.0)));
  const n001 = hash3(i.add(vec3(0.0, 0.0, 1.0)));
  const n101 = hash3(i.add(vec3(1.0, 0.0, 1.0)));
  const n011 = hash3(i.add(vec3(0.0, 1.0, 1.0)));
  const n111 = hash3(i.add(vec3(1.0, 1.0, 1.0)));
  const nx00 = mix(n000, n100, u.x);
  const nx10 = mix(n010, n110, u.x);
  const nx01 = mix(n001, n101, u.x);
  const nx11 = mix(n011, n111, u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

const atlasCloudNodeCache = new WeakMap<THREE.DataArrayTexture, ReturnType<ReturnType<typeof Fn>>>();

function getSharedAtlasCloudNode(atlasTexture: THREE.DataArrayTexture) {
  const cached = atlasCloudNodeCache.get(atlasTexture);
  if (cached) return cached;

  const node = Fn(() => {
    const uLayers0 = materialReference('userData.layers0', 'vec4');
    const uLayers1 = materialReference('userData.layers1', 'vec4');
    const uCloudColor = materialReference('userData.cloudColor', 'color');
    const uCloudCoverage = materialReference('userData.cloudCoverage', 'float');
    const uStarColor = materialReference('userData.starColor', 'color');
    const uLightDir = materialReference('userData.lightDir', 'vec3');
    const uOpacity = materialReference('userData.opacity', 'float');
    const uHasAtlas = materialReference('userData.hasAtlas', 'float');
    const uIsWorldLight = materialReference('userData.isWorldLight', 'float');

    const faceId = attribute('aFace', 'float');
    const layerF = uLayers0.x.toVar();
    layerF.assign(mix(layerF, uLayers0.y, step(0.5, faceId)));
    layerF.assign(mix(layerF, uLayers0.z, step(1.5, faceId)));
    layerF.assign(mix(layerF, uLayers0.w, step(2.5, faceId)));
    layerF.assign(mix(layerF, uLayers1.x, step(3.5, faceId)));
    layerF.assign(mix(layerF, uLayers1.y, step(4.5, faceId)));
    const layerIdx = int(layerF.add(0.5));

    const atlasUV = uv().mul(TILE_INTERIOR_SIZE).add(1.0).div(TILE_ALLOC_SIZE);
    const rawCloud = clamp(texture(atlasTexture, atlasUV).depth(layerIdx).a, 0.0, 1.0);

    const geomN = normalize(normalView).toVar();
    const V = normalize(positionViewDirection).toVar();
    const L = normalize(cameraViewMatrix.mul(vec4(uLightDir, 0.0)).xyz).toVar();
    If(uIsWorldLight.greaterThan(0.5), () => {
      L.assign(normalize(cameraViewMatrix.mul(vec4(normalize(uLightDir.sub(positionWorld)), 0.0)).xyz));
    });

    const shroudW = smoothstep(0.88, 0.96, uCloudCoverage);
    const maxAlpha = mix(float(0.95), float(0.995), shroudW);
    const alpha = clamp(rawCloud.mul(uCloudCoverage), 0.0, maxAlpha)
      .mul(clamp(uOpacity, 0.0, 1.0))
      .mul(uHasAtlas);

    const geomNdl = dot(geomN, L);
    const lit = float(0.04).add(smoothstep(-0.14, 0.85, geomNdl).mul(1.18));
    const terminator = smoothstep(-0.18, 0.08, geomNdl).mul(float(1.0).sub(smoothstep(0.05, 0.35, geomNdl)));
    const fresnel = pow(float(1.0).sub(max(float(0.0), dot(geomN, V))), 3.0);

    const shroudTone = mix(vec3(0.76, 0.68, 0.54), vec3(1.08), smoothstep(0.74, 0.98, rawCloud));
    const stormTopTone = vec3(mix(float(0.86), float(1.06), smoothstep(0.30, 0.92, rawCloud)));
    const starTint = mix(vec3(1.0), vec3(uStarColor), 0.28);
    const baseCol = vec3(uCloudColor).mul(mix(stormTopTone, shroudTone, shroudW));
    const rgb = baseCol
      .mul(lit)
      .mul(starTint)
      .add(vec3(1.0, 0.62, 0.36).mul(terminator).mul(0.18).mul(float(1.0).sub(shroudW.mul(0.45))))
      .add(vec3(uCloudColor).mul(fresnel).mul(0.16).mul(smoothstep(-0.1, 0.5, geomNdl)));

    return vec4(rgb, alpha);
  })();

  atlasCloudNodeCache.set(atlasTexture, node);
  return node;
}

export function createTSLAtlasCloudLayerMaterial(
  options: TSLAtlasCloudLayerOptions
): TSLPlanetCloudLayerHandle {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  const ud = material.userData;
  const layers = options.faceLayers ?? [0, 1, 2, 3, 4, 5];
  const pal = options.palette;

  ud.layers0 = new THREE.Vector4(layers[0], layers[1], layers[2], layers[3]);
  ud.layers1 = new THREE.Vector4(layers[4], layers[5], 0, 0);
  ud.cloudColor = new THREE.Color(pal?.cloudHex || '#f1f5f9');
  ud.cloudCoverage = clampNum(options.cloudCoverage ?? pal?.defaultCloudCoverage ?? 0, 0, 1);
  ud.starColor = new THREE.Color(options.starColorHex || pal?.starColorHex || '#fff4e6');
  ud.lightDir = options.lightDir?.clone() ?? new THREE.Vector3(1, 0.2, 0).normalize();
  ud.opacity = options.opacity ?? 1.0;
  ud.hasAtlas = options.hasAtlas ? 1.0 : 0.0;
  ud.isWorldLight = options.isWorldLight ? 1.0 : 0.0;

  material.colorNode = getSharedAtlasCloudNode(options.atlasTexture);

  const applyAtlasLayers: NonNullable<TSLPlanetCloudLayerHandle['applyAtlasLayers']> = (
    nextLayers,
    _nextParams,
    nextPal
  ) => {
    (ud.layers0 as THREE.Vector4).set(nextLayers[0], nextLayers[1], nextLayers[2], nextLayers[3]);
    (ud.layers1 as THREE.Vector4).set(nextLayers[4], nextLayers[5], 0, 0);
    (ud.cloudColor as THREE.Color).set(nextPal.cloudHex);
    (ud.starColor as THREE.Color).set(nextPal.starColorHex);
    ud.hasAtlas = 1.0;
  };

  return {
    material,
    uniforms: {
      lightDir: makePropRef<THREE.Vector3>(ud, 'lightDir'),
      starColor: makePropRef<THREE.Color>(ud, 'starColor'),
      cloudColor: makePropRef<THREE.Color>(ud, 'cloudColor'),
      cloudCoverage: makePropRef<number>(ud, 'cloudCoverage'),
      opacity: makePropRef<number>(ud, 'opacity'),
      hasAtlas: makePropRef<number>(ud, 'hasAtlas'),
    },
    applyAtlasLayers,
    dispose: () => {
      material.dispose();
    },
  };
}

let sharedFallbackCloudNode: ReturnType<ReturnType<typeof Fn>> | null = null;

function getSharedFallbackCloudNode() {
  if (sharedFallbackCloudNode) return sharedFallbackCloudNode;

  sharedFallbackCloudNode = Fn(() => {
    const uCloudColor = materialReference('userData.cloudColor', 'color');
    const uCloudCoverage = materialReference('userData.cloudCoverage', 'float');
    const uStarColor = materialReference('userData.starColor', 'color');
    const uLightDir = materialReference('userData.lightDir', 'vec3');
    const uOpacity = materialReference('userData.opacity', 'float');
    const uPlanetSeedF = materialReference('userData.planetSeedF', 'float');
    const uRotationBands = materialReference('userData.rotationBands', 'float');
    const uIsWorldLight = materialReference('userData.isWorldLight', 'float');

    const p = normalize(positionLocal).toVar();
    const geomN = normalize(normalView).toVar();
    const V = normalize(positionViewDirection).toVar();
    const L = normalize(cameraViewMatrix.mul(vec4(uLightDir, 0.0)).xyz).toVar();
    If(uIsWorldLight.greaterThan(0.5), () => {
      L.assign(normalize(cameraViewMatrix.mul(vec4(normalize(uLightDir.sub(positionWorld)), 0.0)).xyz));
    });

    const seedOff = vec3(
      sin(uPlanetSeedF.mul(0.41)).mul(9.7),
      cos(uPlanetSeedF.mul(0.59)).mul(6.3),
      sin(uPlanetSeedF.mul(0.83)).mul(12.5)
    );

    const shroudW = smoothstep(0.88, 0.96, uCloudCoverage);
    const isLocked = step(uRotationBands, float(0.25));

    // Normal / rotating seamless 5-octave domain-warped wispy clouds
    const cw = vec3(
      noise3(p.mul(2.4).add(seedOff.mul(0.8))).sub(0.5),
      noise3(p.mul(2.4).add(seedOff.mul(0.8)).add(vec3(4.1, 2.3, 7.6))).sub(0.5),
      noise3(p.mul(2.4).add(seedOff.mul(0.8)).add(vec3(1.9, 8.4, 3.2))).sub(0.5)
    ).mul(0.35);
    const cp = p.add(cw);
    const cn0 = noise3(cp.mul(2.8).add(seedOff));
    const cn1 = noise3(cp.mul(6.1).add(seedOff).add(vec3(3.1, 7.2, 2.5)));
    const cn2 = noise3(cp.mul(13.5).add(seedOff).add(vec3(8.3, 1.9, 5.4)));
    const cn3 = noise3(cp.mul(29.0).add(seedOff).add(vec3(12.7, 4.4, 9.8)));
    const cn4 = noise3(cp.mul(62.0).add(seedOff).add(vec3(2.9, 15.1, 6.3)));
    const fbmNorm = cn0.mul(0.38).add(cn1.mul(0.26)).add(cn2.mul(0.18)).add(cn3.mul(0.11)).add(cn4.mul(0.07));
    const latEnv = float(0.76)
      .add(exp(p.y.mul(p.y).div(-0.04)).mul(0.32))
      .sub(exp(p.y.abs().sub(0.38).mul(p.y.abs().sub(0.38)).div(-0.025)).mul(0.24))
      .add(exp(p.y.abs().sub(0.76).mul(p.y.abs().sub(0.76)).div(-0.04)).mul(0.24));
    const normalDensity = smoothstep(0.32, 0.74, fbmNorm.mul(latEnv));

    // Tidally locked substellar super-cyclone around +Z (turbulent eyewall + 4-octave spiral filaments)
    const psi = acos(clamp(p.z, -1.0, 1.0));
    const rNorm = psi.div(1.18);
    const twistA = exp(rNorm.mul(-1.35)).mul(4.4).add(float(1.0).sub(smoothstep(0.0, 1.45, rNorm)).mul(1.2));
    const cT = cos(twistA);
    const sT = sin(twistA);
    const pTwist = vec3(p.x.mul(cT).sub(p.y.mul(sT)), p.x.mul(sT).add(p.y.mul(cT)), p.z);
    const tc0 = noise3(pTwist.mul(3.8).add(seedOff));
    const tc1 = noise3(pTwist.mul(8.4).add(seedOff.mul(1.3)));
    const tc2 = noise3(pTwist.mul(18.5).add(seedOff.mul(1.7)).add(vec3(5.3, 2.7, 9.1)));
    const tc3 = noise3(pTwist.mul(39.0).add(seedOff.mul(2.1)).add(vec3(8.1, 6.2, 1.4)));
    const turb = tc0.mul(0.40).add(tc1.mul(0.28)).add(tc2.mul(0.20)).add(tc3.mul(0.12));
    const theta = atan(pTwist.y, pTwist.x);
    const armWave = sin(theta.mul(3.0).add(tc0.sub(0.5).mul(1.7)).add(tc1.sub(0.5).mul(0.6))).mul(0.5).add(0.5);
    const eyeDip = mix(float(0.38), float(1.0), smoothstep(0.025, 0.11, psi));
    const eyewallBase = exp(psi.sub(0.19).div(0.145).mul(psi.sub(0.19).div(0.145)).negate()).mul(0.68);
    const eyewall = eyewallBase.mul(mix(float(0.50), float(1.28), turb));
    const armMask = smoothstep(0.04, 0.16, psi).mul(smoothstep(1.85, 0.45, psi));
    const arms = turb.mul(mix(float(0.26), float(1.22), armWave)).mul(armMask);
    const dayGate = smoothstep(2.05, 1.25, psi);
    const lockedDensity = smoothstep(0.16, 0.80, eyewall.add(arms.mul(0.95)).mul(eyeDip).mul(dayGate));

    // Venusian / Titan super-rotating global chevron shroud (4-octave sheared streaks)
    const chevAng = p.y.mul(p.y).mul(-2.5).add(sin(p.y.mul(4.5)).mul(0.45));
    const cC = cos(chevAng);
    const sC = sin(chevAng);
    const pChev = vec3(p.x.mul(cC).add(p.z.mul(sC)), p.y, p.z.mul(cC).sub(p.x.mul(sC)));
    const sn0 = noise3(pChev.mul(2.6).add(vec3(0.0, p.y.mul(4.0), 0.0)).add(seedOff));
    const sn1 = noise3(pChev.mul(5.8).add(vec3(sn0.mul(1.1), p.y.mul(4.5), 0.0)).add(seedOff));
    const sn2 = noise3(pChev.mul(13.0).add(vec3(sn1.mul(0.7), p.y.mul(6.0), 2.1)).add(seedOff));
    const sn3 = noise3(pChev.mul(27.0).add(vec3(sn0.mul(0.5), p.y.mul(8.0), 4.7)).add(seedOff));
    const snMix = sn0.mul(0.40).add(sn1.mul(0.28)).add(sn2.mul(0.20)).add(sn3.mul(0.12));
    const zWave = sin(p.y.mul(11.5).add(sn0.sub(0.5).mul(2.4))).mul(0.5).add(0.5);
    const shroudDensity = clamp(float(0.74).add(mix(snMix, zWave, 0.25).mul(0.26)), 0.74, 1.0);

    const rawCloud = mix(mix(normalDensity, lockedDensity, isLocked), shroudDensity, shroudW);
    const maxAlpha = mix(float(0.94), float(0.99), shroudW);
    const alpha = clamp(rawCloud.mul(uCloudCoverage), 0.0, maxAlpha).mul(clamp(uOpacity, 0.0, 1.0));

    const geomNdl = dot(geomN, L);
    const lit = float(0.04).add(smoothstep(-0.14, 0.85, geomNdl).mul(1.18));
    const terminator = smoothstep(-0.18, 0.08, geomNdl).mul(float(1.0).sub(smoothstep(0.05, 0.35, geomNdl)));
    const fresnel = pow(float(1.0).sub(max(float(0.0), dot(geomN, V))), 3.0);

    const shroudTone = mix(vec3(0.76, 0.68, 0.54), vec3(1.08), smoothstep(0.74, 0.98, rawCloud));
    const stormTopTone = vec3(mix(float(0.86), float(1.06), smoothstep(0.30, 0.92, rawCloud)));
    const starTint = mix(vec3(1.0), vec3(uStarColor), 0.28);
    const baseCol = vec3(uCloudColor).mul(mix(stormTopTone, shroudTone, shroudW));
    const rgb = baseCol
      .mul(lit)
      .mul(starTint)
      .add(vec3(1.0, 0.62, 0.36).mul(terminator).mul(0.18).mul(float(1.0).sub(shroudW.mul(0.45))))
      .add(vec3(uCloudColor).mul(fresnel).mul(0.16).mul(smoothstep(-0.1, 0.5, geomNdl)));

    return vec4(rgb, alpha);
  })();

  return sharedFallbackCloudNode;
}

export function createTSLFallbackCloudLayerMaterial(
  options: TSLFallbackCloudLayerOptions
): TSLPlanetCloudLayerHandle {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  const ud = material.userData;
  const params = options.params;
  const pal = options.palette;

  ud.cloudColor = new THREE.Color(pal?.cloudHex || '#f1f5f9');
  ud.cloudCoverage = clampNum(options.cloudCoverage ?? pal?.defaultCloudCoverage ?? 0, 0, 1);
  ud.starColor = new THREE.Color(options.starColorHex || pal?.starColorHex || '#fff4e6');
  ud.lightDir = options.lightDir?.clone() ?? new THREE.Vector3(1, 0.2, 0).normalize();
  ud.opacity = options.opacity ?? 1.0;
  ud.hasAtlas = 1.0;
  ud.planetSeedF = ((params?.planetSeed ?? 0) & 0xfff) * 1.0;
  ud.rotationBands = params?.rotationBands ?? 3.0;
  ud.isWorldLight = options.isWorldLight ? 1.0 : 0.0;

  material.colorNode = getSharedFallbackCloudNode();

  const applyBody: NonNullable<TSLPlanetCloudLayerHandle['applyBody']> = (nextParams, nextPal) => {
    (ud.cloudColor as THREE.Color).set(nextPal.cloudHex);
    (ud.starColor as THREE.Color).set(nextPal.starColorHex);
    ud.planetSeedF = (nextParams.planetSeed & 0xfff) * 1.0;
    ud.rotationBands = nextParams.rotationBands;
  };

  return {
    material,
    uniforms: {
      lightDir: makePropRef<THREE.Vector3>(ud, 'lightDir'),
      starColor: makePropRef<THREE.Color>(ud, 'starColor'),
      cloudColor: makePropRef<THREE.Color>(ud, 'cloudColor'),
      cloudCoverage: makePropRef<number>(ud, 'cloudCoverage'),
      opacity: makePropRef<number>(ud, 'opacity'),
      hasAtlas: makePropRef<number>(ud, 'hasAtlas'),
    },
    applyBody,
    dispose: () => {
      material.dispose();
    },
  };
}
