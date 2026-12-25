/**
 * Zook Astro — Shared 3D Volumetric Cloud Billboard Shader Library
 *
 * Pure rendering layer: builds camera-facing instanced quad billboards with
 * properly normalized domain-warped FBM GLSL shaders so gas & dark dust clouds
 * never suffer from hardware `gl_PointSize` caps or additive alpha-squaring.
 */

import * as THREE from 'three';

const FBM_GLSL_HELPERS = `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm4(vec2 p) {
    float val = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      val += amp * vnoise(p);
      p = rot * p * 2.05;
      amp *= 0.5;
    }
    return val;
  }
`;

export const CLOUD_BILLBOARD_VERT_SHADER = `
  attribute vec3 aCenter;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aSeed;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vSeed;
  void main() {
    vUv = uv;
    vColor = aColor;
    vSeed = aSeed;
    vec4 mvCenter = modelViewMatrix * vec4(aCenter, 1.0);
    mvCenter.xy += position.xy * aSize;
    gl_Position = projectionMatrix * mvCenter;
  }
`;

/**
 * Additive luminous emission gas cloud shader.
 * Outputs `vec4(vColor, alpha)` (NOT `vColor * alpha`) because Three.js
 * `AdditiveBlending` already multiplies RGB by `SRC_ALPHA`.
 */
export const GAS_CLOUD_FRAG_SHADER = `
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vSeed;
  uniform float uOpacity;
  ${FBM_GLSL_HELPERS}
  void main() {
    vec2 uv = vUv - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;
    float ang = vSeed * 0.6283185;
    float ca = cos(ang);
    float sa = sin(ang);
    vec2 p = mat2(ca, -sa, sa, ca) * uv * 3.8 + vec2(vSeed * 1.7, vSeed * 0.9);
    float n1 = fbm4(p);
    float n2 = fbm4(p * 1.75 + vec2(n1 * 1.3, -n1 * 0.8));
    float wisp = smoothstep(0.30, 0.66, n1 * 0.55 + n2 * 0.45);
    float falloff = pow(max(0.0, 1.0 - d * 2.0), 1.65);
    float alpha = wisp * falloff * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

/**
 * Normal-blended dark interstellar dust filament shader using ridged FBM.
 */
export const DUST_CLOUD_FRAG_SHADER = `
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vSeed;
  uniform float uOpacity;
  ${FBM_GLSL_HELPERS}
  void main() {
    vec2 uv = vUv - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;
    float ang = vSeed * 0.9137;
    float ca = cos(ang);
    float sa = sin(ang);
    vec2 p = mat2(ca, -sa, sa, ca) * uv * vec2(4.4, 3.2) + vec2(vSeed * 2.3, -vSeed * 1.1);
    float n1 = fbm4(p);
    float n2 = fbm4(p * 1.9 + vec2(n1 * 1.4, n1 * 0.7));
    float ridge = 1.0 - abs(n1 * 2.0 - 1.0);
    float filament = pow(smoothstep(0.46, 0.78, ridge * 0.55 + n2 * 0.45), 1.85);
    float falloff = pow(max(0.0, 1.0 - d * 2.0), 1.8);
    float alpha = clamp(filament * falloff * uOpacity, 0.0, 0.36);
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

/**
 * Creates a camera-facing instanced billboard geometry from parallel typed arrays.
 */
export function createCloudBillboardGeometry(
  positions: Float32Array,
  colors: Float32Array,
  sizes: Float32Array,
  seeds: Float32Array,
  count: number
): THREE.InstancedBufferGeometry {
  const basePlane = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  const baseIndex = basePlane.getIndex();
  if (baseIndex) geo.setIndex(baseIndex.clone());
  geo.setAttribute('position', basePlane.getAttribute('position').clone());
  geo.setAttribute('uv', basePlane.getAttribute('uv').clone());
  basePlane.dispose();

  geo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(positions, 3));
  geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3));
  geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes, 1));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  geo.instanceCount = count;
  return geo;
}

/**
 * Normal-blended soft volumetric sector nebula shader so overlapping puffs
 * stay richly colored and never blow out to blinding white at oblique angles.
 */
export const SECTOR_NEBULA_FRAG_SHADER = `
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vSeed;
  uniform float uOpacity;
  ${FBM_GLSL_HELPERS}
  void main() {
    vec2 uv = vUv - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;
    float ang = vSeed * 0.6283185;
    float ca = cos(ang);
    float sa = sin(ang);
    vec2 p = mat2(ca, -sa, sa, ca) * uv * 3.8 + vec2(vSeed * 1.7, vSeed * 0.9);
    float n1 = fbm4(p);
    float n2 = fbm4(p * 1.75 + vec2(n1 * 1.3, -n1 * 0.8));
    float wisp = smoothstep(0.32, 0.72, n1 * 0.55 + n2 * 0.45);
    float falloff = pow(max(0.0, 1.0 - d * 2.0), 1.8);
    float alpha = clamp(wisp * falloff * uOpacity, 0.0, 0.22);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

export function createGasCloudMaterial(opacity = 0.22): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: CLOUD_BILLBOARD_VERT_SHADER,
    fragmentShader: GAS_CLOUD_FRAG_SHADER,
    uniforms: { uOpacity: { value: opacity } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

export function createSectorNebulaMaterial(opacity = 0.18): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: CLOUD_BILLBOARD_VERT_SHADER,
    fragmentShader: SECTOR_NEBULA_FRAG_SHADER,
    uniforms: { uOpacity: { value: opacity } },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
  });
}

export function createDustCloudMaterial(opacity = 0.24): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: CLOUD_BILLBOARD_VERT_SHADER,
    fragmentShader: DUST_CLOUD_FRAG_SHADER,
    uniforms: { uOpacity: { value: opacity } },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
  });
}
