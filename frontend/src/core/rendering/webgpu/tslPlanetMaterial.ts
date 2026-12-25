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
  context,
  texture,
  uv,
  float,
  uint,
  vec2,
  vec3,
  vec4,
  mix,
  clamp,
  smoothstep,
  step,
  pow,
  exp,
  abs,
  mod,
  sin,
  cos,
  dot,
  length,
  max,
  fract,
  normalize,
  positionLocal,
  positionWorld,
  normalView,
  normalWorld,
  positionViewDirection,
  cameraPosition,
} from 'three/tsl';

export {
  createTSLOrreryPlanetMaterial,
  type TSLOrreryPlanetOptions,
  type TSLOrreryPlanetHandle,
} from './tslOrreryPlanetMaterial';

export interface ValueRef<T> {
  value: T;
}

export interface TSLPlanetMaterialOptions {
  diffuseTexture: THREE.Texture;
  specularTexture?: THREE.Texture;
  nightTexture?: THREE.Texture;
  cloudTexture?: THREE.Texture;
  cloudCoverage?: number;
  cloudOpacity?: number;
  cloudSpeed?: number;
  displayLayer?: number;
  overlayFlags?: number;
  starColorHex: string;
  planetType: string;
  isEngulfed?: boolean;
  sunPosition?: THREE.Vector3;
}

export interface TSLPlanetMaterialHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    sunPosition: ValueRef<THREE.Vector3>;
    starColor: ValueRef<THREE.Color>;
    atmosphereGlow: ValueRef<number>;
    cloudCoverage: ValueRef<number>;
    cloudOpacity: ValueRef<number>;
    displayLayer: ValueRef<number>;
    overlayFlags: ValueRef<number>;
    time: ValueRef<number>;
  };
  updateSunPosition: (pos: THREE.Vector3) => void;
  updateTime: (t: number) => void;
  setPlanetType: (planetType: string) => void;
  setTextures: (textures: {
    diffuseTexture?: THREE.Texture;
    specularTexture?: THREE.Texture;
    cloudTexture?: THREE.Texture;
    nightTexture?: THREE.Texture;
  }) => void;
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

function makeDummyPlanetTex(
  rgba: [number, number, number, number],
  colorSpace: THREE.ColorSpace
): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array(rgba), 1, 1, THREE.RGBAFormat);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Unique-UUID dummy fallback textures for every active slot on
 * `SHARED_SURFACE_PLANET_COLOR_NODE` so Three.js TSL never aliases uniforms.
 */
export const DUMMY_PLANET_DIFFUSE_TEX = makeDummyPlanetTex([128, 128, 128, 255], THREE.SRGBColorSpace);
export const DUMMY_PLANET_SPECULAR_TEX = makeDummyPlanetTex([14, 14, 14, 255], THREE.NoColorSpace);
export const DUMMY_PLANET_CLOUD_TEX = makeDummyPlanetTex([255, 255, 255, 0], THREE.SRGBColorSpace);
export const DUMMY_PLANET_NIGHT_TEX = makeDummyPlanetTex([0, 0, 0, 255], THREE.SRGBColorSpace);

const DUMMY_PLANET_POOL: THREE.DataTexture[] = [
  DUMMY_PLANET_DIFFUSE_TEX,
  DUMMY_PLANET_SPECULAR_TEX,
  DUMMY_PLANET_CLOUD_TEX,
  DUMMY_PLANET_NIGHT_TEX,
];

function resolveDistinctSlotTextures(
  diffuse?: THREE.Texture,
  specular?: THREE.Texture,
  cloud?: THREE.Texture,
  night?: THREE.Texture
): {
  diffuseMap: THREE.Texture;
  specularMap: THREE.Texture;
  cloudMap: THREE.Texture;
  nightMap: THREE.Texture;
} {
  const usedUuids = new Set<string>();
  const pickSlot = (candidate: THREE.Texture | undefined, preferredDummy: THREE.DataTexture): THREE.Texture => {
    if (candidate && !usedUuids.has(candidate.uuid)) {
      usedUuids.add(candidate.uuid);
      return candidate;
    }
    if (!usedUuids.has(preferredDummy.uuid)) {
      usedUuids.add(preferredDummy.uuid);
      return preferredDummy;
    }
    for (const fallback of DUMMY_PLANET_POOL) {
      if (!usedUuids.has(fallback.uuid)) {
        usedUuids.add(fallback.uuid);
        return fallback;
      }
    }
    return preferredDummy;
  };

  return {
    diffuseMap: pickSlot(diffuse, DUMMY_PLANET_DIFFUSE_TEX),
    specularMap: pickSlot(specular, DUMMY_PLANET_SPECULAR_TEX),
    cloudMap: pickSlot(cloud, DUMMY_PLANET_CLOUD_TEX),
    nightMap: pickSlot(night, DUMMY_PLANET_NIGHT_TEX),
  };
}

