/**
 * Zook Astro — TSL Planetary Surface, Atmosphere, Ring & City Lights Materials
 *
 * Pure TSL replacements for `PlanetShaderMaterial.ts`, `SystemScene3D.tsx`
 * atmosphere/ring shaders, and `VoxelScene3D.tsx` city lights shell.
 * Also re-exports `createTSLOrreryPlanetMaterial` from `tslOrreryPlanetMaterial.ts`.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  Discard,
  uniform,
  materialReference,
  texture,
  uv,
  float,
  vec2,
  vec3,
  vec4,
  mix,
  clamp,
  smoothstep,
  step,
  pow,
  exp,
  sin,
  cos,
  dot,
  length,
  max,
  fract,
  normalize,
  positionWorld,
  normalView,
  normalWorld,
  positionViewDirection,
  cameraPosition,
} from 'three/tsl';
import type UniformNode from 'three/src/nodes/core/UniformNode.js';

export {
  createTSLOrreryPlanetMaterial,
  type TSLOrreryPlanetOptions,
  type TSLOrreryPlanetHandle,
} from './tslOrreryPlanetMaterial';

export interface TSLPlanetMaterialOptions {
  diffuseTexture: THREE.Texture;
  specularTexture?: THREE.Texture;
  nightTexture?: THREE.Texture;
  cloudTexture?: THREE.Texture;
  cloudOpacity?: number;
  cloudSpeed?: number;
  starColorHex: string;
  planetType: string;
  isEngulfed?: boolean;
  sunPosition?: THREE.Vector3;
}

export interface TSLPlanetMaterialHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    sunPosition: UniformNode<THREE.Vector3>;
    starColor: UniformNode<THREE.Color>;
    atmosphereGlow: UniformNode<number>;
    cloudOpacity: UniformNode<number>;
    time: UniformNode<number>;
  };
  updateSunPosition: (pos: THREE.Vector3) => void;
  updateTime: (t: number) => void;
  dispose: () => void;
}

/**
 * Ray-lit equirectangular planet TSL material (1:1 replacement for `PlanetShaderMaterial.ts`):
 * - Exact solar ray terminator with finite-star penumbra
 * - Ocean/ice Blinn-Phong specular glint
 * - Rayleigh / Mie atmospheric limb scattering tinted by planet class
 * - Optional drifting cloud layer + deep-space nocturnal lights / magma
 */
