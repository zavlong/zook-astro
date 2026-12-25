/**
 * Zook Astro — Shared TSL Procedural Noise Helpers (`three/tsl`)
 *
 * Compiles natively to WGSL (WebGPU) and GLSL3 (WebGL2 fallback).
 */

import {
  dot,
  float,
  fract,
  mx_fractal_noise_float,
  sin,
  vec2,
  type ShaderNodeObject,
} from 'three/tsl';
import type { Node } from 'three/webgpu';

export function tslFbm3(
  p: ShaderNodeObject<Node>,
  octaves = 4
): ShaderNodeObject<Node> {
  return mx_fractal_noise_float(p, float(octaves), float(2.0), float(0.5))
    .mul(0.5)
    .add(0.5)
    .clamp(0.0, 1.0);
}

export function tslHash21(p: ShaderNodeObject<Node>): ShaderNodeObject<Node> {
  const q = fract(p.mul(vec2(234.34, 435.345)));
  const r = q.add(dot(q, q.add(34.23)));
  return fract(r.x.mul(r.y));
}

export function tslHash11(n: ShaderNodeObject<Node>): ShaderNodeObject<Node> {
  return fract(sin(n).mul(43758.5453));
}