function classifyPlanetType(planetType: string): { typeCode: number; atmosphereGlow: number } {
  if (planetType.includes('Lava') || planetType.includes('Iron')) {
    return { typeCode: 2, atmosphereGlow: 0.08 };
  }
  if (planetType.includes('Ocean')) {
    return { typeCode: 1, atmosphereGlow: 0.95 };
  }
  if (
    planetType.includes('Gas') ||
    planetType.includes('Jovian') ||
    planetType.includes('Neptune')
  ) {
    return { typeCode: 3, atmosphereGlow: 0.65 };
  }
  if (planetType.includes('Ice') || planetType.includes('Frozen')) {
    return { typeCode: 4, atmosphereGlow: 0.2 };
  }
  return { typeCode: 0, atmosphereGlow: 0.25 };
}

/**
 * SINGLE module-level cached TSL `colorNode` shared across ALL planetary surface
 * globes and circumstellar planets — zero pipeline recompilation on layer, cloud,
 * overlay, or world switches.
 *
 * Uniforms (`material.userData`):
 * - `displayLayer: u32` (`0` Satellite, `1` Biomes, `2` Topography, `3` Temperature, `4` Moisture)
 * - `cloudCoverage: f32` (`0..1`)
 * - `overlayFlags: u32` (`1 << 0` Hex Tiles, `1 << 1` Lat/Lon Grid)
 */
