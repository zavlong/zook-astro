/**
 * Zook Astro — Shared-Pipeline TSL 3D System Orrery Planet Material (WebGPU)
 *
 * Uses a SINGLE module-level `colorNode` wired through `materialReference('userData.<k>', ...)`
 * so all planets and moons across a star system share ONE compiled WGSL RenderPipeline
 * (zero per-body shader compilation stalls). Texture reads and screen-space bump
 * derivatives (`dFdx`/`dFdy`) execute in uniform top-level control flow for strict
 * WGSL Tint compliance.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  materialReference,
  dFdx,
  dFdy,
  float,
  vec3,
  vec4,
  mix,
  clamp,
  smoothstep,
  abs,
  pow,
  sin,
  cos,
  dot,
  cross,
  max,
  min,
  length,
  normalize,
  positionLocal,
  normalView,
  positionViewDirection,
  cameraViewMatrix,
  modelNormalMatrix,
} from 'three/tsl';

export interface TSLOrreryPlanetOptions {
  albedoMap: THREE.Texture;
  dataMap: THREE.Texture;
  baseColorHex: string;
  secondColorHex: string;
  oceanColorHex?: string;
  iceCapColorHex?: string;
  cloudColorHex?: string;
  atmoColorHex?: string;
  atmoOpacity?: number;
  cloudOpacity?: number;
  oceanCoverage?: number;
  isIcy?: boolean;
  isIceGiant?: boolean;
  isSupercritical?: boolean;
  gasFrac?: number;
  iceFrac?: number;
  hasOcean?: boolean;
  hasLava?: boolean;
  hasClouds?: boolean;
  seed?: number;
  colonyIntensity?: number;
  cityColorHex?: string;
  effectiveTiltDeg?: number;
  bumpScale?: number;
  hasTexture?: boolean;
  texelStep?: THREE.Vector2;
  lightDir?: THREE.Vector3;
  opacity?: number;
  simplified?: number | boolean;
}

export interface ValueRef<T> {
  value: T;
}

export interface TSLOrreryPlanetHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    albedoMap: ValueRef<THREE.Texture>;
    dataMap: ValueRef<THREE.Texture>;
    texelStep: ValueRef<THREE.Vector2>;
    hasTexture: ValueRef<number>;
    bumpScale: ValueRef<number>;
    lightDir: ValueRef<THREE.Vector3>;
    time: ValueRef<number>;
    colonyIntensity: ValueRef<number>;
    cityColor: ValueRef<THREE.Color>;
    opacity: ValueRef<number>;
    simplified: ValueRef<number>;
  };
  applyTexturePack: (
    albedo: THREE.Texture,
    data: THREE.Texture,
    width: number,
    height: number,
    bumpScale: number
  ) => void;
  dispose: () => void;
}

function makePropRef<T>(userData: Record<string, unknown>, key: string): ValueRef<T> {
  return {
    get value(): T {
      return userData[key] as T;
    },
    set value(v: T) {
      userData[key] = v;
    },
  };
}

/**
 * Module-level fallback dummy textures with distinct UUIDs and proper color spaces.
 * Used strictly as a guard if a caller accidentally passes the same texture instance
 * for both `albedoMap` and `dataMap` (which Three.js `UniformNode` would otherwise alias).
 */
const FALLBACK_DUMMY_ALBEDO_TEX = (() => {
  const tex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
})();

