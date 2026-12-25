/**
 * Zook Astro — Shared-Pipeline TSL Galaxy, Sector, System, Home & Architect Inline Materials
 *
 * Uses module-level shared `colorNode`s wired via `materialReference('userData.<k>', ...)`
 * so empire bubbles, reticles, hyperlanes/wormholes, and glow sprites compile ONCE and
 * reuse identical WGSL RenderPipelines with zero fragment `Discard()` stalls.
 */

import * as THREE from 'three';
import {
  LineBasicNodeMaterial,
  MeshBasicNodeMaterial,
  SpriteNodeMaterial,
} from 'three/webgpu';
import {
  Fn,
  materialReference,
  uv,
  float,
  vec2,
  vec3,
  vec4,
  mix,
  clamp,
  smoothstep,
  pow,
  exp,
  sin,
  dot,
  length,
  max,
  normalize,
  positionLocal,
  normalView,
  positionViewDirection,
} from 'three/tsl';

export {
  createTSLBlackHoleMarkerMaterial,
  createTSLPlanetaryNebulaMarkerMaterial,
  createTSLColonyBadgeMaterial,
  type TSLBlackHoleMarkerOptions,
  type TSLPlanetaryNebulaMarkerOptions,
  type TSLColonyBadgeOptions,
} from './tslSectorSprites';

function makeRef<T>(ud: Record<string, unknown>, key: string) {
  return {
    get value(): T {
      return ud[key] as T;
    },
    set value(v: T) {
      ud[key] = v;
    },
  };
}

export interface TSLEmpireBubbleOptions {
  baseFill?: number;
  rimStrength?: number;
  rimPower?: number;
  /** Tint color when NOT using InstancedMesh `instanceColor` (default `#ffffff`). */
  colorHex?: string;
}

const SHARED_EMPIRE_BUBBLE_NODE = Fn(() => {
  const uBaseFill = materialReference('userData.baseFill', 'float');
  const uRimStrength = materialReference('userData.rimStrength', 'float');
  const uRimPower = materialReference('userData.rimPower', 'float');
  const uColor = materialReference('userData.color', 'color');
  const ndv = max(float(0.0), dot(normalize(normalView), normalize(positionViewDirection)));
  const rim = pow(float(1.0).sub(ndv), uRimPower).mul(uRimStrength);
  const alpha = clamp(uBaseFill.add(rim), 0.0, 0.78);
  const col = uColor.mul(mix(vec3(1.0, 1.0, 1.0), vec3(1.35, 1.35, 1.35), rim));
  return vec4(col, alpha);
})();

/**
 * Fresnel territory bubble / boundary sphere TSL material (shared WGSL pipeline).
 */
export function createTSLEmpireBubbleMaterial(options: TSLEmpireBubbleOptions = {}) {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  const ud = material.userData;
  ud.baseFill = options.baseFill ?? 0.05;
  ud.rimStrength = options.rimStrength ?? 0.42;
  ud.rimPower = options.rimPower ?? 2.4;
  ud.color = new THREE.Color(options.colorHex ?? '#ffffff');
  material.colorNode = SHARED_EMPIRE_BUBBLE_NODE;

  return {
    material,
    uniforms: {
      baseFill: makeRef<number>(ud, 'baseFill'),
      rimStrength: makeRef<number>(ud, 'rimStrength'),
      rimPower: makeRef<number>(ud, 'rimPower'),
      color: makeRef<THREE.Color>(ud, 'color'),
    },
    dispose: () => material.dispose(),
  };
}

const SHARED_RETICLE_SPHERE_NODE = Fn(() => {
  const uColor = materialReference('userData.color', 'color');
  const ndv = max(float(0.0), dot(normalize(normalView), normalize(positionViewDirection)));
  const rim = pow(float(1.0).sub(ndv), 2.1).mul(0.65);
  const alpha = clamp(float(0.05).add(rim), 0.0, 0.85);
  return vec4(mix(uColor, vec3(1.0, 1.0, 1.0), rim.mul(0.4)), alpha);
})();

/**
 * Glowing Fresnel targeting / selection reticle sphere (shared WGSL pipeline).
 */
export function createTSLReticleSphereMaterial(colorHex: string) {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  const ud = material.userData;
  ud.color = new THREE.Color(colorHex);
  material.colorNode = SHARED_RETICLE_SPHERE_NODE;

  return {
    material,
    uniforms: { color: makeRef<THREE.Color>(ud, 'color') },
    dispose: () => material.dispose(),
  };
}