const SHARED_SURFACE_PLANET_COLOR_NODE = Fn(() => {
  const uDiffuseMap = materialReference('userData.diffuseMap', 'texture');
  const uSpecularMap = materialReference('userData.specularMap', 'texture');
  const uCloudMap = materialReference('userData.cloudMap', 'texture');
  const uNightMap = materialReference('userData.nightMap', 'texture');

  const uSunPosition = materialReference('userData.sunPosition', 'vec3');
  const uStarColor = materialReference('userData.starColor', 'color');
  const uAtmosphereGlow = materialReference('userData.atmosphereGlow', 'float');
  const uCloudCoverage = materialReference('userData.cloudCoverage', 'float');
  const uCloudSpeed = materialReference('userData.cloudSpeed', 'float');
  const uTime = materialReference('userData.time', 'float');
  const uTypeCode = materialReference('userData.typeCode', 'float');
  const uIsEngulfed = materialReference('userData.isEngulfed', 'float');
  const uDisplayLayer = materialReference('userData.displayLayer', 'uint');
  const uOverlayFlags = materialReference('userData.overlayFlags', 'uint');

  // Uniform top-level texture reads for strict WGSL Tint compliance.
  const baseUv = uv();
  const cloudUv = vec2(fract(baseUv.x.add(uTime.mul(uCloudSpeed))), baseUv.y);
  const diffuseSample = uDiffuseMap;
  const specSample = uSpecularMap;
  const cloudSample = context(uCloudMap, { getUV: () => cloudUv });
  const nightSample = uNightMap;

  const isSatellite = uDisplayLayer.equal(uint(0));
  const outColor = vec3(1.0, 0.2, 0.05).toVar();

  If(uIsEngulfed.lessThanEqual(0.5), () => {
    const N = normalize(normalWorld);
    const V = normalize(cameraPosition.sub(positionWorld));
    const L = normalize(uSunPosition.sub(positionWorld));
    const NdotL = dot(N, L);

    const penumbra = float(0.07);
    const daylight = smoothstep(penumbra.negate(), penumbra, NdotL);
    const diffuse = max(float(0.0), NdotL);

    const baseDiffuse = diffuseSample.rgb.toVar();
    If(isSatellite, () => {
      const cloudAlpha = clamp(cloudSample.a.mul(uCloudCoverage), 0.0, 0.95);
      baseDiffuse.assign(mix(baseDiffuse, cloudSample.rgb, cloudAlpha));
    });

    const H = normalize(L.add(V));
    const NdotH = max(float(0.0), dot(N, H));
    const specular = float(0.0).toVar();
    If(isSatellite, () => {
      specular.assign(pow(NdotH, 48.0).mul(specSample.r).mul(daylight).mul(1.35));
    });

    const NdotV = max(float(0.0), dot(N, V));
    const rim = pow(float(1.0).sub(NdotV), 3.8)
      .mul(max(float(0.0), NdotL.add(0.28)))
      .mul(uAtmosphereGlow);

    const rimColor = baseDiffuse.mul(1.3).toVar();
    If(uTypeCode.greaterThan(0.5).and(uTypeCode.lessThan(1.5)), () => {
      rimColor.assign(vec3(0.35, 0.8, 1.0));
    }).ElseIf(uTypeCode.greaterThan(2.5).and(uTypeCode.lessThan(3.5)), () => {
      rimColor.assign(vec3(0.95, 0.8, 0.45));
    });

    const nightEmit = nightSample.rgb.mul(1.4);
    const nightSide = baseDiffuse.mul(0.02).add(nightEmit);
    const daySide = baseDiffuse.mul(diffuse).add(vec3(specular)).mul(uStarColor).mul(1.4);

    outColor.assign(mix(nightSide, daySide, daylight).add(rimColor.mul(rim)));

    // Procedural spherical hex tiles overlay: bit 0 (`1 << 0`).
    If(uOverlayFlags.bitAnd(uint(1)).notEqual(uint(0)), () => {
      const p = normalize(positionLocal);
      const ap = abs(p);
      const faceUv = vec2(p.x.div(max(ap.z, float(1e-4))), p.y.div(max(ap.z, float(1e-4)))).toVar();
      If(ap.x.greaterThanEqual(ap.y).and(ap.x.greaterThanEqual(ap.z)), () => {
        faceUv.assign(vec2(p.z.div(max(ap.x, float(1e-4))), p.y.div(max(ap.x, float(1e-4)))));
      }).ElseIf(ap.y.greaterThanEqual(ap.x).and(ap.y.greaterThanEqual(ap.z)), () => {
        faceUv.assign(vec2(p.x.div(max(ap.y, float(1e-4))), p.z.div(max(ap.y, float(1e-4)))));
      });

      const q = faceUv.mul(8.5);
      const r = vec2(1.0, 1.7320508);
      const h = r.mul(0.5);
      const a = mod(q, r).sub(h);
      const b = mod(q.sub(h), r).sub(h);
      const useA = step(dot(a, a), dot(b, b));
      const gv = abs(mix(b, a, useA));
      const hexDist = max(dot(gv, normalize(r)), gv.x);
      const edgeMask = smoothstep(0.455, 0.495, hexDist);
      outColor.assign(mix(outColor, vec3(0.84, 0.91, 0.98), edgeMask.mul(0.34)));
    });

    // Procedural lat/lon graticule overlay: bit 1 (`1 << 1`).
    If(uOverlayFlags.bitAnd(uint(2)).notEqual(uint(0)), () => {
      const latDist = abs(fract(baseUv.y.mul(6.0).add(0.5)).sub(0.5));
      const lonDist = abs(fract(baseUv.x.mul(12.0).add(0.5)).sub(0.5));
      const cosLat = max(float(0.22), sin(clamp(baseUv.y, 0.01, 0.99).mul(Math.PI)));
      const minorLat = float(1.0).sub(smoothstep(0.004, 0.016, latDist));
      const minorLon = float(1.0).sub(smoothstep(float(0.004).div(cosLat), float(0.016).div(cosLat), lonDist));
      const minorMask = max(minorLat, minorLon);

      const eqDist = abs(baseUv.y.sub(0.5));
      const pmDist = abs(baseUv.x.sub(0.5));
      const eqMask = float(1.0).sub(smoothstep(0.0015, 0.004, eqDist));
      const pmMask = float(1.0).sub(smoothstep(0.001, 0.0025, pmDist));
      const majorMask = max(eqMask, pmMask);

      outColor.assign(mix(outColor, vec3(1.0, 1.0, 1.0), minorMask.mul(0.18)));
      outColor.assign(mix(outColor, vec3(0.22, 0.74, 0.97), majorMask.mul(0.42)));
    });
  });

  return outColor;
})();

