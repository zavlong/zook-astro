/**
 * Zook Astro — Shared 3D Volumetric Cloud Billboard NodeMaterial Library (WebGPU / TSL)
 *
 * Pure rendering layer: builds camera-facing instanced quad billboards with
 * properly normalized domain-warped FBM TSL shaders so gas & dark dust clouds
 * never suffer from hardware `gl_PointSize` caps or additive alpha-squaring.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  abs,
  attribute,
  cameraViewMatrix,
  clamp,
  cos,
  float,
  length,
  max,
  positionLocal,
  pow,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import { tslFbm3 } from './tslNoise';

export interface CloudNodeMaterialHandle {
  mat: MeshBasicNodeMaterial;
  uOpacity: ReturnType<typeof uniform<number>>;
  dispose: () => void;
}

function buildWorldBillboardPos() {
  const aCenter = attribute('aCenter', 'vec3');
  const aSize = attribute('aSize', 'float');
  const camRight = vec3(
    cameraViewMatrix.element(0).x,
    cameraViewMatrix.element(1).x,
    cameraViewMatrix.element(2).x
  );
  const camUp = vec3(
    cameraViewMatrix.element(0).y,
    cameraViewMatrix.element(1).y,
    cameraViewMatrix.element(2).y
  );
  return aCenter
    .add(camRight.mul(positionLocal.x.mul(aSize)))
    .add(camUp.mul(positionLocal.y.mul(aSize)));
}

function rotate2D(p: ReturnType<typeof vec2>, ang: ReturnType<typeof float>) {
  const ca = cos(ang);
  const sa = sin(ang);
  return vec2(p.x.mul(ca).sub(p.y.mul(sa)), p.x.mul(sa).add(p.y.mul(ca)));
}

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
 * Additive luminous emission gas cloud material.
 */
export function createGasCloudMaterial(opacity = 0.22): CloudNodeMaterialHandle {
  const uOpacity = uniform(opacity);
  const aColor = attribute('aColor', 'vec3');
  const aSeed = attribute('aSeed', 'float');
  const centered = uv().sub(vec2(0.5));
  const d = length(centered);
  const inDisc = step(d, float(0.5));

  const p = rotate2D(centered, aSeed.mul(0.6283185))
    .mul(3.8)
    .add(vec2(aSeed.mul(1.7), aSeed.mul(0.9)));
  const n1 = tslFbm3(vec3(p.x, p.y, aSeed.mul(0.37)), 4);
  const n2 = tslFbm3(
    vec3(p.x.mul(1.75).add(n1.mul(1.3)), p.y.mul(1.75).sub(n1.mul(0.8)), aSeed.mul(0.53).add(3.1)),
    3
  );
  const wisp = smoothstep(0.30, 0.66, n1.mul(0.55).add(n2.mul(0.45)));
  const falloff = pow(max(1e-4, float(1.0).sub(d.mul(2.0))), 1.65);
  const alpha = inDisc.mul(wisp).mul(falloff).mul(uOpacity);

  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  mat.positionNode = buildWorldBillboardPos();
  mat.colorNode = aColor;
  mat.opacityNode = alpha.mul(step(float(0.004), alpha));
  return { mat, uOpacity, dispose: () => mat.dispose() };
}

/**
 * Normal-blended soft volumetric sector nebula material so overlapping puffs
 * stay richly colored and never blow out to blinding white at oblique angles.
 */
export function createSectorNebulaMaterial(opacity = 0.18): CloudNodeMaterialHandle {
  const uOpacity = uniform(opacity);
  const aColor = attribute('aColor', 'vec3');
  const aSeed = attribute('aSeed', 'float');
  const centered = uv().sub(vec2(0.5));
  const d = length(centered);
  const inDisc = step(d, float(0.5));

  const p = rotate2D(centered, aSeed.mul(0.6283185))
    .mul(3.8)
    .add(vec2(aSeed.mul(1.7), aSeed.mul(0.9)));
  const n1 = tslFbm3(vec3(p.x, p.y, aSeed.mul(0.41)), 4);
  const n2 = tslFbm3(
    vec3(p.x.mul(1.75).add(n1.mul(1.3)), p.y.mul(1.75).sub(n1.mul(0.8)), aSeed.mul(0.61).add(1.9)),
    3
  );
  const wisp = smoothstep(0.32, 0.72, n1.mul(0.55).add(n2.mul(0.45)));
  const falloff = pow(max(1e-4, float(1.0).sub(d.mul(2.0))), 1.8);
  const alpha = inDisc.mul(clamp(wisp.mul(falloff).mul(uOpacity), 0.0, 0.22));

  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
  });
  mat.positionNode = buildWorldBillboardPos();
  mat.colorNode = aColor;
  mat.opacityNode = alpha.mul(step(float(0.004), alpha));
  return { mat, uOpacity, dispose: () => mat.dispose() };
}

/**
 * Normal-blended dark interstellar dust filament material using ridged FBM.
 */
export function createDustCloudMaterial(opacity = 0.24): CloudNodeMaterialHandle {
  const uOpacity = uniform(opacity);
  const aColor = attribute('aColor', 'vec3');
  const aSeed = attribute('aSeed', 'float');
  const centered = uv().sub(vec2(0.5));
  const d = length(centered);
  const inDisc = step(d, float(0.5));

  const p = rotate2D(centered, aSeed.mul(0.9137))
    .mul(vec2(4.4, 3.2))
    .add(vec2(aSeed.mul(2.3), aSeed.mul(-1.1)));
  const n1 = tslFbm3(vec3(p.x, p.y, aSeed.mul(0.29)), 4);
  const n2 = tslFbm3(
    vec3(p.x.mul(1.9).add(n1.mul(1.4)), p.y.mul(1.9).add(n1.mul(0.7)), aSeed.mul(0.47).add(5.2)),
    3
  );
  const ridge = float(1.0).sub(abs(n1.mul(2.0).sub(1.0)));
  const filament = pow(max(1e-4, smoothstep(0.46, 0.78, ridge.mul(0.55).add(n2.mul(0.45)))), 1.85);
  const falloff = pow(max(1e-4, float(1.0).sub(d.mul(2.0))), 1.8);
  const alpha = inDisc.mul(clamp(filament.mul(falloff).mul(uOpacity), 0.0, 0.36));

  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
  });
  mat.positionNode = buildWorldBillboardPos();
  mat.colorNode = aColor;
  mat.opacityNode = alpha.mul(step(float(0.008), alpha));
  return { mat, uOpacity, dispose: () => mat.dispose() };
}
