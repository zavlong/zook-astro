/**
 * Zook Astro — Pure-TSL Fallback Planet Material (WebGL2 + WebGPU Init-Safe)
 *
 * Lightweight `MeshBasicNodeMaterial` using ONLY standard `three/tsl` nodes
 * (zero `wgslFn`, zero `storage`, zero `DataArrayTexture`). Compiles cleanly
 * to both GLSL (WebGL2 fallback) and WGSL (WebGPU) so planets in Orrery 3D and
 * Surface Globe 3D never vanish while the tile atlas initializes or on WebGL2.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  materialReference,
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
} from 'three/tsl';
import type { PlanetParams } from './planetParams';
import type { PlanetVisualPalette } from './planetParamsBuilder';

export interface TSLFallbackPlanetValueRef<T> {
  value: T;
}

export interface TSLFallbackPlanetOptions {
  params?: PlanetParams;
  palette?: PlanetVisualPalette;
  cloudCoverage?: number;
  lightDir?: THREE.Vector3;
  starColorHex?: string;
  baseColorHex?: string;
  opacity?: number;
  isWorldLight?: boolean;
}

export interface TSLFallbackPlanetHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    lightDir: TSLFallbackPlanetValueRef<THREE.Vector3>;
    cloudCoverage: TSLFallbackPlanetValueRef<number>;
    opacity: TSLFallbackPlanetValueRef<number>;
    starColor: TSLFallbackPlanetValueRef<THREE.Color>;
  };
  applyBody: (params: PlanetParams, palette: PlanetVisualPalette) => void;
  dispose: () => void;
}

function makePropRef<T>(ud: Record<string, unknown>, key: string): TSLFallbackPlanetValueRef<T> {
  return {
    get value(): T {
      return ud[key] as T;
    },
    set value(v: T) {
      ud[key] = v;
    },
  };
}

let sharedFallbackColorNode: ReturnType<ReturnType<typeof Fn>> | null = null;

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

function getSharedFallbackColorNode() {
  if (sharedFallbackColorNode) return sharedFallbackColorNode;

  sharedFallbackColorNode = Fn(() => {
    const uLightDir = materialReference('userData.lightDir', 'vec3');
    const uStarColor = materialReference('userData.starColor', 'color');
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
    const uCloudCoverage = materialReference('userData.cloudCoverage', 'float');
    const uHasLiquid = materialReference('userData.hasLiquid', 'float');
    const uHasBiosphere = materialReference('userData.hasBiosphere', 'float');
    const uIsMolten = materialReference('userData.isMolten', 'float');
    const uHasColdIce = materialReference('userData.hasColdIce', 'float');
    const uIsNoSurface = materialReference('userData.isNoSurface', 'float');
    const uOpacity = materialReference('userData.opacity', 'float');
    const uPlanetSeedF = materialReference('userData.planetSeedF', 'float');
    const uIsWorldLight = materialReference('userData.isWorldLight', 'float');

    const p = normalize(positionLocal).toVar();
    const geomN = normalize(normalView).toVar();
    const V = normalize(positionViewDirection).toVar();
    const L = normalize(cameraViewMatrix.mul(vec4(uLightDir, 0.0)).xyz).toVar();
    If(uIsWorldLight.greaterThan(0.5), () => {
      L.assign(normalize(cameraViewMatrix.mul(vec4(normalize(uLightDir.sub(positionWorld)), 0.0)).xyz));
    });

    const seedOff = vec3(
      sin(uPlanetSeedF.mul(0.37)).mul(11.3),
      cos(uPlanetSeedF.mul(0.53)).mul(7.9),
      sin(uPlanetSeedF.mul(0.71)).mul(13.1)
    );
    const sp = p.mul(2.6).add(seedOff);
    const n0 = noise3(sp);
    const n1 = noise3(sp.mul(2.15).add(vec3(4.3, 1.7, 9.2)));
    const n2 = noise3(sp.mul(4.6).add(vec3(11.1, 6.4, 3.5)));
    const elev = clamp(n0.mul(0.56).add(n1.mul(0.28)).add(n2.mul(0.16)), 0.0, 1.0);

    const hasOceanNow = uHasLiquid.mul(step(0.001, uSeaLevel));
    const oceanMask = float(1.0).sub(smoothstep(uSeaLevel.sub(0.03), uSeaLevel.add(0.03), elev)).mul(hasOceanNow);
    const altNorm = clamp(elev.sub(uSeaLevel).div(max(float(0.05), float(1.0).sub(uSeaLevel))), 0.0, 1.0);
    const depthNorm = clamp(uSeaLevel.sub(elev).div(max(float(0.05), uSeaLevel)), 0.0, 1.0);

    // Continents, mountains, vegetation, and polar caps
    const oceanCol = mix(vec3(uOceanShallow), vec3(uOceanDeep), smoothstep(0.0, 0.85, depthNorm));
    const landCol = mix(vec3(uLandLow), vec3(uLandHigh), smoothstep(0.15, 0.85, altNorm)).toVar();
    const vegMask = uHasBiosphere
      .mul(smoothstep(0.04, 0.25, n1))
      .mul(float(1.0).sub(smoothstep(0.55, 0.88, altNorm)))
      .mul(float(1.0).sub(smoothstep(0.68, 0.90, p.y.abs())));
    landCol.assign(mix(landCol, vec3(uFlora), vegMask.mul(0.75)));

    const polarIce = smoothstep(0.72, 0.94, p.y.abs().add(n1.sub(0.5).mul(0.18)))
      .mul(uHasColdIce);
    const surfBase = mix(landCol, oceanCol, oceanMask).toVar();
    surfBase.assign(mix(surfBase, vec3(uIce), polarIce.mul(0.85)));

    // Banded gas/ice giant envelope when isNoSurface > 0.5
    const bandCoord = p.y.mul(16.0).add(n0.mul(3.4)).add(n1.mul(1.2));
    const bandT = smoothstep(0.18, 0.82, sin(bandCoord).mul(0.5).add(0.5));
    const gasCol = mix(vec3(uOceanDeep), vec3(uLandLow), bandT);
    const gasFinal = mix(gasCol, vec3(uCloud), smoothstep(0.42, 0.88, n1).mul(0.42));
    surfBase.assign(mix(surfBase, gasFinal, uIsNoSurface));

    // Clouds over solid planets
    const cloudN = noise3(p.mul(3.8).add(seedOff.mul(1.37))).mul(0.65).add(n2.mul(0.35));
    const cloudAlpha = smoothstep(float(1.0).sub(uCloudCoverage.mul(0.95)).sub(0.18), float(1.0).sub(uCloudCoverage.mul(0.5)), cloudN)
      .mul(uCloudCoverage)
      .mul(float(1.0).sub(uIsNoSurface));
    const litSurf = mix(surfBase, vec3(uCloud), clamp(cloudAlpha, 0.0, 0.88));

    const geomNdl = dot(geomN, L);
    const ndl = max(float(0.0), geomNdl);
    const starTint = mix(vec3(1.0), vec3(uStarColor), 0.30);

    // Molten magma emissive & Fresnel atmosphere rim
    const magmaGlow = mix(vec3(uOceanShallow), vec3(uOceanDeep), depthNorm)
      .mul(oceanMask)
      .mul(uIsMolten)
      .mul(0.95);
    const rim = pow(float(1.0).sub(max(float(0.0), dot(geomN, V))), 3.2);
    const atmoRim = vec3(uAtmo)
      .mul(rim)
      .mul(uAtmoOpacity)
      .mul(0.65)
      .mul(smoothstep(-0.22, 0.45, geomNdl));

    const outRgb = litSurf
      .mul(float(0.05).add(ndl.mul(1.22)))
      .mul(starTint)
      .add(magmaGlow)
      .add(atmoRim);

    return vec4(outRgb, clamp(uOpacity, 0.0, 1.0));
  })();

  return sharedFallbackColorNode;
}

export function createTSLFallbackPlanetMaterial(
  options: TSLFallbackPlanetOptions
): TSLFallbackPlanetHandle {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: true,
  });
  const ud = material.userData;
  const params = options.params;
  const pal = options.palette;

  ud.lightDir = options.lightDir?.clone() ?? new THREE.Vector3(1, 0.2, 0).normalize();
  ud.starColor = new THREE.Color(options.starColorHex || pal?.starColorHex || '#fff4e6');
  ud.oceanDeep = new THREE.Color(pal?.oceanDeepHex || options.baseColorHex || '#072452');
  ud.oceanShallow = new THREE.Color(pal?.oceanShallowHex || options.baseColorHex || '#1d7db8');
  ud.landLow = new THREE.Color(pal?.landLowHex || options.baseColorHex || '#8a7154');
  ud.landHigh = new THREE.Color(pal?.landHighHex || options.baseColorHex || '#5a504d');
  ud.flora = new THREE.Color(pal?.floraHex || '#2f6e3c');
  ud.ice = new THREE.Color(pal?.iceHex || '#dce9f7');
  ud.cloud = new THREE.Color(pal?.cloudHex || '#f1f5f9');
  ud.atmo = new THREE.Color(pal?.atmoHex || '#60a5fa');
  ud.atmoOpacity = pal?.atmosphereOpacity ?? 0.3;
  ud.seaLevel = params?.seaLevel ?? 0.48;
  ud.cloudCoverage = Math.max(0, Math.min(1, options.cloudCoverage ?? pal?.defaultCloudCoverage ?? 0));
  ud.hasLiquid = pal?.hasLiquid ? 1.0 : 0.0;
  ud.hasBiosphere = pal?.hasBiosphere ? 1.0 : 0.0;
  ud.isMolten = pal?.isMolten ? 1.0 : 0.0;
  ud.hasColdIce =
    !pal?.isMolten && (pal?.freezingPointK ?? 0) > 1 && (params?.eqTemp ?? 288) < (pal?.freezingPointK ?? 273) + 55
      ? 1.0
      : 0.0;
  ud.isNoSurface = pal?.isNoSurface ? 1.0 : 0.0;
  ud.opacity = options.opacity ?? 1.0;
  ud.planetSeedF = ((params?.planetSeed ?? 0) & 0xfff) * 1.0;
  ud.isWorldLight = options.isWorldLight ? 1.0 : 0.0;

  material.colorNode = getSharedFallbackColorNode();

  const applyBody: TSLFallbackPlanetHandle['applyBody'] = (nextParams, nextPal) => {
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
    ud.hasLiquid = nextPal.hasLiquid ? 1.0 : 0.0;
    ud.hasBiosphere = nextPal.hasBiosphere ? 1.0 : 0.0;
    ud.isMolten = nextPal.isMolten ? 1.0 : 0.0;
    ud.hasColdIce =
      !nextPal.isMolten && nextPal.freezingPointK > 1 && nextParams.eqTemp < nextPal.freezingPointK + 55
        ? 1.0
        : 0.0;
    ud.isNoSurface = nextPal.isNoSurface ? 1.0 : 0.0;
    ud.planetSeedF = (nextParams.planetSeed & 0xfff) * 1.0;
  };

  return {
    material,
    uniforms: {
      lightDir: makePropRef<THREE.Vector3>(ud, 'lightDir'),
      cloudCoverage: makePropRef<number>(ud, 'cloudCoverage'),
      opacity: makePropRef<number>(ud, 'opacity'),
      starColor: makePropRef<THREE.Color>(ud, 'starColor'),
    },
    applyBody,
    dispose: () => {
      material.dispose();
    },
  };
}