/**
 * Shared-pipeline ray-lit equirectangular planet TSL material:
 * - Exact solar ray terminator with finite-star penumbra
 * - Ocean/ice Blinn-Phong specular glint (gated to `displayLayer === 0`)
 * - Rayleigh / Mie atmospheric limb scattering tinted by planet class
 * - Optional drifting cloud layer driven by `cloudCoverage: f32`
 * - Procedural Hex Tiles (`1 << 0`) and Lat/Lon Grid (`1 << 1`) via `overlayFlags: u32`
 * - Deep-space nocturnal lights / magma
 */
export function createTSLPlanetMaterial(
  options: TSLPlanetMaterialOptions
): TSLPlanetMaterialHandle {
  const { typeCode, atmosphereGlow } = classifyPlanetType(options.planetType);
  const material = new MeshBasicNodeMaterial();
  const ud = material.userData;

  const slots = resolveDistinctSlotTextures(
    options.diffuseTexture,
    options.specularTexture,
    options.cloudTexture,
    options.nightTexture
  );

  ud.diffuseMap = slots.diffuseMap;
  ud.specularMap = slots.specularMap;
  ud.cloudMap = slots.cloudMap;
  ud.nightMap = slots.nightMap;

  ud.sunPosition = options.sunPosition?.clone() ?? new THREE.Vector3(0, 0, 0);
  ud.starColor = new THREE.Color(options.starColorHex || '#ffffff');
  ud.atmosphereGlow = atmosphereGlow;
  ud.cloudCoverage = Math.max(0, Math.min(1, options.cloudCoverage ?? options.cloudOpacity ?? 0.0));
  ud.cloudSpeed = options.cloudSpeed ?? 0.015;
  ud.displayLayer = (options.displayLayer ?? 0) >>> 0;
  ud.overlayFlags = (options.overlayFlags ?? 0) >>> 0;
  ud.time = 0.0;
  ud.typeCode = typeCode;
  ud.isEngulfed = options.isEngulfed ? 1.0 : 0.0;

  material.colorNode = SHARED_SURFACE_PLANET_COLOR_NODE;

  const cloudCoverageRef = makePropRef<number>(ud, 'cloudCoverage');

  return {
    material,
    uniforms: {
      sunPosition: makePropRef<THREE.Vector3>(ud, 'sunPosition'),
      starColor: makePropRef<THREE.Color>(ud, 'starColor'),
      atmosphereGlow: makePropRef<number>(ud, 'atmosphereGlow'),
      cloudCoverage: cloudCoverageRef,
      cloudOpacity: cloudCoverageRef,
      displayLayer: makePropRef<number>(ud, 'displayLayer'),
      overlayFlags: makePropRef<number>(ud, 'overlayFlags'),
      time: makePropRef<number>(ud, 'time'),
    },
    updateSunPosition: (pos: THREE.Vector3) => {
      (ud.sunPosition as THREE.Vector3).copy(pos);
    },
    updateTime: (t: number) => {
      ud.time = t;
    },
    setPlanetType: (planetType: string) => {
      const next = classifyPlanetType(planetType);
      ud.typeCode = next.typeCode;
      ud.atmosphereGlow = next.atmosphereGlow;
    },
    setTextures: (textures) => {
      const nextSlots = resolveDistinctSlotTextures(
        textures.diffuseTexture ?? (ud.diffuseMap as THREE.Texture),
        textures.specularTexture ?? (ud.specularMap as THREE.Texture),
        textures.cloudTexture ?? (ud.cloudMap as THREE.Texture),
        textures.nightTexture ?? (ud.nightMap as THREE.Texture)
      );
      ud.diffuseMap = nextSlots.diffuseMap;
      ud.specularMap = nextSlots.specularMap;
      ud.cloudMap = nextSlots.cloudMap;
      ud.nightMap = nextSlots.nightMap;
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