export interface TSLHyperlaneOptions {
  colorHex?: string;
  opacity?: number;
  pulseSpeed?: number;
  pulseFrequency?: number;
  pulseStrength?: number;
  vertexColors?: boolean;
  blending?: THREE.Blending;
}

const SHARED_HYPERLANE_NODE = Fn(() => {
  const uColor = materialReference('userData.color', 'color');
  const uOpacity = materialReference('userData.opacity', 'float');
  const uTime = materialReference('userData.time', 'float');
  const uPulseSpeed = materialReference('userData.pulseSpeed', 'float');
  const uPulseFreq = materialReference('userData.pulseFreq', 'float');
  const uPulseStrength = materialReference('userData.pulseStrength', 'float');
  const wave = sin(length(positionLocal).mul(uPulseFreq).sub(uTime.mul(uPulseSpeed)))
    .mul(0.5)
    .add(0.5);
  const boost = float(1.0).add(pow(wave, 3.0).mul(uPulseStrength));
  const alpha = clamp(uOpacity.mul(float(0.75).add(wave.mul(0.25))), 0.0, 1.0);
  return vec4(uColor.mul(boost), alpha);
})();

/**
 * Animated energy-pulse hyperlane & wormhole `LineBasicNodeMaterial` (shared WGSL pipeline).
 */
export function createTSLHyperlaneMaterial(options: TSLHyperlaneOptions = {}) {
  const material = new LineBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    vertexColors: options.vertexColors ?? true,
    blending: options.blending ?? THREE.AdditiveBlending,
  });
  const ud = material.userData;
  ud.color = new THREE.Color(options.colorHex ?? '#ffffff');
  ud.opacity = options.opacity ?? 0.55;
  ud.time = 0.0;
  ud.pulseSpeed = options.pulseSpeed ?? 2.2;
  ud.pulseFreq = options.pulseFrequency ?? 0.18;
  ud.pulseStrength = options.pulseStrength ?? 0.35;
  material.colorNode = SHARED_HYPERLANE_NODE;

  return {
    material,
    uniforms: {
      color: makeRef<THREE.Color>(ud, 'color'),
      opacity: makeRef<number>(ud, 'opacity'),
      time: makeRef<number>(ud, 'time'),
    },
    updateTime: (t: number) => {
      ud.time = t;
    },
    dispose: () => material.dispose(),
  };
}

export interface TSLGlowSpriteOptions {
  colorHex: string;
  opacity?: number;
  falloffPower?: number;
  coreBoost?: number;
}

const SHARED_GLOW_SPRITE_NODE = Fn(() => {
  const uColor = materialReference('userData.color', 'color');
  const uOpacity = materialReference('userData.opacity', 'float');
  const uFalloff = materialReference('userData.falloff', 'float');
  const uCoreBoost = materialReference('userData.coreBoost', 'float');
  const p = uv().sub(vec2(0.5, 0.5));
  const d = length(p);
  const edgeMask = smoothstep(0.5, 0.44, d);
  const core = exp(d.mul(d).mul(-24.0));
  const halo = pow(max(float(0.0), float(1.0).sub(d.mul(2.0))), uFalloff);
  const col = mix(uColor, vec3(1.0, 1.0, 1.0), core.mul(uCoreBoost));
  const alpha = clamp(core.mul(0.6).add(halo.mul(0.75)).mul(edgeMask).mul(uOpacity), 0.0, 1.0);
  return vec4(col, alpha);
})();

/**
 * Soft radial glow / halo `SpriteNodeMaterial` (shared WGSL pipeline, zero Discard).
 */
export function createTSLGlowSpriteMaterial(options: TSLGlowSpriteOptions) {
  const material = new SpriteNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const ud = material.userData;
  ud.color = new THREE.Color(options.colorHex);
  ud.opacity = options.opacity ?? 0.6;
  ud.falloff = options.falloffPower ?? 2.2;
  ud.coreBoost = options.coreBoost ?? 0.45;
  material.colorNode = SHARED_GLOW_SPRITE_NODE;

  return {
    material,
    uniforms: {
      color: makeRef<THREE.Color>(ud, 'color'),
      opacity: makeRef<number>(ud, 'opacity'),
    },
    dispose: () => material.dispose(),
  };
}
