/**
 * Zook Astro — Shared-Pipeline TSL Translucent Orbital Zone Overlay Ring Material
 *
 * Uses two module-level shared `colorNode`s (`SHARED_ZONE_BAND_NODE`, `SHARED_ZONE_LINE_NODE`)
 * wired through `materialReference('userData.<k>', ...)` so all habitable zones, ammonia zones,
 * and frost/snow lines share compiled WGSL pipelines with zero fragment `Discard()` stalls.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  materialReference,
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

export interface TSLZoneRingOptions {
  colorHex: string;
  innerRadius: number;
  outerRadius: number;
  bandOpacity?: number;
  rimOpacity?: number;
  rimWidth?: number;
  isLine?: boolean;
}

interface ValueRef<T> {
  value: T;
}

export interface TSLZoneRingHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    color: ValueRef<THREE.Color>;
    innerRadius: ValueRef<number>;
    outerRadius: ValueRef<number>;
    bandOpacity: ValueRef<number>;
    rimOpacity: ValueRef<number>;
    rimWidth: ValueRef<number>;
  };
  dispose: () => void;
}

const SHARED_ZONE_LINE_NODE = Fn(() => {
  const uColor = materialReference('userData.color', 'color');
  const uInnerR = materialReference('userData.innerRadius', 'float');
  const uOuterR = materialReference('userData.outerRadius', 'float');
  const uRimOpacity = materialReference('userData.rimOpacity', 'float');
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

const SHARED_ZONE_BAND_NODE = Fn(() => {
  const uColor = materialReference('userData.color', 'color');
  const uInnerR = materialReference('userData.innerRadius', 'float');
  const uOuterR = materialReference('userData.outerRadius', 'float');
  const uBandOpacity = materialReference('userData.bandOpacity', 'float');
  const uRimOpacity = materialReference('userData.rimOpacity', 'float');
  const uRimWidth = materialReference('userData.rimWidth', 'float');
  const r = length(positionLocal.xy);
  const t = clamp(
    r.sub(uInnerR).div(max(float(0.0001), uOuterR.sub(uInnerR))),
    0.0,
    1.0
  );

  const feather = pow(max(float(0.0), sin(t.mul(Math.PI))), 1.35);
  const bandAlpha = feather.mul(uBandOpacity);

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

function makeRef<T>(ud: Record<string, unknown>, k: string): ValueRef<T> {
  return {
    get value(): T { return ud[k] as T; },
    set value(v: T) { ud[k] = v; },
  };
}

export function createTSLZoneRingMaterial(
  options: TSLZoneRingOptions
): TSLZoneRingHandle {
  const safeInner = Math.max(0.01, options.innerRadius);
  const safeOuter = Math.max(safeInner + 0.05, options.outerRadius);
  const span = safeOuter - safeInner;
  const autoRimWidth = Math.max(0.012, Math.min(0.048, 0.24 / Math.max(1.0, span)));

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const ud = material.userData;
  ud.color = new THREE.Color(options.colorHex);
  ud.innerRadius = safeInner;
  ud.outerRadius = safeOuter;
  ud.bandOpacity = options.bandOpacity ?? 0.065;
  ud.rimOpacity = options.rimOpacity ?? 0.28;
  ud.rimWidth = options.rimWidth ?? autoRimWidth;

  material.colorNode = options.isLine ? SHARED_ZONE_LINE_NODE : SHARED_ZONE_BAND_NODE;

  return {
    material,
    uniforms: {
      color: makeRef<THREE.Color>(ud, 'color'),
      innerRadius: makeRef<number>(ud, 'innerRadius'),
      outerRadius: makeRef<number>(ud, 'outerRadius'),
      bandOpacity: makeRef<number>(ud, 'bandOpacity'),
      rimOpacity: makeRef<number>(ud, 'rimOpacity'),
      rimWidth: makeRef<number>(ud, 'rimWidth'),
    },
    dispose: () => material.dispose(),
  };
}
