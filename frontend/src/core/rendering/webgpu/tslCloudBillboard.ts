/**
 * Zook Astro — TSL 3D Volumetric Gas & Dust Cloud Billboards (WebGPU)
 *
 * 1:1 TSL replacement for `cloudBillboard3D.ts`. Builds camera-facing instanced
 * quad billboards with domain-warped 4-octave fBm shaders (additive luminous
 * emission gas clouds and normal-blended ridged interstellar dust filaments)
 * compiling natively to WGSL on WebGPU and falling back cleanly to WebGL2.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  Discard,
  uniform,
  attribute,
  uv,
  float,
  vec2,
  vec4,
  abs,
  sin,
  cos,
  pow,
  max,
  clamp,
  smoothstep,
  length,
  positionLocal,
  modelViewMatrix,
  cameraProjectionMatrix,
} from 'three/tsl';
import type UniformNode from 'three/src/nodes/core/UniformNode.js';
import { tslFbm2D } from './tslNoise';

export interface TSLCloudMaterialHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    opacity: UniformNode<number>;
  };
  setOpacity: (opacity: number) => void;
  dispose: () => void;
}

/**
 * Creates a camera-facing instanced billboard geometry from parallel typed arrays.
 * Matches `createCloudBillboardGeometry` in `cloudBillboard3D.ts` for drop-in migration.
 */
export function createTSLCloudBillboardGeometry(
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

function buildBillboardVertexNode() {
  return Fn(() => {
    const aCenter = attribute('aCenter', 'vec3');
    const aSize = attribute('aSize', 'float');
    const mvCenter = modelViewMatrix.mul(vec4(aCenter, 1.0));
    const offsetXy = mvCenter.xy.add(positionLocal.xy.mul(aSize));
    return cameraProjectionMatrix.mul(vec4(offsetXy, mvCenter.z, mvCenter.w));
  })();
}

/**
 * Additive luminous emission gas cloud billboard TSL material.
 * Outputs non-premultiplied `vec4(aColor, alpha)` because Three.js
 * `AdditiveBlending` already multiplies RGB by `SRC_ALPHA`.
 */
export function createTSLGasCloudMaterial(opacity = 0.22): TSLCloudMaterialHandle {
  const uOpacity = uniform(opacity);
  const aColor = attribute('aColor', 'vec3');
  const aSeed = attribute('aSeed', 'float');

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  material.vertexNode = buildBillboardVertexNode();

  material.colorNode = Fn(() => {
    const pUv = uv().sub(vec2(0.5, 0.5));
    const d = length(pUv);
    If(d.greaterThan(0.5), () => {
      Discard();
    });

    const ang = aSeed.mul(0.6283185);
    const ca = cos(ang);
    const sa = sin(ang);
    const rotUv = vec2(
      pUv.x.mul(ca).sub(pUv.y.mul(sa)),
      pUv.x.mul(sa).add(pUv.y.mul(ca))
    );
    const p = rotUv.mul(3.8).add(vec2(aSeed.mul(1.7), aSeed.mul(0.9)));
    const n1 = tslFbm2D(p);
    const n2 = tslFbm2D(p.mul(1.75).add(vec2(n1.mul(1.3), n1.mul(-0.8))));
    const wisp = smoothstep(0.3, 0.66, n1.mul(0.55).add(n2.mul(0.45)));
    const falloff = pow(max(float(0.0), float(1.0).sub(d.mul(2.0))), 1.65);
    const alpha = wisp.mul(falloff).mul(uOpacity);

    If(alpha.lessThan(0.004), () => {
      Discard();
    });
    return vec4(aColor, clamp(alpha, 0.0, 1.0));
  })();

  return {
    material,
    uniforms: { opacity: uOpacity },
    setOpacity: (v: number) => {
      uOpacity.value = v;
    },
    dispose: () => material.dispose(),
  };
}

/**
 * Normal-blended dark interstellar dust filament billboard TSL material using ridged fBm.
 */
export function createTSLDustCloudMaterial(opacity = 0.24): TSLCloudMaterialHandle {
  const uOpacity = uniform(opacity);
  const aColor = attribute('aColor', 'vec3');
  const aSeed = attribute('aSeed', 'float');

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
  });

  material.vertexNode = buildBillboardVertexNode();

  material.colorNode = Fn(() => {
    const pUv = uv().sub(vec2(0.5, 0.5));
    const d = length(pUv);
    If(d.greaterThan(0.5), () => {
      Discard();
    });

    const ang = aSeed.mul(0.9137);
    const ca = cos(ang);
    const sa = sin(ang);
    const rotUv = vec2(
      pUv.x.mul(ca).sub(pUv.y.mul(sa)),
      pUv.x.mul(sa).add(pUv.y.mul(ca))
    );
    const p = rotUv.mul(vec2(4.4, 3.2)).add(vec2(aSeed.mul(2.3), aSeed.mul(-1.1)));
    const n1 = tslFbm2D(p);
    const n2 = tslFbm2D(p.mul(1.9).add(vec2(n1.mul(1.4), n1.mul(0.7))));
    const ridge = float(1.0).sub(abs(n1.mul(2.0).sub(1.0)));
    const filament = pow(smoothstep(0.46, 0.78, ridge.mul(0.55).add(n2.mul(0.45))), 1.85);
    const falloff = pow(max(float(0.0), float(1.0).sub(d.mul(2.0))), 1.8);
    const alpha = clamp(filament.mul(falloff).mul(uOpacity), 0.0, 0.36);

    If(alpha.lessThan(0.008), () => {
      Discard();
    });
    return vec4(aColor, alpha);
  })();

  return {
    material,
    uniforms: { opacity: uOpacity },
    setOpacity: (v: number) => {
      uOpacity.value = v;
    },
    dispose: () => material.dispose(),
  };
}
