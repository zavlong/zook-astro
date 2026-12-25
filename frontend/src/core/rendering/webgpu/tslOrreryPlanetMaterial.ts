/**
 * Zook Astro — TSL Procedural + Lazy-Textured 3D System Orrery Planet Material
 *
 * 1:1 TSL replacement for `SystemScene3D.tsx` `PLANET_FRAG` supporting lazy
 * equirectangular albedo/data bump textures, ocean specular, nightside magma,
 * atmospheric Fresnel rim, procedural gas/ice-giant/supercritical/lava/ocean
 * fallbacks, obliquity-aware ice caps, clouds, and colony city lights.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  uniform,
  texture,
  uv,
  float,
  vec2,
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
  fract,
  normalize,
  positionLocal,
  normalView,
  positionViewDirection,
  cameraViewMatrix,
  modelNormalMatrix,
} from 'three/tsl';
import type UniformNode from 'three/src/nodes/core/UniformNode.js';
import type TextureNode from 'three/src/nodes/accessors/TextureNode.js';
import { tslFbm3D } from './tslNoise';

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
}

export interface TSLOrreryPlanetHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    albedoMap: TextureNode;
    dataMap: TextureNode;
    texelStep: UniformNode<THREE.Vector2>;
    hasTexture: UniformNode<number>;
    bumpScale: UniformNode<number>;
    lightDir: UniformNode<THREE.Vector3>;
    time: UniformNode<number>;
    colonyIntensity: UniformNode<number>;
    cityColor: UniformNode<THREE.Color>;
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

export function createTSLOrreryPlanetMaterial(
  options: TSLOrreryPlanetOptions
): TSLOrreryPlanetHandle {
  const uAlbedoMap = texture(options.albedoMap);
  const uDataMap = texture(options.dataMap);
  const uTexelStep = uniform(options.texelStep?.clone() ?? new THREE.Vector2(1 / 256, 1 / 128));
  const uHasTexture = uniform(options.hasTexture ? 1.0 : 0.0);
  const uBumpScale = uniform(options.bumpScale ?? 0.0);
  const uLightDir = uniform(
    options.lightDir?.clone().normalize() ?? new THREE.Vector3(1, 0, 0)
  );
  const uAtmoColor = uniform(new THREE.Color(options.atmoColorHex || '#60a5fa'));
  const uAtmoOpacity = uniform(options.atmoOpacity ?? 0.0);
  const uBaseColor = uniform(new THREE.Color(options.baseColorHex));
  const uSecondColor = uniform(new THREE.Color(options.secondColorHex));
  const uOceanColor = uniform(new THREE.Color(options.oceanColorHex || '#0b4f8c'));
  const uIceCapColor = uniform(new THREE.Color(options.iceCapColorHex || '#eef6ff'));
  const uCloudColor = uniform(new THREE.Color(options.cloudColorHex || '#ffffff'));
  const uCloudOpacity = uniform(options.cloudOpacity ?? 0.0);
  const uOceanCoverage = uniform(options.oceanCoverage ?? 0.5);
  const uIsIcy = uniform(options.isIcy ? 1.0 : 0.0);
  const uIsIceGiant = uniform(options.isIceGiant ? 1.0 : 0.0);
  const uIsSupercritical = uniform(options.isSupercritical ? 1.0 : 0.0);
  const uGasFrac = uniform(options.gasFrac ?? 0.0);
  const uIceFrac = uniform(options.iceFrac ?? 0.0);
  const uHasOcean = uniform(options.hasOcean ? 1.0 : 0.0);
  const uHasLava = uniform(options.hasLava ? 1.0 : 0.0);
  const uHasClouds = uniform(options.hasClouds ? 1.0 : 0.0);
  const uSeed = uniform(options.seed ?? 0.0);
  const uTime = uniform(0.0);
  const uColonyIntensity = uniform(options.colonyIntensity ?? 0.0);
  const uCityColor = uniform(new THREE.Color(options.cityColorHex || '#ffcf7a'));
  const uEffectiveTiltDeg = uniform(options.effectiveTiltDeg ?? 23.5);

  const material = new MeshBasicNodeMaterial();

  material.colorNode = Fn(() => {
    const p = normalize(positionLocal);
    const geomN = normalize(normalView);
    const N = geomN.toVar();
    const V = normalize(positionViewDirection);
    const L = normalize(cameraViewMatrix.mul(vec4(uLightDir, 0.0)).xyz);

    const localTanRaw = cross(vec3(0.0, 1.0, 0.0), p);
    const localTan = localTanRaw.toVar();
    If(dot(localTanRaw, localTanRaw).lessThan(0.0001), () => {
      localTan.assign(vec3(1.0, 0.0, 0.0));
    });
    const T = normalize(modelNormalMatrix.mul(normalize(localTan)));
    const B = normalize(cross(geomN, T));

    const albedo = vec3(uBaseColor).toVar();
    const spec = float(0.0).toVar();
    const emissive = vec3(0.0, 0.0, 0.0).toVar();
    const ndl = max(float(0.0), dot(N, L)).toVar();

    If(uHasTexture.greaterThan(0.5), () => {
      const texCol = uAlbedoMap.rgb;
      const data = uDataMap.rgb;

      If(uBumpScale.greaterThan(0.001), () => {
        const hC = data.r;
        const hU = uDataMap.sample(vec2(fract(uv().x.add(uTexelStep.x)), uv().y)).r;
        const hV = uDataMap.sample(vec2(uv().x, clamp(uv().y.add(uTexelStep.y), 0.0, 1.0))).r;
        N.assign(
          normalize(
            N.sub(T.mul(hU.sub(hC)).mul(uBumpScale)).sub(B.mul(hV.sub(hC)).mul(uBumpScale))
          )
        );
      });

      ndl.assign(max(float(0.0), dot(N, L)));
      albedo.assign(texCol);

      If(uBumpScale.greaterThan(0.001), () => {
        const micro = tslFbm3D(p.mul(32.0).add(vec3(uSeed)))
          .sub(0.5)
          .mul(0.08)
          .mul(float(1.0).sub(data.g));
        albedo.assign(clamp(albedo.add(vec3(micro)), 0.0, 1.0));
      });

      const H = normalize(L.add(V));
      spec.assign(data.g.mul(pow(max(float(0.0), dot(N, H)), 32.0)).mul(0.55).mul(ndl));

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
      const subtleWarp = tslFbm3D(
        vec3(p.x.mul(2.2).add(uTime.mul(0.02)), p.y.mul(3.0), p.z.mul(2.2).add(uSeed))
      );
      const broadBand = sin(p.y.mul(5.2).add(subtleWarp.mul(0.45)).add(uSeed))
        .mul(0.5)
        .add(0.5);
      albedo.assign(mix(uSecondColor, uBaseColor, float(0.42).add(broadBand.mul(0.23))));
      albedo.assign(mix(albedo, uCloudColor, smoothstep(0.48, 0.94, abs(p.y)).mul(0.22)));
      const cirrusNoise = tslFbm3D(
        vec3(p.x.mul(2.0).sub(uTime.mul(0.05)), p.y.mul(13.0), p.z.mul(2.0).add(uSeed))
      );
      const cirrus = smoothstep(0.72, 0.88, cirrusNoise).mul(
        float(1.0).sub(smoothstep(0.75, 0.95, abs(p.y)))
      );
      albedo.assign(mix(albedo, uCloudColor, cirrus.mul(0.32)));
      const limbHaze = pow(float(1.0).sub(max(float(0.0), dot(N, V))), 2.5).mul(0.24);
      albedo.assign(mix(albedo, mix(uBaseColor, vec3(0.86, 0.96, 1.0), 0.35), limbHaze));
    }).ElseIf(uGasFrac.greaterThanEqual(0.15).or(uIsSupercritical.greaterThan(0.5)), () => {
      const bandWarp = tslFbm3D(p.mul(3.2).add(vec3(uSeed, uTime.mul(0.04), 0.0)));
      const band = sin(p.y.mul(9.5).add(bandWarp.mul(2.1)).add(uSeed)).mul(0.5).add(0.5);
      const storm = smoothstep(
        0.68,
        0.88,
        tslFbm3D(
          vec3(p.x.mul(4.5).sub(uTime.mul(0.06)), p.y.mul(9.0), p.z.mul(4.5).add(uSeed))
        )
      );
      albedo.assign(mix(uBaseColor, uSecondColor, band.mul(0.72).add(storm.mul(0.28))));
      If(uIsSupercritical.greaterThan(0.5), () => {
        const haze = tslFbm3D(p.mul(4.2).add(vec3(uTime.mul(0.05).add(uSeed), 0.0, 0.0)));
        albedo.assign(mix(albedo, uCloudColor, smoothstep(0.45, 0.78, haze).mul(0.42)));
      });
    }).ElseIf(uHasLava.greaterThan(0.5), () => {
      const crust = tslFbm3D(p.mul(4.8).add(vec3(uSeed)));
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
      const n = tslFbm3D(p.mul(3.6).add(vec3(uSeed, uSeed.mul(0.37), 0.0)));
      const detail = tslFbm3D(p.mul(8.2).sub(vec3(uSeed.mul(0.5))));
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
          float(1.0).sub(land).mul(pow(max(float(0.0), dot(N, H)), 28.0)).mul(0.62).mul(ndl)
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
        const cl = tslFbm3D(
          p.mul(4.4).add(vec3(uTime.mul(0.06).add(uSeed), 0.0, uTime.mul(-0.04)))
        );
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
        rawCity.assign(uDataMap.a);
      }).Else(() => {
        const latMask = mix(
          float(1.0).sub(smoothstep(0.66, 0.88, abs(p.y))),
          1.0,
          smoothstep(42.0, 58.0, uEffectiveTiltDeg)
        );
        const region = smoothstep(0.38, 0.72, tslFbm3D(p.mul(3.4).add(vec3(uSeed.add(3.1)))));
        const hubs = pow(
          smoothstep(0.55, 0.82, tslFbm3D(p.mul(11.5).add(vec3(uSeed.sub(2.4))))),
          1.4
        );
        const towns = pow(
          smoothstep(0.66, 0.88, tslFbm3D(p.mul(26.0).add(vec3(uSeed.add(7.1))))),
          1.2
        ).mul(0.55);
        rawCity.assign(hubs.mul(1.1).add(towns).mul(float(0.3).add(region.mul(0.7))).mul(latMask));
      });
      const cityMask = smoothstep(float(0.9).sub(uColonyIntensity.mul(0.76)), 0.99, rawCity);
      const coreGlow = pow(cityMask, 2.2);
      const cityCol = mix(uCityColor, vec3(1.0, 0.97, 0.91), coreGlow.mul(0.62));
      emissive.addAssign(cityCol.mul(cityMask.mul(1.15).add(coreGlow.mul(0.95))).mul(nightMask));
    });

    return albedo.mul(float(0.11).add(ndl.mul(1.15))).add(vec3(spec)).add(emissive);
  })();

  const applyTexturePack = (
    albedo: THREE.Texture,
    data: THREE.Texture,
    width: number,
    height: number,
    bumpScale: number
  ) => {
    uAlbedoMap.value = albedo;
    uDataMap.value = data;
    uTexelStep.value.set(1 / Math.max(1, width), 1 / Math.max(1, height));
    uHasTexture.value = 1.0;
    uBumpScale.value = bumpScale;
  };

  return {
    material,
    uniforms: {
      albedoMap: uAlbedoMap,
      dataMap: uDataMap,
      texelStep: uTexelStep,
      hasTexture: uHasTexture,
      bumpScale: uBumpScale,
      lightDir: uLightDir,
      time: uTime,
      colonyIntensity: uColonyIntensity,
      cityColor: uCityColor,
    },
    applyTexturePack,
    dispose: () => material.dispose(),
  };
}