const FALLBACK_DUMMY_DATA_TEX = (() => {
  const tex = new THREE.DataTexture(new Uint8Array([128, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
})();

/**
 * SINGLE shared WGSL colorNode across ALL Orrery planets & moons.
 * Texture samples and `dFdx`/`dFdy` run unconditionally at top level for WGSL uniformity.
 */
const SHARED_ORRERY_PLANET_COLOR_NODE = Fn(() => {
  const uAlbedoMap = materialReference('userData.albedoMap', 'texture');
  const uDataMap = materialReference('userData.dataMap', 'texture');
  const uTexelStep = materialReference('userData.texelStep', 'vec2');
  const uHasTexture = materialReference('userData.hasTexture', 'float');
  const uBumpScale = materialReference('userData.bumpScale', 'float');
  const uLightDir = materialReference('userData.lightDir', 'vec3');
  const uAtmoColor = materialReference('userData.atmoColor', 'color');
  const uAtmoOpacity = materialReference('userData.atmoOpacity', 'float');
  const uBaseColor = materialReference('userData.baseColor', 'color');
  const uSecondColor = materialReference('userData.secondColor', 'color');
  const uOceanColor = materialReference('userData.oceanColor', 'color');
  const uIceCapColor = materialReference('userData.iceCapColor', 'color');
  const uCloudColor = materialReference('userData.cloudColor', 'color');
  const uOceanCoverage = materialReference('userData.oceanCoverage', 'float');
  const uIsIcy = materialReference('userData.isIcy', 'float');
  const uIsIceGiant = materialReference('userData.isIceGiant', 'float');
  const uIsSupercritical = materialReference('userData.isSupercritical', 'float');
  const uGasFrac = materialReference('userData.gasFrac', 'float');
  const uIceFrac = materialReference('userData.iceFrac', 'float');
  const uHasOcean = materialReference('userData.hasOcean', 'float');
  const uHasLava = materialReference('userData.hasLava', 'float');
  const uSeed = materialReference('userData.seed', 'float');
  const uColonyIntensity = materialReference('userData.colonyIntensity', 'float');
  const uCityColor = materialReference('userData.cityColor', 'color');
  const uOpacity = materialReference('userData.opacity', 'float');
  const uSimplified = materialReference('userData.simplified', 'float');

  // Uniform top-level samples & screen-space derivatives in unit-sphere local space (WGSL Tint-safe)
  const p = normalize(positionLocal);
  const texCol = uAlbedoMap.rgb;
  const data = uDataMap;
  const hSample = data.r;
  const dHx = dFdx(hSample);
  const dHy = dFdy(hSample);
  const dPx = dFdx(p);
  const dPy = dFdy(p);

  const geomN = normalize(normalView);
  const N = geomN.toVar();
  const V = normalize(positionViewDirection);
  const L = normalize(cameraViewMatrix.mul(vec4(uLightDir, 0.0)).xyz);
  const geomNdl = dot(geomN, L);
  const dayGate = smoothstep(-0.04, 0.12, geomNdl);

  const albedo = vec3(uBaseColor).toVar();
  const spec = float(0.0).toVar();
  const emissive = vec3(0.0, 0.0, 0.0).toVar();
  const ndl = max(float(0.0), geomNdl).toVar();

  If(uHasTexture.greaterThan(0.5).and(uSimplified.lessThanEqual(0.5)), () => {
    If(uBumpScale.greaterThan(0.001), () => {
      const r1 = cross(dPy, p);
      const r2 = cross(p, dPx);
      const det = dot(dPx, r1);
      const surfGradLocal = r1.mul(dHx).add(r2.mul(dHy));
      const poleFade = float(1.0).sub(smoothstep(0.88, 0.99, abs(p.y)));
      const texelArc = uTexelStep.x.mul(6.2831853);
      const bumpGain = clamp(uBumpScale, 0.0, 4.0).mul(texelArc).mul(0.85).mul(poleFade);
      If(det.mul(det).greaterThan(1e-12), () => {
        const rawPerturb = surfGradLocal.mul(bumpGain.div(det));
        const pertLen = length(rawPerturb);
        const clampedPerturb = rawPerturb.mul(
          min(float(0.55), pertLen).div(max(pertLen, float(1e-5)))
        );
        const bumpedLocalN = normalize(p.sub(clampedPerturb));
        N.assign(
          normalize(cameraViewMatrix.mul(vec4(modelNormalMatrix.mul(bumpedLocalN), 0.0)).xyz)
        );
      });
    });

    ndl.assign(max(float(0.0), dot(N, L)));
    albedo.assign(texCol);

    const H = normalize(L.add(V));
    spec.assign(data.g.mul(pow(max(float(0.0), dot(N, H)), 32.0)).mul(0.55).mul(ndl).mul(dayGate));

    If(data.b.greaterThan(0.1), () => {
      emissive.assign(max(texCol, vec3(1.0, 0.35, 0.08)).mul(data.b).mul(1.35));
    });

    If(uAtmoOpacity.greaterThan(0.01), () => {
      const rim = pow(float(1.0).sub(max(float(0.0), dot(geomN, V))), 3.6);
      const dayLimb = smoothstep(-0.2, 0.45, dot(geomN, L));
      albedo.assign(
        mix(
          albedo,
          mix(uAtmoColor, vec3(0.95, 0.98, 1.0), 0.25),
          rim.mul(dayLimb).mul(clamp(uAtmoOpacity.mul(0.36), 0.0, 0.26))
        )
      );
    });

    const nightMask = smoothstep(0.14, -0.18, geomNdl);
    If(uColonyIntensity.greaterThan(0.01).and(nightMask.greaterThan(0.005)), () => {
      const cityMask = smoothstep(float(0.9).sub(uColonyIntensity.mul(0.76)), 0.99, data.a);
      const coreGlow = pow(cityMask, 2.2);
      const cityCol = mix(uCityColor, vec3(1.0, 0.97, 0.91), coreGlow.mul(0.62));
      emissive.addAssign(cityCol.mul(cityMask.mul(1.15).add(coreGlow.mul(0.95))).mul(nightMask));
    });
  }).Else(() => {
    // Simple planet-class shaded fallback (shared by untextured worlds & 4–12 px cross-fade)
    If(uIsIceGiant.greaterThan(0.5), () => {
      const band = cos(p.y.mul(4.5).add(uSeed)).mul(0.5).add(0.5);
      albedo.assign(mix(uSecondColor, uBaseColor, float(0.35).add(band.mul(0.45))));
      albedo.assign(mix(albedo, uCloudColor, smoothstep(0.55, 0.95, abs(p.y)).mul(0.22)));
    }).ElseIf(uGasFrac.greaterThanEqual(0.15).or(uIsSupercritical.greaterThan(0.5)), () => {
      const bandA = sin(p.y.mul(8.0).add(uSeed)).mul(0.5).add(0.5);
      const bandB = cos(p.y.mul(3.5).sub(uSeed)).mul(0.5).add(0.5);
      albedo.assign(mix(uBaseColor, uSecondColor, bandA.mul(0.68).add(bandB.mul(0.32))));
      If(uIsSupercritical.greaterThan(0.5), () => {
        albedo.assign(mix(albedo, uCloudColor, smoothstep(0.25, 0.85, bandB).mul(0.28)));
      });
    }).ElseIf(uHasLava.greaterThan(0.5), () => {
      const crustBlend = smoothstep(-0.75, 0.75, p.y).mul(0.5).add(0.25);
      albedo.assign(mix(uBaseColor, uSecondColor, crustBlend));
      emissive.assign(
        uOceanColor.mul(float(0.25).add(clamp(uOceanCoverage, 0.0, 1.0).mul(0.55)))
      );
    }).ElseIf(uHasOcean.greaterThan(0.5), () => {
      const oceanWeight = clamp(uOceanCoverage, 0.15, 0.92);
      albedo.assign(mix(uBaseColor, uOceanColor, oceanWeight));
      albedo.assign(mix(albedo, uIceCapColor, smoothstep(0.74, 0.94, abs(p.y)).mul(0.55)));
      const H = normalize(L.add(V));
      spec.assign(
        pow(max(float(0.0), dot(geomN, H)), 24.0).mul(0.28).mul(oceanWeight).mul(ndl).mul(dayGate)
      );
    }).ElseIf(uIsIcy.greaterThan(0.5).or(uIceFrac.greaterThan(0.35)), () => {
      const iceBlend = smoothstep(-0.7, 0.85, p.y).mul(0.45).add(0.25);
      albedo.assign(mix(uBaseColor, uIceCapColor, iceBlend));
    }).Else(() => {
      const latBlend = smoothstep(-0.8, 0.8, p.y).mul(0.35).add(0.2);
      albedo.assign(mix(uBaseColor, uSecondColor, latBlend));
    });

    If(uAtmoOpacity.greaterThan(0.01), () => {
      const rim = pow(float(1.0).sub(max(float(0.0), dot(geomN, V))), 3.2);
      const dayLimb = smoothstep(-0.15, 0.5, geomNdl);
      albedo.assign(
        mix(
          albedo,
          mix(uAtmoColor, vec3(0.95, 0.98, 1.0), 0.25),
          rim.mul(dayLimb).mul(clamp(uAtmoOpacity.mul(0.32), 0.0, 0.24))
        )
      );
    });

    const nightMask = smoothstep(0.14, -0.18, geomNdl);
    If(
      uColonyIntensity
        .greaterThan(0.01)
        .and(uSimplified.lessThanEqual(0.5))
        .and(nightMask.greaterThan(0.005)),
      () => {
        const eqBand = float(1.0).sub(smoothstep(0.45, 0.88, abs(p.y)));
        emissive.addAssign(
          uCityColor.mul(eqBand).mul(uColonyIntensity.mul(0.16)).mul(nightMask)
        );
      }
    );
  });

  const litColor = albedo.mul(float(0.025).add(ndl.mul(1.28))).add(vec3(spec)).add(emissive);
  return vec4(litColor, clamp(uOpacity, 0.0, 1.0));
})();

export function createTSLOrreryPlanetMaterial(
  options: TSLOrreryPlanetOptions
): TSLOrreryPlanetHandle {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: true,
  });
  const ud = material.userData;

  const safeAlbedo = options.albedoMap;
  const safeData =
    options.dataMap === safeAlbedo || options.dataMap.uuid === safeAlbedo.uuid
      ? FALLBACK_DUMMY_DATA_TEX.uuid !== safeAlbedo.uuid
        ? FALLBACK_DUMMY_DATA_TEX
        : FALLBACK_DUMMY_ALBEDO_TEX
      : options.dataMap;

  ud.albedoMap = safeAlbedo;
  ud.dataMap = safeData;
  ud.texelStep = options.texelStep?.clone() ?? new THREE.Vector2(1 / 256, 1 / 128);
  ud.hasTexture = options.hasTexture ? 1.0 : 0.0;
  ud.bumpScale = options.bumpScale ?? 0.0;
  ud.lightDir = options.lightDir?.clone().normalize() ?? new THREE.Vector3(1, 0, 0);
  ud.atmoColor = new THREE.Color(options.atmoColorHex || '#60a5fa');
  ud.atmoOpacity = options.atmoOpacity ?? 0.0;
  ud.baseColor = new THREE.Color(options.baseColorHex);
  ud.secondColor = new THREE.Color(options.secondColorHex);
  ud.oceanColor = new THREE.Color(options.oceanColorHex || '#0b4f8c');
  ud.iceCapColor = new THREE.Color(options.iceCapColorHex || '#eef6ff');
  ud.cloudColor = new THREE.Color(options.cloudColorHex || '#ffffff');
  ud.cloudOpacity = options.cloudOpacity ?? 0.0;
  ud.oceanCoverage = options.oceanCoverage ?? 0.5;
  ud.isIcy = options.isIcy ? 1.0 : 0.0;
  ud.isIceGiant = options.isIceGiant ? 1.0 : 0.0;
  ud.isSupercritical = options.isSupercritical ? 1.0 : 0.0;
  ud.gasFrac = options.gasFrac ?? 0.0;
  ud.iceFrac = options.iceFrac ?? 0.0;
  ud.hasOcean = options.hasOcean ? 1.0 : 0.0;
  ud.hasLava = options.hasLava ? 1.0 : 0.0;
  ud.hasClouds = options.hasClouds ? 1.0 : 0.0;
  ud.seed = options.seed ?? 0.0;
  ud.time = 0.0;
  ud.colonyIntensity = options.colonyIntensity ?? 0.0;
  ud.cityColor = new THREE.Color(options.cityColorHex || '#ffcf7a');
  ud.effectiveTiltDeg = options.effectiveTiltDeg ?? 23.5;
  ud.opacity = options.opacity ?? 1.0;
  ud.simplified =
    typeof options.simplified === 'boolean'
      ? options.simplified
        ? 1.0
        : 0.0
      : (options.simplified ?? 0.0);

  material.colorNode = SHARED_ORRERY_PLANET_COLOR_NODE;

  const applyTexturePack = (
    albedo: THREE.Texture,
    data: THREE.Texture,
    width: number,
    height: number,
    bumpScale: number
  ) => {
    ud.albedoMap = albedo;
    ud.dataMap =
      data === albedo || data.uuid === albedo.uuid
        ? FALLBACK_DUMMY_DATA_TEX.uuid !== albedo.uuid
          ? FALLBACK_DUMMY_DATA_TEX
          : FALLBACK_DUMMY_ALBEDO_TEX
        : data;
    (ud.texelStep as THREE.Vector2).set(1 / Math.max(1, width), 1 / Math.max(1, height));
    ud.hasTexture = 1.0;
    ud.bumpScale = bumpScale;
  };

  return {
    material,
    uniforms: {
      albedoMap: makePropRef<THREE.Texture>(ud, 'albedoMap'),
      dataMap: makePropRef<THREE.Texture>(ud, 'dataMap'),
      texelStep: makePropRef<THREE.Vector2>(ud, 'texelStep'),
      hasTexture: makePropRef<number>(ud, 'hasTexture'),
      bumpScale: makePropRef<number>(ud, 'bumpScale'),
      lightDir: makePropRef<THREE.Vector3>(ud, 'lightDir'),
      time: makePropRef<number>(ud, 'time'),
      colonyIntensity: makePropRef<number>(ud, 'colonyIntensity'),
      cityColor: makePropRef<THREE.Color>(ud, 'cityColor'),
      opacity: makePropRef<number>(ud, 'opacity'),
      simplified: makePropRef<number>(ud, 'simplified'),
    },
    applyTexturePack,
    dispose: () => material.dispose(),
  };
}
