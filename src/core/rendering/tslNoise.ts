/**
 * Zook Astro — Shared TSL Procedural Noise Helpers (`three/tsl`)
 *
 * Compiles natively to WGSL (WebGPU) and GLSL3 (WebGL2 fallback).
 */

import {
  dot,
  float,
  floor,
  fract,
  Fn,
  mix,
  sin,
  vec2,
  vec3,
  type ShaderNodeObject,
} from 'three/tsl';
import type { Node } from 'three/webgpu';

const hash31Node = Fn(([p]: [ShaderNodeObject<Node>]) => {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453123));
});

const vnoise3Fn = Fn(([pImmutable]: [ShaderNodeObject<Node>]) => {
  const i = floor(pImmutable);
  const fRaw = fract(pImmutable);
  const f = fRaw.mul(fRaw).mul(float(3.0).sub(fRaw.mul(2.0)));

  const n000 = hash31Node(i);
  const n100 = hash31Node(i.add(vec3(1.0, 0.0, 0.0)));
  const n010 = hash31Node(i.add(vec3(0.0, 1.0, 0.0)));
  const n110 = hash31Node(i.add(vec3(1.0, 1.0, 0.0)));
  const n001 = hash31Node(i.add(vec3(0.0, 0.0, 1.0)));
  const n101 = hash31Node(i.add(vec3(1.0, 0.0, 1.0)));
  const n011 = hash31Node(i.add(vec3(0.0, 1.0, 1.0)));
  const n111 = hash31Node(i.add(vec3(1.0, 1.0, 1.0)));

  const nx00 = mix(n000, n100, f.x);
  const nx10 = mix(n010, n110, f.x);
  const nx01 = mix(n001, n101, f.x);
  const nx11 = mix(n011, n111, f.x);

  const nxy0 = mix(nx00, nx10, f.y);
  const nxy1 = mix(nx01, nx11, f.y);

  return mix(nxy0, nxy1, f.z);
});

export function tslFbm3(
  p: ShaderNodeObject<Node>,
  octaves = 4
): ShaderNodeObject<Node> {
  const count = Math.max(1, Math.min(4, Math.round(octaves)));
  let sum = vnoise3Fn(p).mul(0.5);
  let amp = 0.25;
  let freq = 2.02;
  let norm = 0.5;
  for (let i = 1; i < count; i++) {
    sum = sum.add(vnoise3Fn(p.mul(freq)).mul(amp));
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum.div(norm).clamp(0.0, 1.0);
}

export function tslHash21(p: ShaderNodeObject<Node>): ShaderNodeObject<Node> {
  const q = fract(p.mul(vec2(234.34, 435.345)));
  const r = q.add(dot(q, q.add(34.23)));
  return fract(r.x.mul(r.y));
}

export function tslHash11(n: ShaderNodeObject<Node>): ShaderNodeObject<Node> {
  return fract(sin(n).mul(43758.5453));
}
