/**
 * Zook Astro — WebGPU / TSL NodeMaterial Builders for 3D Galaxy View
 *
 * Pure rendering module (`three/webgpu` + `three/tsl`) replacing legacy
 * GLSL `THREE.Points` shaders with screen-space instanced sprite quads.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  abs,
  attribute,
  clamp,
  exp,
  float,
  length,
  max,
  mix,
  pow,
  step,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import { applyScreenSpriteVertexNode } from '../../../core/rendering/billboardSpriteTSL';

export interface GalaxySpriteMaterialHandle {
  mat: MeshBasicNodeMaterial;
  uOpacity: ReturnType<typeof uniform<number>>;
  uPixelRatio: ReturnType<typeof uniform<number>>;
  uViewportSize: ReturnType<typeof uniform<THREE.Vector2>>;
  dispose: () => void;
}

export function createGalaxyStarMaterial(
  pixelRatio: number,
  viewportW: number,
  viewportH: number
): GalaxySpriteMaterialHandle {
  const uOpacity = uniform(1.0);
  const uPixelRatio = uniform(pixelRatio);
  const uViewportSize = uniform(new THREE.Vector2(viewportW, viewportH));
  const aColor = attribute('aColor', 'vec3');
  const aSize = attribute('aSize', 'float');

  const centered = uv().sub(vec2(0.5));
  const d = length(centered);
  const inDisc = step(d, float(0.5));
  const core = exp(d.mul(d).mul(-28.0));
  const halo = pow(max(1e-4, float(1.0).sub(d.mul(2.0))), 2.2).mul(0.65);
  const col = mix(aColor, vec3(1.0), core.mul(0.52));
  const alpha = inDisc.mul(core.add(halo)).mul(uOpacity);

  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  applyScreenSpriteVertexNode(mat, {
    sizeNode: aSize,
    minDist: 12.0,
    sizeScale: 340.0,
    minPx: 1.4,
    maxPx: 28.0,
    pixelRatioU: uPixelRatio,
    viewportSizeU: uViewportSize,
  });
  mat.colorNode = col.mul(alpha);
  mat.opacityNode = alpha.mul(step(float(0.004), alpha));
  return { mat, uOpacity, uPixelRatio, uViewportSize, dispose: () => mat.dispose() };
}

export function createGalaxyGlowMaterial(
  pixelRatio: number,
  viewportW: number,
  viewportH: number
): GalaxySpriteMaterialHandle {
  const uOpacity = uniform(0.25);
  const uPixelRatio = uniform(pixelRatio);
  const uViewportSize = uniform(new THREE.Vector2(viewportW, viewportH));
  const aColor = attribute('aColor', 'vec3');
  const aSize = attribute('aSize', 'float');

  const centered = uv().sub(vec2(0.5));
  const d = length(centered);
  const inDisc = step(d, float(0.5));
  const falloff = pow(max(1e-4, float(1.0).sub(d.mul(2.0))), 2.4);
  const alpha = inDisc.mul(falloff).mul(uOpacity).mul(0.11);

  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  applyScreenSpriteVertexNode(mat, {
    sizeNode: aSize,
    minDist: 20.0,
    sizeScale: 380.0,
    minPx: 6.0,
    maxPx: 260.0,
    pixelRatioU: uPixelRatio,
    viewportSizeU: uViewportSize,
  });
  mat.colorNode = aColor;
  mat.opacityNode = alpha.mul(step(float(0.002), alpha));
  return { mat, uOpacity, uPixelRatio, uViewportSize, dispose: () => mat.dispose() };
}

export function createGalaxyNebulaGlowMaterial(
  pixelRatio: number,
  viewportW: number,
  viewportH: number
): GalaxySpriteMaterialHandle {
  const uOpacity = uniform(0.75);
  const uPixelRatio = uniform(pixelRatio);
  const uViewportSize = uniform(new THREE.Vector2(viewportW, viewportH));
  const aColor = attribute('aColor', 'vec3');
  const aSize = attribute('aSize', 'float');

  const centered = uv().sub(vec2(0.5));
  const d = length(centered);
  const inDisc = step(d, float(0.5));
  const core = exp(d.mul(d).mul(-18.0));
  const halo = pow(max(1e-4, float(1.0).sub(d.mul(2.0))), 1.9);
  const col = mix(aColor, vec3(1.0, 0.74, 0.96), core.mul(0.30));
  const alpha = inDisc.mul(clamp(core.mul(0.56).add(halo.mul(0.28)).mul(uOpacity), 0.0, 0.92));

  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  applyScreenSpriteVertexNode(mat, {
    sizeNode: aSize,
    minDist: 20.0,
    sizeScale: 390.0,
    minPx: 8.0,
    maxPx: 220.0,
    pixelRatioU: uPixelRatio,
    viewportSizeU: uViewportSize,
  });
  mat.colorNode = col.mul(alpha);
  mat.opacityNode = alpha.mul(step(float(0.004), alpha));
  return { mat, uOpacity, uPixelRatio, uViewportSize, dispose: () => mat.dispose() };
}

export function createGalaxyGiantMaterial(
  pixelRatio: number,
  viewportW: number,
  viewportH: number
): GalaxySpriteMaterialHandle {
  const uOpacity = uniform(1.0);
  const uPixelRatio = uniform(pixelRatio);
  const uViewportSize = uniform(new THREE.Vector2(viewportW, viewportH));
  const aColor = attribute('aColor', 'vec3');
  const aSize = attribute('aSize', 'float');

  const centered = uv().sub(vec2(0.5));
  const d = length(centered);
  const inDisc = step(d, float(0.5));
  const core = exp(d.mul(d).mul(-42.0));
  const spikeX = exp(abs(centered.y).mul(-32.0)).mul(exp(abs(centered.x).mul(-6.5))).mul(0.55);
  const spikeY = exp(abs(centered.x).mul(-32.0)).mul(exp(abs(centered.y).mul(-6.5))).mul(0.55);
  const intensity = inDisc.mul(core.add(spikeX).add(spikeY)).mul(uOpacity);
  const col = mix(aColor, vec3(1.0), core.mul(0.8));

  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  applyScreenSpriteVertexNode(mat, {
    sizeNode: aSize,
    minDist: 12.0,
    sizeScale: 340.0,
    minPx: 1.4,
    maxPx: 28.0,
    pixelRatioU: uPixelRatio,
    viewportSizeU: uViewportSize,
  });
  mat.colorNode = col.mul(intensity);
  mat.opacityNode = intensity.mul(step(float(0.004), intensity));
  return { mat, uOpacity, uPixelRatio, uViewportSize, dispose: () => mat.dispose() };
}