export function createTSLPlanetMaterial(
  options: TSLPlanetMaterialOptions
): TSLPlanetMaterialHandle {
  let typeCode = 0;
  let atmosphereGlow = 0.25;
  if (options.planetType.includes('Lava') || options.planetType.includes('Iron')) {
    typeCode = 2;
    atmosphereGlow = 0.08;
  } else if (options.planetType.includes('Ocean')) {
    typeCode = 1;
    atmosphereGlow = 0.95;
  } else if (
    options.planetType.includes('Gas') ||
    options.planetType.includes('Jovian') ||
    options.planetType.includes('Neptune')
  ) {
    typeCode = 3;
    atmosphereGlow = 0.65;
  } else if (options.planetType.includes('Ice') || options.planetType.includes('Frozen')) {
    typeCode = 4;
    atmosphereGlow = 0.2;
  }

  const uSunPosition = uniform(options.sunPosition?.clone() ?? new THREE.Vector3(0, 0, 0));
  const uStarColor = uniform(new THREE.Color(options.starColorHex || '#ffffff'));
  const uAtmosphereGlow = uniform(atmosphereGlow);
  const uCloudOpacity = uniform(options.cloudOpacity ?? 0.0);
  const uTime = uniform(0.0);
  const cloudSpeed = options.cloudSpeed ?? 0.015;

  const diffuseTex = texture(options.diffuseTexture);
  const specTex = options.specularTexture ? texture(options.specularTexture) : null;
  const nightTex = options.nightTexture ? texture(options.nightTexture) : null;

  const material = new MeshBasicNodeMaterial();

  material.colorNode = Fn(() => {
    if (options.isEngulfed) {
      return vec3(1.0, 0.2, 0.05);
    }

    const N = normalize(normalWorld);
    const V = normalize(cameraPosition.sub(positionWorld));
    const L = normalize(uSunPosition.sub(positionWorld));
    const NdotL = dot(N, L);

    const penumbra = float(0.07);
    const daylight = smoothstep(penumbra.negate(), penumbra, NdotL);
    const diffuse = max(float(0.0), NdotL);

    const baseDiffuse = diffuseTex.rgb.toVar();
    if (options.cloudTexture) {
      const cloudUv = vec2(fract(uv().x.add(uTime.mul(cloudSpeed))), uv().y);
      const cloudSample = texture(options.cloudTexture, cloudUv);
      baseDiffuse.assign(
        mix(baseDiffuse, cloudSample.rgb, clamp(cloudSample.a.mul(uCloudOpacity), 0.0, 0.95))
      );
    }

    const H = normalize(L.add(V));
    const NdotH = max(float(0.0), dot(N, H));
    const specStrength = specTex ? specTex.r : float(0.0);
    const specular = pow(NdotH, 48.0).mul(specStrength).mul(daylight).mul(1.35);

    const NdotV = max(float(0.0), dot(N, V));
    const rim = pow(float(1.0).sub(NdotV), 3.8)
      .mul(max(float(0.0), NdotL.add(0.28)))
      .mul(uAtmosphereGlow);

    const rimColor =
      typeCode === 1
        ? vec3(0.35, 0.8, 1.0)
        : typeCode === 3
          ? vec3(0.95, 0.8, 0.45)
          : baseDiffuse.mul(1.3);

    const nightEmit = nightTex ? nightTex.rgb.mul(1.4) : vec3(0.0, 0.0, 0.0);
    const nightSide = baseDiffuse.mul(0.02).add(nightEmit);
    const daySide = baseDiffuse.mul(diffuse).add(vec3(specular)).mul(uStarColor).mul(1.4);

    return mix(nightSide, daySide, daylight).add(rimColor.mul(rim));
  })();

  return {
    material,
    uniforms: {
      sunPosition: uSunPosition,
      starColor: uStarColor,
      atmosphereGlow: uAtmosphereGlow,
      cloudOpacity: uCloudOpacity,
      time: uTime,
    },
    updateSunPosition: (pos: THREE.Vector3) => {
      uSunPosition.value.copy(pos);
    },
    updateTime: (t: number) => {
      uTime.value = t;
    },
    dispose: () => material.dispose(),
  };
}

const SHARED_PLANET_ATMO_COLOR_NODE = Fn(() => {
  const uColor = materialReference('userData.color', 'color');
  const uOpacity = materialReference('userData.opacity', 'float');
  const uLightDir = materialReference('userData.lightDir', 'vec3');
  const ndv = max(
    float(0.0),
    dot(normalize(normalView).negate(), normalize(positionViewDirection))
  );
  const t = clamp(ndv.div(0.42), 0.0, 1.0);
  const glow = pow(t, 3.4);
  const daySide = smoothstep(-0.25, 0.55, dot(normalize(normalWorld), normalize(uLightDir)));
  const alpha = clamp(
    glow.mul(uOpacity).mul(0.52).mul(float(0.06).add(daySide.mul(0.94))),
    0.0,
    0.48
  );
  const col = mix(uColor, vec3(0.95, 0.98, 1.0), pow(t, 4.0).mul(0.22));
  return vec4(col, alpha);
})();

/**
 * Sunlit Rayleigh atmospheric halo shell (`SystemScene3D` `ATMO_FRAG`).
 * Shares ONE compiled WGSL pipeline across all planetary/lunar atmospheres.
 */
export function createTSLPlanetAtmosphereMaterial(
  colorHex: string,
  opacity: number,
  lightDir = new THREE.Vector3(1, 0, 0)
) {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
  });
  const ud = material.userData;
  ud.color = new THREE.Color(colorHex);
  ud.opacity = opacity;
  ud.lightDir = lightDir.clone().normalize();
  material.colorNode = SHARED_PLANET_ATMO_COLOR_NODE;

  return {
    material,
    uniforms: {
      color: {
        get value() { return ud.color as THREE.Color; },
        set value(v: THREE.Color) { ud.color = v; },
      },
      opacity: {
        get value() { return ud.opacity as number; },
        set value(v: number) { ud.opacity = v; },
      },
      lightDir: {
        get value() { return ud.lightDir as THREE.Vector3; },
        set value(v: THREE.Vector3) { ud.lightDir = v; },
      },
    },
    dispose: () => material.dispose(),
  };
}

