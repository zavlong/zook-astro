/**
 * Zook Astro — Shared-Pipeline TSL Pass 1 Sky-Sphere Billboards (WebGPU / WGSL + WebGL2)
 *
 * Distant host stars, planets, and moons projected onto a fixed sky sphere
 * (`normalize(bodyPos - cameraPos) * skyRadius`) with `depthWrite: false`,
 * `depthTest: false`, and `AdditiveBlending`. Shares ONE module-cached WGSL
 * pipeline per capacity via `referenceBuffer` + `materialReference`.
 */

import * as THREE from 'three';
import { SpriteNodeMaterial } from 'three/webgpu';
import {
  Fn, If, referenceBuffer, instanceIndex, varying,
  uv, float, vec2, vec3, vec4, mix, clamp, smoothstep, abs, pow, exp,
  length, max, modelViewMatrix, cameraProjectionMatrix, screenSize,
} from 'three/tsl';
import type Node from 'three/src/nodes/core/Node.js';
import { mat4Element, matRef, refBufferElement } from './tslCompat';

export const DEFAULT_SKY_BILLBOARD_MAX_COUNT = 128;

/** `0` = planet/moon luminous point, `1` = host star glow + diffraction spikes. */
export type SkyBillboardKind = 0 | 1;

export interface TSLSkyBillboardOptions {
  maxCount?: number; minPixelSize?: number; maxPixelSize?: number; opacity?: number;
}

export interface TSLSkyBillboardHandle {
  sprite: THREE.Sprite;
  material: SpriteNodeMaterial;
  maxCount: number;
  positionAttribute: THREE.InstancedBufferAttribute;
  colorAttribute: THREE.InstancedBufferAttribute;
  sizeAttribute: THREE.InstancedBufferAttribute;
  alphaAttribute: THREE.InstancedBufferAttribute;
  kindAttribute: THREE.InstancedBufferAttribute;
  uniforms: { opacity: { value: number }; minPixelSize: { value: number }; maxPixelSize: { value: number } };
  updateSlot: (
    idx: number, x: number, y: number, z: number,
    r: number, g: number, b: number, sizePx: number, alpha: number, kind: number
  ) => void;
  commit: (activeCount: number) => void;
  dispose: () => void;
}

interface SkyBillboardPipeline {
  positionNode: Node<'vec3'>;
  scaleNode: Node<'vec2'>;
  colorNode: Node<'vec4'>;
}

const PIPELINE_CACHE = new Map<number, SkyBillboardPipeline>();

function getSkyBillboardPipeline(capacity: number): SkyBillboardPipeline {
  const cached = PIPELINE_CACHE.get(capacity);
  if (cached) return cached;

  const uPosSize = referenceBuffer('userData.posSize', 'vec4', capacity, null);
  const uColAlpha = referenceBuffer('userData.colAlpha', 'vec4', capacity, null);
  const uMeta = referenceBuffer('userData.meta', 'vec4', capacity, null);
  const uOpacity = matRef('userData.opacity', 'float');
  const uMinPx = matRef('userData.minPixelSize', 'float');
  const uMaxPx = matRef('userData.maxPixelSize', 'float');

  const positionNode = Fn(() => refBufferElement(uPosSize, instanceIndex).xyz)();
  const scaleNode = Fn(() => {
    const ps = refBufferElement(uPosSize, instanceIndex);
    const mvPos = modelViewMatrix.mul(vec4(ps.xyz, 1.0));
    const viewDepth = max(float(0.05), mvPos.z.negate());
    const desiredPx = ps.w.greaterThan(0.001).select(clamp(ps.w, uMinPx, uMaxPx), float(0.0));
    const projY = max(float(0.001), mat4Element(cameraProjectionMatrix, 1, 1));
    const worldSize = desiredPx.mul(viewDepth).mul(2.0).div(projY.mul(max(float(1.0), screenSize.y)));
    return vec2(worldSize, worldSize);
  })();

  const vColAlpha = varying(refBufferElement(uColAlpha, instanceIndex), 'vSkyBillboardColAlpha');
  const vKind = varying(refBufferElement(uMeta, instanceIndex).x, 'vSkyBillboardKind');

  const colorNode = Fn(() => {
    const p = uv().sub(vec2(0.5, 0.5));
    const d = length(p);
    const edgeMask = smoothstep(0.5, 0.44, d);
    const col = vec3(vColAlpha.xyz).toVar();
    const intensity = float(0.0).toVar();

    If(vKind.greaterThan(0.5), () => {
      const core = exp(d.mul(d).mul(-42.0));
      const halo = pow(max(float(0.0), float(1.0).sub(d.mul(2.0))), 2.4).mul(0.72);
      const spikeX = exp(abs(p.y).mul(-38.0)).mul(exp(abs(p.x).mul(-6.5))).mul(0.42);
      const spikeY = exp(abs(p.x).mul(-38.0)).mul(exp(abs(p.y).mul(-6.5))).mul(0.42);
      col.assign(mix(vColAlpha.xyz, vec3(1.0, 0.99, 0.96), core.mul(0.85)));
      intensity.assign(core.add(halo).add(spikeX).add(spikeY));
    }).Else(() => {
      const disc = smoothstep(0.32, 0.08, d);
      const core = exp(d.mul(d).mul(-26.0));
      const halo = exp(d.mul(d).mul(-12.0)).mul(0.32);
      col.assign(mix(vColAlpha.xyz, vec3(1.0, 1.0, 1.0), core.mul(0.38)));
      intensity.assign(disc.mul(0.85).add(halo));
    });

    return vec4(col, clamp(intensity.mul(edgeMask).mul(vColAlpha.w).mul(uOpacity), 0.0, 1.0));
  })();

  const pipeline: SkyBillboardPipeline = { positionNode, scaleNode, colorNode };
  PIPELINE_CACHE.set(capacity, pipeline);
  return pipeline;
}

