/**
 * Zook Astro — TSL Galaxy, Sector, System, Home & Architect Inline Materials
 *
 * WebGPU-native TSL replacements for inline GLSL materials:
 *  - Empire territory bubbles & boundary spheres (with InstancedMesh color)
 *  - Selection / hover targeting reticle sphere
 *  - Animated pulse hyperlane / wormhole line material
 *  - Radial glow / halo sprite material
 *  - Re-exports instanced sector markers from `tslSectorSprites.ts`
 */

import * as THREE from 'three';
import {
  LineBasicNodeMaterial,
  MeshBasicNodeMaterial,
  SpriteNodeMaterial,
} from 'three/webgpu';
import {
  Fn,
  If,
  Discard,
  uniform,
  uv,
  float,
  vec2,
  vec3,
  vec4,
  mix,
  clamp,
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

export interface TSLEmpireBubbleOptions {
  baseFill?: number;
  rimStrength?: number;
  rimPower?: number;
  /** Tint color when NOT using InstancedMesh `instanceColor` (default `#ffffff`). */
  colorHex?: string;
}

/**
 * Fresnel territory bubble / boundary sphere TSL material (`SectorScene3D`).
 * Automatically inherits per-instance colors from `InstancedMesh.setColorAt()`.
 */
export function createTSLEmpireBubbleMaterial(options: TSLEmpireBubbleOptions = {}) {
  const uBaseFill = uniform(options.baseFill ?? 0.05);
  const uRimStrength = uniform(options.rimStrength ?? 0.42);
  const uRimPower = uniform(options.rimPower ?? 2.4);
  const uColor = uniform(new THREE.Color(options.colorHex ?? '#ffffff'));

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  material.colorNode = Fn(() => {
    const ndv = max(float(0.0), dot(normalize(normalView), normalize(positionViewDirection)));
    const rim = pow(float(1.0).sub(ndv), uRimPower).mul(uRimStrength);
    const alpha = clamp(uBaseFill.add(rim), 0.0, 0.78);
    If(alpha.lessThan(0.005), () => {
      Discard();
    });
    const col = uColor.mul(mix(vec3(1.0, 1.0, 1.0), vec3(1.35, 1.35, 1.35), rim));
    return vec4(col, alpha);
  })();

  return {
    material,
    uniforms: {
      baseFill: uBaseFill,
      rimStrength: uRimStrength,
      rimPower: uRimPower,
      color: uColor,
    },
    dispose: () => material.dispose(),
  };
}

/**
 * Glowing Fresnel targeting / selection reticle sphere (`SectorScene3D` `SystemReticle`).
 */
export function createTSLReticleSphereMaterial(colorHex: string) {
  const uColor = uniform(new THREE.Color(colorHex));

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  material.colorNode = Fn(() => {
    const ndv = max(float(0.0), dot(normalize(normalView), normalize(positionViewDirection)));
    const rim = pow(float(1.0).sub(ndv), 2.1).mul(0.65);
    const alpha = clamp(float(0.05).add(rim), 0.0, 0.85);
    return vec4(mix(uColor, vec3(1.0, 1.0, 1.0), rim.mul(0.4)), alpha);
  })();

  return {
    material,
    uniforms: { color: uColor },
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

/**
 * Animated energy-pulse hyperlane & wormhole `LineBasicNodeMaterial`.
 */
export function createTSLHyperlaneMaterial(options: TSLHyperlaneOptions = {}) {
  const uColor = uniform(new THREE.Color(options.colorHex ?? '#ffffff'));
  const uOpacity = uniform(options.opacity ?? 0.55);
  const uTime = uniform(0.0);
  const uPulseSpeed = uniform(options.pulseSpeed ?? 2.2);
  const uPulseFreq = uniform(options.pulseFrequency ?? 0.18);
  const uPulseStrength = uniform(options.pulseStrength ?? 0.35);

  const material = new LineBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    vertexColors: options.vertexColors ?? true,
    blending: options.blending ?? THREE.AdditiveBlending,
  });

  material.colorNode = Fn(() => {
    const wave = sin(length(positionLocal).mul(uPulseFreq).sub(uTime.mul(uPulseSpeed)))
      .mul(0.5)
      .add(0.5);
    const boost = float(1.0).add(pow(wave, 3.0).mul(uPulseStrength));
    const alpha = clamp(uOpacity.mul(float(0.75).add(wave.mul(0.25))), 0.0, 1.0);
    return vec4(uColor.mul(boost), alpha);
  })();

  return {
    material,
    uniforms: {
      color: uColor,
      opacity: uOpacity,
      time: uTime,
    },
    updateTime: (t: number) => {
      uTime.value = t;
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

/**
 * Soft radial glow / halo `SpriteNodeMaterial` for star halos, beacons, and core flares.
 */
export function createTSLGlowSpriteMaterial(options: TSLGlowSpriteOptions) {
  const uColor = uniform(new THREE.Color(options.colorHex));
  const uOpacity = uniform(options.opacity ?? 0.6);
  const uFalloff = uniform(options.falloffPower ?? 2.2);
  const uCoreBoost = uniform(options.coreBoost ?? 0.45);

  const material = new SpriteNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  material.colorNode = Fn(() => {
    const p = uv().sub(vec2(0.5, 0.5));
    const d = length(p);
    If(d.greaterThan(0.5), () => {
      Discard();
    });
    const core = exp(d.mul(d).mul(-24.0));
    const halo = pow(max(float(0.0), float(1.0).sub(d.mul(2.0))), uFalloff);
    const col = mix(uColor, vec3(1.0, 1.0, 1.0), core.mul(uCoreBoost));
    const alpha = clamp(core.mul(0.6).add(halo.mul(0.75)).mul(uOpacity), 0.0, 1.0);
    If(alpha.lessThan(0.003), () => {
      Discard();
    });
    return vec4(col, alpha);
  })();

  return {
    material,
    uniforms: { color: uColor, opacity: uOpacity },
    dispose: () => material.dispose(),
  };
}