const SHARED_PLANET_RING_COLOR_NODE = Fn(() => {
  const uColor = materialReference('userData.color', 'color');
  const uOpacity = materialReference('userData.opacity', 'float');
  const uInnerR = materialReference('userData.innerRadius', 'float');
  const uOuterR = materialReference('userData.outerRadius', 'float');
  const ratio = uInnerR.div(uOuterR);
  const t = length(uv().sub(vec2(0.5, 0.5)))
    .mul(2.0)
    .sub(ratio)
    .div(max(float(0.01), float(1.0).sub(ratio)));

  const inRange = step(0.0, t).mul(step(t, 1.0));
  const bands = float(0.55).add(sin(t.mul(48.0)).mul(cos(t.mul(19.0))).mul(0.45));
  const cassiniGap = t.sub(0.58).mul(28.0);
  const cassini = float(1.0).sub(exp(cassiniGap.mul(cassiniGap).negate()).mul(0.85));
  const fade = smoothstep(0.0, 0.08, t).mul(smoothstep(1.0, 0.88, t));
  const alpha = clamp(bands.mul(cassini).mul(fade).mul(uOpacity).mul(inRange), 0.0, 1.0);
  return vec4(uColor.mul(float(0.85).add(bands.mul(0.25))), alpha);
})();

/**
 * Multi-band planetary ring with Cassini division (`SystemScene3D` `RING_FRAG`).
 * Discard-free and shares ONE compiled WGSL pipeline across all ringed planets.
 */
export function createTSLPlanetRingMaterial(
  colorHex: string,
  opacity: number,
  innerRadius: number,
  outerRadius: number
) {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ud = material.userData;
  ud.color = new THREE.Color(colorHex);
  ud.opacity = opacity;
  ud.innerRadius = innerRadius;
  ud.outerRadius = Math.max(outerRadius, innerRadius + 0.01);
  material.colorNode = SHARED_PLANET_RING_COLOR_NODE;

  return {
    material,
    uniforms: {
      color: {
        get value() { return ud.color as THREE.Color; },
        set value(v: THREE.Color) { ud.color = v; },
      },
      opacity: {
        get value() { return ud.opacity as number; },
        set value(v: number) { ud.opacity = v; },
      },
    },
    dispose: () => material.dispose(),
  };
}

/**
 * Night-side additive colony city lights shell (`VoxelScene3D` `CITY_LIGHTS_FRAG`).
 */
export function createTSLCityLightsShellMaterial(options: {
  cityMap: THREE.Texture;
  cityColor: THREE.Color | string;
  intensity: number;
  lightDir?: THREE.Vector3;
}) {
  const uCityMap = texture(options.cityMap);
  const uLightDir = uniform(
    options.lightDir?.clone().normalize() ?? new THREE.Vector3(110, 84, 90).normalize()
  );
  const uCityColor = uniform(
    options.cityColor instanceof THREE.Color
      ? options.cityColor.clone()
      : new THREE.Color(options.cityColor)
  );
  const uIntensity = uniform(options.intensity);

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  material.colorNode = Fn(() => {
    const ndl = dot(normalize(normalWorld), normalize(uLightDir));
    const nightMask = smoothstep(0.14, -0.2, ndl);
    If(nightMask.lessThan(0.005), () => {
      Discard();
    });
    const raw = uCityMap.r;
    const cityMask = smoothstep(float(0.9).sub(uIntensity.mul(0.76)), 0.99, raw);
    const core = pow(cityMask, 2.2);
    const col = mix(uCityColor, vec3(1.0, 0.97, 0.91), core.mul(0.62));
    const glow = cityMask.mul(1.15).add(core.mul(0.95)).mul(nightMask);
    If(glow.lessThan(0.005), () => {
      Discard();
    });
    return vec4(col, clamp(glow, 0.0, 1.0));
  })();

  return {
    material,
    uniforms: {
      cityMap: uCityMap,
      lightDir: uLightDir,
      cityColor: uCityColor,
      intensity: uIntensity,
    },
    dispose: () => material.dispose(),
  };
}
