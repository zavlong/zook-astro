/**
 * Zook Astro — TSL Translucent Orbital Zone Overlay Ring Material (WebGPU / WGSL + WebGL2)
 *
 * Replaces flat linear `MeshBasicMaterial` habitable-zone & snow-line rings that
 * gamma-lifted into opaque pancakes on WebGPU. Renders an additive, radially feathered
 * translucent band (`0.055–0.08` peak) framed by delicate glowing ~1px inner & outer
 * boundary contour rims (`~0.28`), with zero fragment `Discard()` stalls.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  uniform,
  float,
  vec3,
  vec4,
  mix,
  clamp,
  sin,
  pow,
  exp,
  max,
  length,
  positionLocal,
} from 'three/tsl';
import type UniformNode from 'three/src/nodes/core/UniformNode.js';

export interface TSLZoneRingOptions {
  colorHex: string;
  /** Inner radius of the `THREE.RingGeometry` in scene units. */
  innerRadius: number;
  /** Outer radius of the `THREE.RingGeometry` in scene units. */
  outerRadius: number;
  /** Peak translucent interior band opacity (default `0.065`, typical `0.055–0.08`). */
  bandOpacity?: number;
  /** Delicate inner & outer boundary rim brightness (default `0.28`). */
  rimOpacity?: number;
  /** Normalized rim falloff width in `[0..0.5]` (auto-scaled to stay crisp if omitted). */
  rimWidth?: number;
  /** Single centered contour line mode (e.g. frost / snow line, default `false`). */
  isLine?: boolean;
}

export interface TSLZoneRingHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    color: UniformNode<THREE.Color>;
    innerRadius: UniformNode<number>;
    outerRadius: UniformNode<number>;
    bandOpacity: UniformNode<number>;
    rimOpacity: UniformNode<number>;
    rimWidth: UniformNode<number>;
  };
  dispose: () => void;
}

/**
 * Creates a WebGPU-native additive TSL zone overlay ring material for habitable zones,
 * ammonia habitable zones, and frost/snow lines in `SystemEnvironment3D`.
 */
export function createTSLZoneRingMaterial(
  options: TSLZoneRingOptions
): TSLZoneRingHandle {
  const safeInner = Math.max(0.01, options.innerRadius);
  const safeOuter = Math.max(safeInner + 0.05, options.outerRadius);
  const span = safeOuter - safeInner;
  const autoRimWidth = Math.max(0.012, Math.min(0.048, 0.24 / Math.max(1.0, span)));

  const uColor = uniform(new THREE.Color(options.colorHex));
  const uInnerR = uniform(safeInner);
  const uOuterR = uniform(safeOuter);
  const uBandOpacity = uniform(options.bandOpacity ?? 0.065);
  const uRimOpacity = uniform(options.rimOpacity ?? 0.28);
  const uRimWidth = uniform(options.rimWidth ?? autoRimWidth);

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  if (options.isLine) {
    material.colorNode = Fn(() => {
      const r = length(positionLocal.xy);
      const t = clamp(
        r.sub(uInnerR).div(max(float(0.0001), uOuterR.sub(uInnerR))),
        0.0,
        1.0
      );
      const centered = t.sub(0.5).mul(4.8);
      const ridge = exp(centered.mul(centered).negate());
      const rimCol = mix(uColor, vec3(0.95, 0.99, 1.0), ridge.mul(0.35));
      const alpha = clamp(ridge.mul(uRimOpacity), 0.0, 0.42);
      return vec4(rimCol, alpha);
    })();
  } else {
    material.colorNode = Fn(() => {
      const r = length(positionLocal.xy);
      const t = clamp(
        r.sub(uInnerR).div(max(float(0.0001), uOuterR.sub(uInnerR))),
        0.0,
        1.0
      );

      // Soft radially feathered interior sheen (0 at inner/outer edges, gentle peak at center)
      const feather = pow(max(float(0.0), sin(t.mul(Math.PI))), 1.35);
      const bandAlpha = feather.mul(uBandOpacity);

      // Delicate glowing ~1px inner & outer boundary contours
      const w = max(float(0.006), uRimWidth);
      const innerDist = t.div(w);
      const outerDist = float(1.0).sub(t).div(w);
      const innerRim = exp(innerDist.mul(innerDist).negate());
      const outerRim = exp(outerDist.mul(outerDist).negate());
      const rimAlpha = innerRim.add(outerRim).mul(uRimOpacity);

      const totalAlpha = clamp(bandAlpha.add(rimAlpha), 0.0, 0.44);
      const rimWeight = clamp(rimAlpha.div(max(float(0.0001), totalAlpha)), 0.0, 1.0);
      const rimColor = mix(uColor, vec3(0.92, 0.98, 1.0), 0.34);
      const finalColor = mix(uColor, rimColor, rimWeight);

      return vec4(finalColor, totalAlpha);
    })();
  }

  return {
    material,
    uniforms: {
      color: uColor,
      innerRadius: uInnerR,
      outerRadius: uOuterR,
      bandOpacity: uBandOpacity,
      rimOpacity: uRimOpacity,
      rimWidth: uRimWidth,
    },
    dispose: () => material.dispose(),
  };
}
