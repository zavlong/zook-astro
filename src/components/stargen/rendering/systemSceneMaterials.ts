/**
 * Zook Astro — WebGPU / TSL NodeMaterial Builders for 3D Star System Orrery
 *
 * Pure rendering module (`three/webgpu` + `three/tsl`):
 * Replaces all GLSL ShaderMaterials in `SystemScene3D.tsx` with native WGSL/TSL
 * NodeMaterials, including true OpenGL tangent-space planet & moon normal maps!
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  cos,
  cross,
  dot,
  exp,
  float,
  max,
  min,
  mix,
  normalView,
  normalWorld,
  positionLocal,
  positionViewDirection,
  positionWorld,
  pow,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import { tslFbm3 } from '../../../core/rendering/tslNoise';
import {
  DUMMY_ALBEDO_TEXTURE,
  DUMMY_DATA_TEXTURE,
  DUMMY_NORMAL_TEXTURE,
  type OrreryBodyTexturePack,
} from './orreryPlanetTextures';

export interface PlanetNodeUniforms {
  uAlbedoTex: { value: THREE.Texture };
  uDataTex: { value: THREE.Texture };
  uNormalTex: { value: THREE.Texture };
  uHasTexture: { value: number };
  uNormalStrength: { value: number };
  uLightDir: { value: THREE.Vector3 };
  uLightColor: { value: THREE.Color };
  uTime: { value: number };
  uColonyIntensity: { value: number };
  uCityColor: { value: THREE.Color };
}

export interface PlanetNodeMaterialHandle {
  material: MeshBasicNodeMaterial;
  uniforms: PlanetNodeUniforms;
  setTexturePack: (pack: OrreryBodyTexturePack, bumpScale: number) => void;
  setAlbedoMap: (tex: THREE.Texture) => void;
  dispose: () => void;
}

export function createStarNodeMaterial(colorHex: string) {
  const uColor = uniform(new THREE.Color(colorHex));
  const uTime = uniform(0);

  const p = positionLocal.normalize();
  const n1 = tslFbm3(p.mul(4.2).add(vec3(uTime.mul(0.16), uTime.mul(-0.11), uTime.mul(0.09))), 4);
  const n2 = tslFbm3(p.mul(8.5).sub(vec3(uTime.mul(0.12), uTime.mul(0.18), 0.0)).add(n1.mul(0.9)), 4);
  const plasma = n1.mul(0.58).add(n2.mul(0.42));
  const ndv = max(1e-4, dot(normalView.normalize(), positionViewDirection.normalize()));
  const limb = pow(ndv, 0.42);
  const coreCol = mix(uColor.mul(0.55), mix(uColor, vec3(1.0), 0.72), smoothstep(0.28, 0.78, plasma));
  const finalCol = coreCol.mul(limb.mul(0.85).add(0.72)).add(uColor.mul(pow(max(1e-4, float(1.0).sub(ndv)), 3.0).mul(0.75)));

  const mat = new MeshBasicNodeMaterial();
  mat.colorNode = finalCol;
  return { mat, uTime, dispose: () => mat.dispose() };
}

export function createBrownDwarfNodeMaterial(params: {
  colorHex: string;
  beltHex: string;
  deepBeltHex: string;
  coreHex: string;
  limbHex: string;
  seed: number;
}) {
  const uColor = uniform(new THREE.Color(params.colorHex));
  const uBeltColor = uniform(new THREE.Color(params.beltHex));
  const uDeepBeltColor = uniform(new THREE.Color(params.deepBeltHex));
  const uCoreColor = uniform(new THREE.Color(params.coreHex));
  const uLimbColor = uniform(new THREE.Color(params.limbHex));
  const uSeed = uniform(params.seed);
  const uTime = uniform(0);

  const p = positionLocal.normalize();
  const rotAng = uTime.mul(float(0.14).sub(p.y.mul(p.y).mul(0.05)));
  const ca = cos(rotAng);
  const sa = sin(rotAng);
  const rp = vec3(p.x.mul(ca).sub(p.z.mul(sa)), p.y, p.x.mul(sa).add(p.z.mul(ca)));

  const warp1 = tslFbm3(vec3(rp.x.mul(2.6).add(uSeed), rp.y.mul(6.8), rp.z.mul(2.6).add(uSeed.mul(0.37))), 4).sub(0.5).mul(0.38);
  const warp2 = tslFbm3(vec3(rp.x.mul(6.0).sub(uSeed.mul(0.5)), rp.y.mul(14.0), rp.z.mul(6.0).add(warp1.mul(2.2))), 3).sub(0.5).mul(0.14);
  const lat = rp.y.mul(14.5).add(warp1.mul(6.2)).add(warp2.mul(4.0)).add(uSeed);
  const bandMix = clamp(cos(lat).mul(0.5).add(0.5).mul(0.72).add(sin(lat.mul(2.25).add(warp1.mul(3.8))).mul(0.5).add(0.5).mul(0.28)), 0.0, 1.0);

  const colLow = mix(uDeepBeltColor, uBeltColor, clamp(bandMix.div(0.45), 0.0, 1.0));
  const colHigh = mix(uBeltColor, uColor, clamp(bandMix.sub(0.45).div(0.55), 0.0, 1.0));
  const baseBand = mix(colLow, colHigh, step(float(0.45), bandMix));

  const vortex = tslFbm3(vec3(rp.x.mul(4.2).add(warp1.mul(1.6)), rp.y.mul(9.5), rp.z.mul(4.2).add(uSeed)), 4);
  const riftMask = smoothstep(0.66, 0.86, vortex).mul(float(1.0).sub(smoothstep(0.68, 0.94, abs(rp.y))));
  const crest = pow(max(1e-4, bandMix.sub(0.55).div(0.45)), 1.55);
  const withRifts = mix(baseBand, uCoreColor, clamp(riftMask.mul(0.62).add(crest.mul(0.28)), 0.0, 0.78));
  const polar = smoothstep(0.62, 0.96, abs(rp.y).add(warp2.mul(0.5)));
  const col = mix(withRifts, uDeepBeltColor.mul(0.85), polar.mul(0.52));

  const ndv = max(1e-4, dot(normalView.normalize(), positionViewDirection.normalize()));
  const limbDark = pow(ndv, 0.58).mul(0.74).add(0.34);

  const mat = new MeshBasicNodeMaterial();
  mat.colorNode = col.mul(limbDark).add(uLimbColor.mul(pow(max(1e-4, float(1.0).sub(ndv)), 3.2).mul(0.24)));
  return { mat, uTime, dispose: () => mat.dispose() };
}

export function createStarCoronaNodeMaterial(colorHex: string, intensity: number) {
  const uColor = uniform(new THREE.Color(colorHex));
  const uIntensity = uniform(intensity);
  const ndv = max(1e-4, dot(normalView.normalize().negate(), positionViewDirection.normalize()));
  const glow = pow(ndv, 3.0).mul(0.48).add(pow(ndv, 7.5).mul(0.72)).mul(uIntensity);
  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
  });
  mat.colorNode = mix(uColor, vec3(1.0, 0.96, 0.88), pow(ndv, 6.0).mul(0.45));
  mat.opacityNode = clamp(glow, 0.0, 0.95);
  return mat;
}

export function createAtmoNodeMaterial(colorHex: string, opacity: number, lightColorHex: string) {
  const uColor = uniform(new THREE.Color(colorHex));
  const uOpacity = uniform(opacity);
  const uLightDir = uniform(new THREE.Vector3(1, 0.2, 0));
  const uLightColor = uniform(new THREE.Color(lightColorHex));

  const ndv = max(0.0, dot(normalView.normalize().negate(), positionViewDirection.normalize()));
  const t = clamp(ndv.div(0.42), 1e-4, 1.0);
  const glow = pow(t, 3.4);
  const daySide = smoothstep(-0.25, 0.55, dot(normalWorld.normalize(), uLightDir.normalize()));
  const sunTint = mix(vec3(1.0), uLightColor, 0.72);

  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
  });
  mat.colorNode = mix(uColor, vec3(0.95, 0.98, 1.0), pow(t, 4.0).mul(0.22)).mul(sunTint);
  mat.opacityNode = clamp(glow.mul(uOpacity).mul(0.52).mul(daySide.mul(0.94).add(0.06)), 0.0, 0.48);
  return { mat, uLightDir };
}

export function createRingNodeMaterial(params: {
  colorHex: string;
  lightColorHex: string;
  opacity: number;
  innerR: number;
  outerR: number;
}) {
  const uColor = uniform(new THREE.Color(params.colorHex));
  const uLightColor = uniform(new THREE.Color(params.lightColorHex));
  const uOpacity = uniform(params.opacity);
  const rMin = params.innerR / Math.max(0.01, params.outerR);

  const r = uv().sub(vec2(0.5)).length().mul(2.0);
  const t = r.sub(rMin).div(Math.max(0.01, 1.0 - rMin));
  const inBand = step(float(0.0), t).mul(step(t, float(1.0)));
  const bands = sin(t.mul(48.0)).mul(cos(t.mul(19.0))).mul(0.45).add(0.55);
  const casDist = t.sub(0.58).mul(28.0);
  const cassini = float(1.0).sub(exp(casDist.mul(casDist).negate()).mul(0.85));
  const fade = smoothstep(0.0, 0.08, t).mul(smoothstep(1.0, 0.88, t));
  const sunTint = mix(vec3(1.0), uLightColor, 0.82);

  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  mat.colorNode = uColor.mul(sunTint).mul(bands.mul(0.25).add(0.85));
  mat.opacityNode = inBand.mul(bands).mul(cassini).mul(fade).mul(uOpacity);
  return mat;
}

export function createPlanetNodeMaterial(params: {
  baseColorHex: string;
  secondColorHex: string;
  oceanColorHex: string;
  iceCapColorHex: string;
  cloudColorHex: string;
  cloudOpacity: number;
  atmoColorHex: string;
  atmoOpacity: number;
  lightColorHex: string;
  oceanCoverage: number;
  isIcyWorld: boolean;
  isIceGiant: boolean;
  isSupercritical: boolean;
  gasFrac: number;
  iceFrac: number;
  hasOcean: boolean;
  hasLava: boolean;
  hasClouds: boolean;
  seed: number;
  effectiveTiltDeg: number;
}): PlanetNodeMaterialHandle {
  const uHasTexture = uniform(0.0);
  const uNormalStrength = uniform(0.0);
  const uLightDir = uniform(new THREE.Vector3(1, 0.2, 0));
  const uLightColor = uniform(new THREE.Color(params.lightColorHex));
  const uTime = uniform(0);
  const uColonyIntensity = uniform(0.0);
  const uCityColor = uniform(new THREE.Color('#ffbe5c'));

  const uBaseColor = uniform(new THREE.Color(params.baseColorHex));
  const uSecondColor = uniform(new THREE.Color(params.secondColorHex));
  const uOceanColor = uniform(new THREE.Color(params.oceanColorHex));
  const uIceCapColor = uniform(new THREE.Color(params.iceCapColorHex));
  const uCloudColor = uniform(new THREE.Color(params.cloudColorHex));
  const uAtmoColor = uniform(new THREE.Color(params.atmoColorHex));
  const uCloudOpacity = uniform(params.cloudOpacity);
  const uAtmoOpacity = uniform(params.atmoOpacity);
  const uOceanCoverage = uniform(params.oceanCoverage);
  const uSeed = uniform(params.seed);
  const uEffectiveTiltDeg = uniform(params.effectiveTiltDeg);

  // Bind 3 distinct texture instances so WebGPU TextureNode never aliases samplers
  // and compiles sRGB -> linear working space conversion on albedoNode from frame 0.
  const albedoNode = texture(DUMMY_ALBEDO_TEXTURE, uv());
  const dataNode = texture(DUMMY_DATA_TEXTURE, uv());
  const normalNode = texture(DUMMY_NORMAL_TEXTURE, uv());

  const p = positionLocal.normalize();
  const Nw = normalWorld.normalize();
  const L = uLightDir.normalize();
  const V = cameraPosition.sub(positionWorld).normalize();
  const H = L.add(V).normalize();

  // Tangent-space normal perturbation from baked OpenGL Sobel normal map
  const up = vec3(0.0, 1.0, 0.0);
  const altUp = vec3(1.0, 0.0, 0.0);
  const T = cross(mix(up, altUp, step(float(0.99), abs(Nw.y))), Nw).normalize();
  const B = cross(Nw, T);
  const nMap = normalNode.xyz.mul(2.0).sub(1.0);
  const Ntex = T.mul(nMap.x.mul(uNormalStrength))
    .add(B.mul(nMap.y.mul(uNormalStrength)))
    .add(Nw.mul(nMap.z))
    .normalize();
  const N = mix(Nw, Ntex, uHasTexture).normalize();
  const ndl = max(0.0, dot(N, L));

  // Procedural fallback surface (before lazy texture pack finishes baking)
  let procAlbedo;
  let procSpec = float(0.0);
  let procEmissive = vec3(0.0);

  if (params.isIceGiant) {
    const sw = tslFbm3(vec3(p.x.mul(2.2).add(uTime.mul(0.02)), p.y.mul(3.0), p.z.mul(2.2).add(uSeed)), 3);
    const broadBand = sin(p.y.mul(5.2).add(sw.mul(0.45)).add(uSeed)).mul(0.5).add(0.5);
    const bm = broadBand.mul(0.23).add(0.42);
    const hood = smoothstep(0.48, 0.94, abs(p.y)).mul(0.22);
    procAlbedo = mix(mix(uSecondColor, uBaseColor, bm), uCloudColor, hood);
  } else if (params.gasFrac > 0.08 || params.isSupercritical) {
    const warp = tslFbm3(vec3(p.x.mul(2.4).add(uSeed), p.y.mul(6.2), p.z.mul(2.4).add(uTime.mul(0.04))), 3).sub(0.5).mul(0.32);
    const band = cos(p.y.mul(13.0).add(warp.mul(6.0)).add(uSeed)).mul(0.5).add(0.5);
    procAlbedo = mix(uSecondColor, uBaseColor, band);
  } else if (params.hasLava) {
    const crust = tslFbm3(p.mul(4.8).add(vec3(uSeed)), 4);
    const crack = smoothstep(float(0.56), float(0.44).sub(clamp(uOceanCoverage, 0.0, 0.35).mul(0.35)), crust);
    procAlbedo = mix(uBaseColor, uSecondColor, smoothstep(0.35, 0.82, crust).mul(0.45));
    procEmissive = mix(uOceanColor, vec3(1.0, 0.82, 0.34), crack).mul(crack).mul(clamp(uOceanCoverage, 0.0, 1.0).mul(0.85).add(0.95));
  } else {
    const n = tslFbm3(p.mul(3.6).add(vec3(uSeed, uSeed.mul(0.37), 0.0)), 4);
    const det = tslFbm3(p.mul(8.2).sub(vec3(uSeed.mul(0.5))), 3);
    const h = n.mul(0.72).add(det.mul(0.28));
    if (params.hasOcean) {
      const landThresh = clamp(uOceanCoverage, 0.05, 0.96);
      const land = smoothstep(landThresh.sub(0.04), landThresh.add(0.04), h);
      const landCol = mix(uBaseColor, uSecondColor, smoothstep(landThresh, min(float(1.0), landThresh.add(0.28)), h));
      let a = mix(uOceanColor, landCol, land);
      const polarFade = float(1.0).sub(smoothstep(38.0, 54.0, uEffectiveTiltDeg));
      const polarEdge = mix(float(0.62), float(0.86), clamp(uEffectiveTiltDeg.div(45.0), 0.0, 1.0));
      const polarIce = smoothstep(polarEdge, polarEdge.add(0.16), abs(p.y).add(n.sub(0.5).mul(0.18))).mul(polarFade);
      procAlbedo = mix(a, uIceCapColor, polarIce.mul(0.86));
      procSpec = float(1.0).sub(land).mul(pow(max(1e-4, dot(Nw, H)), 28.0)).mul(0.62).mul(ndl);
    } else {
      const a0 = mix(uSecondColor, uBaseColor, smoothstep(0.28, 0.75, h));
      procAlbedo =
        params.isIcyWorld || params.iceFrac > 0.35
          ? mix(a0, uIceCapColor, smoothstep(0.30, 0.76, det.mul(0.24).add(params.isIcyWorld ? 0.68 : params.iceFrac * 0.8)))
          : a0;
    }
    if (params.hasClouds && params.cloudOpacity > 0.05) {
      const cl = tslFbm3(p.mul(4.4).add(vec3(uTime.mul(0.06).add(uSeed), 0.0, uTime.mul(-0.04))), 3);
      procAlbedo = mix(procAlbedo, uCloudColor, smoothstep(0.50, 0.76, cl).mul(clamp(uCloudOpacity.mul(0.65), 0.0, 0.72)));
    }
  }

  // Baked high-resolution texture path (with normal map + ocean spec + lava + Fresnel limb)
  const texCol = albedoNode.rgb;
  const micro = tslFbm3(p.mul(32.0).add(vec3(uSeed)), 3).sub(0.5).mul(0.035).mul(float(1.0).sub(dataNode.g)).mul(step(float(0.001), uNormalStrength));
  const texAlbRaw = clamp(texCol.add(vec3(micro)), 0.0, 1.0);
  const rim = pow(max(1e-4, float(1.0).sub(max(0.0, dot(Nw, V)))), 3.6);
  const dayLimb = smoothstep(-0.2, 0.45, dot(Nw, L));
  const texAlb = mix(
    texAlbRaw,
    mix(uAtmoColor, vec3(0.95, 0.98, 1.0), 0.25),
    rim.mul(dayLimb).mul(clamp(uAtmoOpacity.mul(0.36), 0.0, 0.26))
  );
  const texSpec = dataNode.g.mul(pow(max(1e-4, dot(N, H)), 32.0)).mul(0.55).mul(ndl);
  const texEmissive = max(texCol, vec3(1.0, 0.35, 0.08)).mul(dataNode.b.mul(1.35)).mul(step(float(0.1), dataNode.b));

  const albedo = mix(procAlbedo, texAlb, uHasTexture);
  const spec = mix(procSpec, texSpec, uHasTexture);
  const baseEmissive = mix(procEmissive, texEmissive, uHasTexture);

  // Night-side city lights overlay for colonized worlds & moons
  const nightMask = smoothstep(0.14, -0.18, dot(Nw, L));
  const cityMask = smoothstep(float(0.90).sub(uColonyIntensity.mul(0.76)), 0.99, dataNode.a);
  const coreGlow = pow(max(1e-4, cityMask), 2.2);
  const cityCol = mix(uCityColor, vec3(1.0, 0.97, 0.91), coreGlow.mul(0.62));
  const cityEmissive = cityCol
    .mul(cityMask.mul(0.85).add(coreGlow.mul(0.75)))
    .mul(nightMask)
    .mul(step(float(0.01), uColonyIntensity))
    .mul(uHasTexture);

  const sunLight = mix(vec3(1.0), uLightColor, 0.86);
  const ambLight = mix(vec3(1.0), uLightColor, 0.35).mul(0.018);
  const lit = albedo.mul(ambLight.add(sunLight.mul(ndl.mul(1.06)))).add(sunLight.mul(spec)).add(baseEmissive).add(cityEmissive);

  const material = new MeshBasicNodeMaterial();
  material.colorNode = lit;

  return {
    material,
    uniforms: {
      uAlbedoTex: albedoNode,
      uDataTex: dataNode,
      uNormalTex: normalNode,
      uHasTexture,
      uNormalStrength,
      uLightDir,
      uLightColor,
      uTime,
      uColonyIntensity,
      uCityColor,
    },
    setTexturePack(pack: OrreryBodyTexturePack, bumpScale: number) {
      albedoNode.value = pack.albedoMap;
      dataNode.value = pack.dataMap;
      normalNode.value = pack.normalMap;
      uHasTexture.value = 1.0;
      uNormalStrength.value = pack.hasBump ? Math.min(1.5, bumpScale * 0.48) : 0.0;
    },
    setAlbedoMap(tex: THREE.Texture) {
      albedoNode.value = tex;
    },
    dispose: () => material.dispose(),
  };
}
