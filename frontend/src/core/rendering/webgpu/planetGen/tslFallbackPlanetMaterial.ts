/**
 * Zook Astro — Pure-TSL Fallback Planet Surface Material (WebGL2 + WebGPU Init-Safe)
 *
 * Lightweight `MeshBasicNodeMaterial` using ONLY standard `three/tsl` nodes
 * with seamless 3D lattice noise (zero `sampleSphereNoise`, zero `wgslFn`,
 * zero `storage`, zero `DataArrayTexture`). Renders PURE PLANETARY SURFACE ONLY;
 * clouds live on their own separate elevated 3D sphere layer
 * (`createTSLFallbackCloudLayerMaterial`).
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
  min,
  abs,
  cross,
  length,
  dFdx,
  dFdy,
  fract,
  floor,
  normalize,
  positionLocal,
  positionWorld,
  normalView,
  modelNormalMatrix,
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
    const uAtmo = materialReference('userData.atmo', 'color');
    const uAtmoOpacity = materialReference('userData.atmoOpacity', 'float');
    const uSeaLevel = materialReference('userData.seaLevel', 'float');
    const uHasLiquid = materialReference('userData.hasLiquid', 'float');
    const uHasBiosphere = materialReference('userData.hasBiosphere', 'float');
    const uIsMolten = materialReference('userData.isMolten', 'float');
    const uHasColdIce = materialReference('userData.hasColdIce', 'float');
    const uIceCapThreshold = materialReference('userData.iceCapThreshold', 'float');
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
    // 6-octave domain-warped FBM + ridged mountain chain for crisp continents, ridges, and coasts
    const warp = vec3(
      noise3(p.mul(2.1).add(seedOff.mul(0.7))).sub(0.5),
      noise3(p.mul(2.1).add(seedOff.mul(0.7)).add(vec3(5.2, 1.3, 8.7))).sub(0.5),
      noise3(p.mul(2.1).add(seedOff.mul(0.7)).add(vec3(2.4, 9.1, 3.6))).sub(0.5)
    ).mul(0.32);
    const wp = p.add(warp);
    const n0 = noise3(wp.mul(2.2).add(seedOff));
    const n1 = noise3(wp.mul(4.7).add(seedOff).add(vec3(4.3, 1.7, 9.2)));
    const n2 = noise3(wp.mul(10.1).add(seedOff).add(vec3(11.1, 6.4, 3.5)));
    const n3 = noise3(wp.mul(21.5).add(seedOff).add(vec3(3.7, 13.2, 7.1)));
    const n4 = noise3(wp.mul(45.0).add(seedOff).add(vec3(9.4, 2.8, 15.6)));
    const n5 = noise3(wp.mul(92.0).add(seedOff).add(vec3(6.1, 17.3, 4.9)));

    const ridgeBase = float(1.0).sub(abs(n2.mul(2.0).sub(1.0)));
    const ridgeFine = float(1.0).sub(abs(n3.mul(2.0).sub(1.0)));
    const ridge = ridgeBase.mul(ridgeBase).mul(0.72).add(ridgeFine.mul(ridgeFine).mul(0.28));
    const fbm = n0
      .mul(0.42)
      .add(n1.mul(0.24))
      .add(n2.mul(0.14))
      .add(n3.mul(0.10))
      .add(n4.mul(0.06))
      .add(n5.mul(0.04));
    const elev = clamp(
      fbm.add(ridge.sub(0.32).mul(smoothstep(0.35, 0.85, n0)).mul(0.22)),
      0.0,
      1.0
    ).toVar();

    const hasOceanNow = uHasLiquid.mul(step(0.001, uSeaLevel));
    const oceanMask = float(1.0).sub(smoothstep(uSeaLevel.sub(0.005), uSeaLevel.add(0.005), elev)).mul(hasOceanNow);
    const altNorm = clamp(elev.sub(uSeaLevel).div(max(float(0.05), float(1.0).sub(uSeaLevel))), 0.0, 1.0);
    const depthNorm = clamp(uSeaLevel.sub(elev).div(max(float(0.05), uSeaLevel)), 0.0, 1.0);

    // Pure surface: sharp coasts, coastal shelf, beaches, rock grain, multi-octave flora & jagged polar caps
    const shallowShelf = float(1.0).sub(smoothstep(0.0, 0.22, depthNorm));
    const oceanCol = mix(
      mix(vec3(uOceanShallow), vec3(uOceanDeep), smoothstep(0.02, 0.82, depthNorm)),
      vec3(uOceanShallow).mul(1.16),
      shallowShelf.mul(0.50)
    );
    const rockGrain = n3.mul(0.48).add(n4.mul(0.32)).add(n5.mul(0.20)).sub(0.5).mul(0.26);
    const landCol = mix(vec3(uLandLow), vec3(uLandHigh), smoothstep(0.12, 0.82, altNorm))
      .mul(float(1.0).add(rockGrain))
      .toVar();
    const vegDetail = n1.mul(0.38).add(n2.mul(0.30)).add(n3.mul(0.20)).add(n4.mul(0.12));
    const vegMask = uHasBiosphere
      .mul(smoothstep(0.34, 0.56, vegDetail))
      .mul(float(1.0).sub(smoothstep(0.52, 0.82, altNorm)))
      .mul(float(1.0).sub(smoothstep(0.66, 0.88, p.y.abs())));
    landCol.assign(mix(landCol, vec3(uFlora).mul(float(0.86).add(n4.mul(0.28))), vegMask.mul(0.82)));

    // Sandy beach rim along liquid shorelines
    const beachMask = float(1.0)
      .sub(smoothstep(0.0, 0.055, altNorm))
      .mul(hasOceanNow)
      .mul(float(1.0).sub(uIsMolten));
    landCol.assign(mix(landCol, mix(vec3(uLandLow).mul(1.18), vec3(0.80, 0.74, 0.58), 0.45), beachMask.mul(0.68)));

    const polarEdge = p.y.abs().add(n1.sub(0.5).mul(0.16)).add(n2.sub(0.5).mul(0.08)).add(n3.sub(0.5).mul(0.04));
    const polarIce = smoothstep(uIceCapThreshold, uIceCapThreshold.add(0.18), polarEdge).mul(uHasColdIce);
    const alpineSnow = smoothstep(0.68, 0.92, altNorm.add(n3.sub(0.5).mul(0.14))).mul(uHasColdIce);
    const surfBase = mix(landCol, oceanCol, oceanMask).toVar();
    surfBase.assign(mix(surfBase, vec3(uIce).mul(float(0.92).add(n4.mul(0.12))), max(polarIce, alpineSnow.mul(float(1.0).sub(oceanMask))).mul(0.88)));

    // Turbulent banded gas/ice giant envelope when isNoSurface > 0.5 (no separate cloud blotches)
    const eddy = n1.mul(0.50).add(n2.mul(0.32)).add(n3.mul(0.18)).sub(0.5);
    const bandCoord = p.y.mul(16.0).add(n0.mul(3.4)).add(eddy.mul(2.8));
    const bandT = smoothstep(0.24, 0.76, sin(bandCoord).mul(0.5).add(0.5));
    const fineBelt = smoothstep(0.32, 0.86, sin(p.y.mul(38.0).sub(n0.mul(2.2)).add(eddy.mul(3.6))).mul(0.5).add(0.5));
    const gasCol = mix(vec3(uOceanDeep), vec3(uLandLow), bandT);
    const gasFinal = mix(gasCol, mix(vec3(uOceanShallow), vec3(uLandHigh), 0.5), fineBelt.mul(0.26));
    surfBase.assign(mix(surfBase, gasFinal, uIsNoSurface));

    // Zero-extra-tap screen-space topographic bump mapping on solid land
    const N = geomN.toVar();
    const dHx = dFdx(elev);
    const dHy = dFdy(elev);
    const dPx = dFdx(p);
    const dPy = dFdy(p);
    const landW = float(1.0).sub(oceanMask).mul(float(1.0).sub(uIsNoSurface));
    If(landW.greaterThan(0.01), () => {
      const r1 = cross(dPy, p);
      const r2 = cross(p, dPx);
      const det = dot(dPx, r1);
      If(det.mul(det).greaterThan(1e-12), () => {
        const gain = landW.mul(landW).mul(0.26);
        const rawPert = r1.mul(dHx).add(r2.mul(dHy)).mul(gain.div(det));
        const pLen = length(rawPert);
        const clampedPert = rawPert.mul(min(float(0.45), pLen).div(max(pLen, float(1e-5))));
        const bumpedLocal = normalize(p.sub(clampedPert));
        N.assign(normalize(cameraViewMatrix.mul(vec4(modelNormalMatrix.mul(bumpedLocal), 0.0)).xyz));
      });
    });

    const geomNdl = dot(geomN, L);
    const ndl = max(float(0.0), dot(N, L));
    const dayGate = smoothstep(-0.04, 0.14, geomNdl);
    const H = normalize(L.add(V));
    const oceanSpec = oceanMask
      .mul(float(1.0).sub(uIsMolten))
      .mul(float(1.0).sub(uIsNoSurface))
      .mul(pow(max(float(0.0), dot(N, H)), 36.0))
      .mul(0.55)
      .mul(ndl)
      .mul(dayGate);
    const starTint = mix(vec3(1.0), vec3(uStarColor), 0.30);

    // Molten magma seas + crisp glowing volcanic crust fissures
    const lavaCrack = smoothstep(0.72, 0.92, ridge).mul(float(1.0).sub(oceanMask));
    const magmaGlow = mix(vec3(uOceanShallow), vec3(uOceanDeep), depthNorm)
      .mul(oceanMask)
      .add(vec3(1.0, 0.42, 0.08).mul(lavaCrack).mul(0.85))
      .mul(uIsMolten)
      .mul(float(1.0).sub(uIsNoSurface))
      .mul(0.95);
    const rim = pow(float(1.0).sub(max(float(0.0), dot(geomN, V))), 3.2);
    const atmoRim = vec3(uAtmo)
      .mul(rim)
      .mul(uAtmoOpacity)
      .mul(0.65)
      .mul(smoothstep(-0.22, 0.45, geomNdl));

    const outRgb = surfBase
      .mul(float(0.05).add(ndl.mul(1.22)))
      .mul(starTint)
      .add(vec3(oceanSpec))
      .add(magmaGlow)
      .add(atmoRim);

    return vec4(outRgb, clamp(uOpacity, 0.0, 1.0));
  })();

  return sharedFallbackColorNode;
}

function resolveFallbackIceParams(
  params?: PlanetParams,
  pal?: PlanetVisualPalette
): { hasColdIce: number; iceCapThreshold: number } {
  if (pal?.iceCapFrac != null) {
    return {
      hasColdIce: !pal.isMolten && pal.iceCapFrac > 0.001 ? 1.0 : 0.0,
      iceCapThreshold: pal.iceCapFrac >= 0.999 ? -0.35 : 0.92 - pal.iceCapFrac * 1.02,
    };
  }
  const hasColdIce =
    !pal?.isMolten && (pal?.freezingPointK ?? 0) > 1 && (params?.eqTemp ?? 288) < (pal?.freezingPointK ?? 273) + 55
      ? 1.0
      : 0.0;
  return { hasColdIce, iceCapThreshold: 0.72 };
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
  const initIce = resolveFallbackIceParams(params, pal);
  ud.hasColdIce = initIce.hasColdIce;
  ud.iceCapThreshold = initIce.iceCapThreshold;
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
    const nextIce = resolveFallbackIceParams(nextParams, nextPal);
    ud.hasColdIce = nextIce.hasColdIce;
    ud.iceCapThreshold = nextIce.iceCapThreshold;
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
