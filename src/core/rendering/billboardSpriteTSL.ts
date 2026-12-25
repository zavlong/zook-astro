/**
 * Zook Astro — Shared WebGPU / TSL Instanced Billboard & Screen-Space Sprite Helpers
 *
 * WebGPU `THREE.Points` always rasterizes at 1×1 px (`gl_PointSize` does not exist
 * in WGSL). All sized point-sprite layers (stars, nebulae, black holes, colony icons,
 * planetary nebula icons) render as instanced unit quads (`PlaneGeometry(1, 1)`)
 * expanded in clip-space inside `material.vertexNode`, matching `gl_PointSize` 1:1.
 */

import * as THREE from 'three';
import type { MeshBasicNodeMaterial, Node } from 'three/webgpu';
import {
  attribute,
  cameraProjectionMatrix,
  clamp,
  float,
  max,
  modelViewMatrix,
  positionLocal,
  uniform,
  vec2,
  vec4,
  type ShaderNodeObject,
} from 'three/tsl';

export interface InstancedAttrSpec {
  data: Float32Array;
  itemSize: number;
}

/**
 * Builds an `InstancedBufferGeometry` from a unit `PlaneGeometry(1, 1)` spanning
 * `[-0.5, +0.5]` in XY with `+Y` up in both `position` and `uv`.
 */
export function createInstancedBillboardGeo(
  count: number,
  attrs: Record<string, InstancedAttrSpec>
): THREE.InstancedBufferGeometry {
  const basePlane = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  const baseIndex = basePlane.getIndex();
  if (baseIndex) geo.setIndex(baseIndex.clone());
  geo.setAttribute('position', basePlane.getAttribute('position').clone());
  geo.setAttribute('uv', basePlane.getAttribute('uv').clone());
  basePlane.dispose();

  for (const [name, spec] of Object.entries(attrs)) {
    geo.setAttribute(name, new THREE.InstancedBufferAttribute(spec.data, spec.itemSize));
  }
  geo.instanceCount = count;
  return geo;
}

/**
 * Builds an `InstancedBufferGeometry` of unit spheres with per-instance `aCenter`,
 * `aScale`, and `aColor` attributes for territory bubbles & boundary shells.
 */
export function createInstancedSphereGeo(
  items: ReadonlyArray<{ x: number; y: number; z: number; r: number; color: string }>,
  widthSegs: number,
  heightSegs: number
): THREE.InstancedBufferGeometry {
  const base = new THREE.SphereGeometry(1, widthSegs, heightSegs);
  const geo = new THREE.InstancedBufferGeometry();
  const baseIndex = base.getIndex();
  if (baseIndex) geo.setIndex(baseIndex.clone());
  geo.setAttribute('position', base.getAttribute('position').clone());
  const normalAttr = base.getAttribute('normal');
  if (normalAttr) geo.setAttribute('normal', normalAttr.clone());
  base.dispose();

  const count = items.length;
  const centers = new Float32Array(count * 3);
  const scales = new Float32Array(count);
  const colors = new Float32Array(count * 3);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const it = items[i];
    centers[i * 3] = it.x;
    centers[i * 3 + 1] = it.y;
    centers[i * 3 + 2] = it.z;
    scales[i] = it.r;
    tmpCol.set(it.color);
    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }

  geo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3));
  geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 1));
  geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3));
  geo.instanceCount = count;
  return geo;
}

export interface ScreenSpriteVertexOptions {
  centerAttr?: string;
  sizeNode: ShaderNodeObject<Node>;
  minDist: number;
  sizeScale: number;
  minPx: number | ShaderNodeObject<Node>;
  maxPx: number | ShaderNodeObject<Node>;
  pixelRatioU: ReturnType<typeof uniform<number>>;
  viewportSizeU: ReturnType<typeof uniform<THREE.Vector2>>;
  yOffsetPxNode?: (pxSize: ShaderNodeObject<Node>) => ShaderNodeObject<Node>;
}

/**
 * Assigns a screen-space billboard `vertexNode` that sizes each instanced quad in
 * physical framebuffer pixels identically to legacy `gl_PointSize`.
 */
export function applyScreenSpriteVertexNode(
  mat: MeshBasicNodeMaterial,
  opts: ScreenSpriteVertexOptions
): void {
  const aCenter = attribute(opts.centerAttr ?? 'aCenter', 'vec3');
  const mvCenter = modelViewMatrix.mul(vec4(aCenter, 1.0));
  const clipCenter = cameraProjectionMatrix.mul(mvCenter);
  const dist = max(float(opts.minDist), mvCenter.z.negate());
  const pxSize = clamp(
    opts.sizeNode.mul(opts.pixelRatioU).mul(float(opts.sizeScale).div(dist)),
    opts.minPx,
    opts.maxPx
  );
  const yShift = opts.yOffsetPxNode ? opts.yOffsetPxNode(pxSize) : float(0.0);
  const ndcOff = vec2(
    positionLocal.x.mul(pxSize).mul(2.0).div(max(float(1.0), opts.viewportSizeU.x)),
    positionLocal.y.mul(pxSize).add(yShift).mul(2.0).div(max(float(1.0), opts.viewportSizeU.y))
  );
  mat.vertexNode = vec4(clipCenter.xy.add(ndcOff.mul(clipCenter.w)), clipCenter.z, clipCenter.w);
}
