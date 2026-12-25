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
import { sampleSphereNoise } from './tslProceduralNoiseTex';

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
  const uCloudOpacity = materialReference('userData.cloudOpacity', 'float');
  const uOceanCoverage = materialReference('userData.oceanCoverage', 'float');
  const uIsIcy = materialReference('userData.isIcy', 'float');
  const uIsIceGiant = materialReference('userData.isIceGiant', 'float');
  const uIsSupercritical = materialReference('userData.isSupercritical', 'float');
  const uGasFrac = materialReference('userData.gasFrac', 'float');
  const uIceFrac = materialReference('userData.iceFrac', 'float');
  const uHasOcean = materialReference('userData.hasOcean', 'float');
  const uHasLava = materialReference('userData.hasLava', 'float');
  const uHasClouds = materialReference('userData.hasClouds', 'float');
  const uSeed = materialReference('userData.seed', 'float');
  const uTime = materialReference('userData.time', 'float');
  const uColonyIntensity = materialReference('userData.colonyIntensity', 'float');
  const uCityColor = materialReference('userData.cityColor', 'color');
  const uEffectiveTiltDeg = materialReference('userData.effectiveTiltDeg', 'float');
  const uOpacity = materialReference('userData.opacity', 'float');
  const uSimplified = materialReference('userData.simplified', 'float');

  // Uniform top-level samples & screen-space derivatives in unit-sphere local space (WGSL Tint-safe)
  const p = normalize(positionLocal);
  const nMacro = sampleSphereNoise(p, float(0.85), uSeed.mul(0.13));
  const nDetail = sampleSphereNoise(p, float(2.1), uSeed.mul(0.29).add(0.41));
  const nFlow = sampleSphereNoise(p, float(1.15), uSeed.mul(0.17).add(uTime.mul(0.015)));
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

  If(uSimplified.greaterThan(0.5), () => {
    // Fast mid-distance (4 px – 12 px cross-fade) lit sphere: flat color blend + Lambertian + minimal limb
    const latBlend = smoothstep(-0.75, 0.75, p.y).mul(0.35).add(0.2);
    albedo.assign(mix(uBaseColor, uSecondColor, latBlend));
    const limb = pow(float(1.0).sub(max(float(0.0), dot(geomN, V))), 3.0)
      .mul(smoothstep(-0.15, 0.5, geomNdl))
      .mul(0.22);
    albedo.assign(mix(albedo, mix(uAtmoColor, vec3(0.95, 0.98, 1.0), 0.25), limb));
  }).Else(() => {
    If(uHasTexture.greaterThan(0.5), () => {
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
  }).ElseIf(uIsIceGiant.greaterThan(0.5), () => {
    const subtleWarp = nFlow.g;
    const broadBand = sin(p.y.mul(5.2).add(subtleWarp.mul(0.45)).add(uSeed))
      .mul(0.5)
      .add(0.5);
    albedo.assign(mix(uSecondColor, uBaseColor, float(0.42).add(broadBand.mul(0.23))));
    albedo.assign(mix(albedo, uCloudColor, smoothstep(0.48, 0.94, abs(p.y)).mul(0.22)));
    const cirrus = smoothstep(0.68, 0.86, subtleWarp).mul(
      float(1.0).sub(smoothstep(0.75, 0.95, abs(p.y)))
    );
    albedo.assign(mix(albedo, uCloudColor, cirrus.mul(0.32)));
    const limbHaze = pow(float(1.0).sub(max(float(0.0), dot(N, V))), 2.5).mul(0.24);
    albedo.assign(mix(albedo, mix(uBaseColor, vec3(0.86, 0.96, 1.0), 0.35), limbHaze));
  }).ElseIf(uGasFrac.greaterThanEqual(0.15).or(uIsSupercritical.greaterThan(0.5)), () => {
    const bandWarp = nFlow.r;
    const band = sin(p.y.mul(9.5).add(bandWarp.mul(2.1)).add(uSeed)).mul(0.5).add(0.5);
    const storm = smoothstep(0.66, 0.86, nDetail.g);
    albedo.assign(mix(uBaseColor, uSecondColor, band.mul(0.72).add(storm.mul(0.28))));
    If(uIsSupercritical.greaterThan(0.5), () => {
      albedo.assign(mix(albedo, uCloudColor, smoothstep(0.45, 0.78, bandWarp).mul(0.42)));
    });
  }).ElseIf(uHasLava.greaterThan(0.5), () => {
    const crust = nMacro.r.mul(0.55).add(nDetail.b.mul(0.45));
    const crack = smoothstep(
      0.56,
      float(0.44).sub(clamp(uOceanCoverage, 0.0, 0.35).mul(0.35)),
      crust
    );
    albedo.assign(mix(uBaseColor, uSecondColor, smoothstep(0.35, 0.82, crust).mul(0.45)));
    emissive.assign(
      mix(uOceanColor, vec3(1.0, 0.82, 0.34), crack)
        .mul(crack)
        .mul(float(0.95).add(clamp(uOceanCoverage, 0.0, 1.0).mul(0.85)))
    );
  }).Else(() => {
    const n = nMacro.r;
    const detail = nDetail.b;
    const h = n.mul(0.72).add(detail.mul(0.28));

    If(uHasOcean.greaterThan(0.5), () => {
      const landThresh = clamp(uOceanCoverage, 0.05, 0.96);
      const land = smoothstep(landThresh.sub(0.04), landThresh.add(0.04), h);
      const landCol = mix(
        uBaseColor,
        uSecondColor,
        smoothstep(landThresh, min(float(1.0), landThresh.add(0.28)), h)
      );
      albedo.assign(mix(uOceanColor, landCol, land));

      const polarFade = float(1.0).sub(smoothstep(38.0, 54.0, uEffectiveTiltDeg));
      const polarEdge = mix(0.62, 0.86, clamp(uEffectiveTiltDeg.div(45.0), 0.0, 1.0));
      const polarIce = smoothstep(
        polarEdge,
        polarEdge.add(0.16),
        abs(p.y).add(n.sub(0.5).mul(0.18))
      ).mul(polarFade);
      const eqStrength = smoothstep(56.0, 78.0, uEffectiveTiltDeg);
      const eqBand = mix(0.1, 0.34, clamp(uEffectiveTiltDeg.sub(56.0).div(34.0), 0.0, 1.0));
      const eqIce = float(1.0)
        .sub(smoothstep(eqBand.mul(0.55), eqBand.add(0.12), abs(p.y).add(n.sub(0.5).mul(0.16))))
        .mul(eqStrength);
      albedo.assign(mix(albedo, uIceCapColor, max(polarIce, eqIce).mul(0.86)));

      const H = normalize(L.add(V));
      spec.assign(
        float(1.0).sub(land).mul(pow(max(float(0.0), dot(N, H)), 28.0)).mul(0.62).mul(ndl).mul(dayGate)
      );
    }).Else(() => {
      albedo.assign(mix(uSecondColor, uBaseColor, smoothstep(0.28, 0.75, h)));
      If(uIsIcy.greaterThan(0.5).or(uIceFrac.greaterThan(0.35)), () => {
        albedo.assign(
          mix(
            albedo,
            uIceCapColor,
            smoothstep(0.3, 0.76, max(uIsIcy.mul(0.68), uIceFrac.mul(0.8)).add(detail.mul(0.24)))
          )
        );
      });
    });

    If(uHasClouds.greaterThan(0.5).and(uCloudOpacity.greaterThan(0.05)), () => {
      const cl = nFlow.g;
      albedo.assign(
        mix(
          albedo,
          uCloudColor,
          smoothstep(0.5, 0.76, cl).mul(clamp(uCloudOpacity.mul(0.65), 0.0, 0.72))
        )
      );
    });
  });

  const nightMask = smoothstep(0.14, -0.18, dot(geomN, L));
  If(uColonyIntensity.greaterThan(0.01).and(nightMask.greaterThan(0.005)), () => {
    const rawCity = float(0.0).toVar();
    If(uHasTexture.greaterThan(0.5), () => {
      rawCity.assign(data.a);
    }).Else(() => {
      const latMask = mix(
        float(1.0).sub(smoothstep(0.66, 0.88, abs(p.y))),
        1.0,
        smoothstep(42.0, 58.0, uEffectiveTiltDeg)
      );
      const region = smoothstep(0.38, 0.72, nMacro.b);
      const hubs = pow(smoothstep(0.56, 0.84, nDetail.a), 1.35);
      rawCity.assign(hubs.mul(1.25).mul(float(0.32).add(region.mul(0.68))).mul(latMask));
    });
    const cityMask = smoothstep(float(0.9).sub(uColonyIntensity.mul(0.76)), 0.99, rawCity);
    const coreGlow = pow(cityMask, 2.2);
    const cityCol = mix(uCityColor, vec3(1.0, 0.97, 0.91), coreGlow.mul(0.62));
    emissive.addAssign(cityCol.mul(cityMask.mul(1.15).add(coreGlow.mul(0.95))).mul(nightMask));
  });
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