const makePropRef = <T>(ud: Record<string, unknown>, key: string): { value: T } => ({
  get value(): T { return ud[key] as T; },
  set value(v: T) { ud[key] = v; },
});

export function createTSLSkyBillboard(options: TSLSkyBillboardOptions = {}): TSLSkyBillboardHandle {
  const maxCount = Math.max(1, Math.floor(options.maxCount ?? DEFAULT_SKY_BILLBOARD_MAX_COUNT));
  const pipeline = getSkyBillboardPipeline(maxCount);

  const material = new SpriteNodeMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  });
  const ud = material.userData;
  ud.opacity = options.opacity ?? 1.0;
  ud.minPixelSize = options.minPixelSize ?? 1.5;
  ud.maxPixelSize = options.maxPixelSize ?? 96.0;
  material.positionNode = pipeline.positionNode;
  material.scaleNode = pipeline.scaleNode;
  material.colorNode = pipeline.colorNode;

  const posSizeData = new Float32Array(maxCount * 4);
  const colAlphaData = new Float32Array(maxCount * 4);
  const metaData = new Float32Array(maxCount * 4);
  const positionArray = new Float32Array(maxCount * 3);
  const colorArray = new Float32Array(maxCount * 3);
  const sizeArray = new Float32Array(maxCount);
  const alphaArray = new Float32Array(maxCount);
  const kindArray = new Float32Array(maxCount);

  const dynAttr = (arr: Float32Array, itemSize: number) =>
    new THREE.InstancedBufferAttribute(arr, itemSize).setUsage(THREE.DynamicDrawUsage);
  const positionAttribute = dynAttr(positionArray, 3);
  const colorAttribute = dynAttr(colorArray, 3);
  const sizeAttribute = dynAttr(sizeArray, 1);
  const alphaAttribute = dynAttr(alphaArray, 1);
  const kindAttribute = dynAttr(kindArray, 1);

  const sprite = new THREE.Sprite(material);
  Object.assign(sprite.userData, { posSize: posSizeData, colAlpha: colAlphaData, meta: metaData });
  (sprite as THREE.Sprite & { count: number }).count = 0;
  sprite.visible = false;
  sprite.frustumCulled = false;
  sprite.raycast = () => null;

  const updateSlot = (
    idx: number, x: number, y: number, z: number,
    r: number, g: number, b: number, sizePx: number, alpha: number, kind: number
  ) => {
    if (idx < 0 || idx >= maxCount) return;
    const i3 = idx * 3;
    const i4 = idx * 4;
    positionArray[i3] = x; positionArray[i3 + 1] = y; positionArray[i3 + 2] = z;
    colorArray[i3] = r; colorArray[i3 + 1] = g; colorArray[i3 + 2] = b;
    sizeArray[idx] = sizePx; alphaArray[idx] = alpha; kindArray[idx] = kind;
    posSizeData[i4] = x; posSizeData[i4 + 1] = y; posSizeData[i4 + 2] = z; posSizeData[i4 + 3] = sizePx;
    colAlphaData[i4] = r; colAlphaData[i4 + 1] = g; colAlphaData[i4 + 2] = b; colAlphaData[i4 + 3] = alpha;
    metaData[i4] = kind;
  };

  const commit = (activeCount: number) => {
    const safeCount = Math.max(0, Math.min(maxCount, Math.floor(activeCount)));
    (sprite as THREE.Sprite & { count: number }).count = safeCount;
    sprite.visible = safeCount > 0;
    positionAttribute.needsUpdate = colorAttribute.needsUpdate = sizeAttribute.needsUpdate =
      alphaAttribute.needsUpdate = kindAttribute.needsUpdate = true;
  };

  return {
    sprite, material, maxCount,
    positionAttribute, colorAttribute, sizeAttribute, alphaAttribute, kindAttribute,
    uniforms: { opacity: makePropRef<number>(ud, 'opacity'), minPixelSize: makePropRef<number>(ud, 'minPixelSize'), maxPixelSize: makePropRef<number>(ud, 'maxPixelSize') },
    updateSlot, commit,
    // Never dispose `sprite.geometry`: THREE.Sprite shares a module-level default geometry.
    dispose: () => material.dispose(),
  };
}
