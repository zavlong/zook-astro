/**
 * Zook Astro — Shared TSL Procedural Noise Library (WebGPU / WGSL + WebGL2)
 *
 * Pure TSL node functions (`Fn`) for 2D/3D hashing, value noise, multi-octave
 * fBm, and 3D Ashima/Gustavson Simplex noise. Shared across all planetary,
 * stellar, nebula, cloud, and black-hole NodeMaterials.
 */

import {
  Fn,
  abs,
  dot,
  floor,
  fract,
  max,
  min,
  mix,
  mod,
  step,
  vec2,
  vec3,
  vec4,
  float,
} from 'three/tsl';
import type Node from 'three/src/nodes/core/Node.js';

export type TSLNode<T = unknown> = Node<T>;

/**
 * Fast 2D -> float hash matching legacy GLSL `hash21`.
 */
export const tslHash21 = Fn(([pIn]: [Node<'vec2'>]) => {
  const p = fract(vec2(pIn).mul(vec2(123.34, 456.21))).toVar();
  p.addAssign(dot(p, p.add(45.32)));
  return fract(p.x.mul(p.y));
});

/**
 * Fast 3D -> float hash matching legacy GLSL `hash31` / `hash13`.
 */
export const tslHash31 = Fn(([pIn]: [Node<'vec3'>]) => {
  const p = fract(vec3(pIn).mul(0.1031)).toVar();
  p.addAssign(dot(p, p.zyx.add(31.32)));
  return fract(p.x.add(p.y).mul(p.z));
});

/**
 * Smooth cubic 2D value noise in [0, 1].
 */
export const tslValueNoise2D = Fn(([pIn]: [Node<'vec2'>]) => {
  const p = vec2(pIn);
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  const a = tslHash21(i);
  const b = tslHash21(i.add(vec2(1.0, 0.0)));
  const c = tslHash21(i.add(vec2(0.0, 1.0)));
  const d = tslHash21(i.add(vec2(1.0, 1.0)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
});

/**
 * Smooth cubic 3D value noise in [0, 1].
 */
export const tslValueNoise3D = Fn(([pIn]: [Node<'vec3'>]) => {
  const p = vec3(pIn);
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));

  const n000 = tslHash31(i);
  const n100 = tslHash31(i.add(vec3(1.0, 0.0, 0.0)));
  const n010 = tslHash31(i.add(vec3(0.0, 1.0, 0.0)));
  const n110 = tslHash31(i.add(vec3(1.0, 1.0, 0.0)));
  const n001 = tslHash31(i.add(vec3(0.0, 0.0, 1.0)));
  const n101 = tslHash31(i.add(vec3(1.0, 0.0, 1.0)));
  const n011 = tslHash31(i.add(vec3(0.0, 1.0, 1.0)));
  const n111 = tslHash31(i.add(vec3(1.0, 1.0, 1.0)));

  const nx00 = mix(n000, n100, u.x);
  const nx10 = mix(n010, n110, u.x);
  const nx01 = mix(n001, n101, u.x);
  const nx11 = mix(n011, n111, u.x);

  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
});

/**
 * Rotates a 2D vector by the classic fBm octave matrix [[0.8, 0.6], [-0.6, 0.8]].
 */
function rotateOctave2D(p: Node<'vec2'>, scale: number): Node<'vec2'> {
  const rx = p.x.mul(0.8).sub(p.y.mul(0.6));
  const ry = p.x.mul(0.6).add(p.y.mul(0.8));
  return vec2(rx, ry).mul(scale);
}

/**
 * 4-octave rotated 2D fBm matching `cloudBillboard3D` & relativistic jet shaders.
 */
export const tslFbm2D = Fn(([pIn]: [Node<'vec2'>]) => {
  const p0 = vec2(pIn);
  const p1 = rotateOctave2D(p0, 2.05);
  const p2 = rotateOctave2D(p1, 2.05);
  const p3 = rotateOctave2D(p2, 2.05);

  return tslValueNoise2D(p0)
    .mul(0.5)
    .add(tslValueNoise2D(p1).mul(0.25))
    .add(tslValueNoise2D(p2).mul(0.125))
    .add(tslValueNoise2D(p3).mul(0.0625));
});

/**
 * 5-octave rotated 2D fBm matching relativistic black-hole accretion disk detail.
 */
export const tslFbm2D5 = Fn(([pIn]: [Node<'vec2'>]) => {
  const p0 = vec2(pIn);
  const p1 = rotateOctave2D(p0, 2.04);
  const p2 = rotateOctave2D(p1, 2.04);
  const p3 = rotateOctave2D(p2, 2.04);
  const p4 = rotateOctave2D(p3, 2.04);

  return tslValueNoise2D(p0)
    .mul(0.5)
    .add(tslValueNoise2D(p1).mul(0.25))
    .add(tslValueNoise2D(p2).mul(0.125))
    .add(tslValueNoise2D(p3).mul(0.0625))
    .add(tslValueNoise2D(p4).mul(0.03125));
});

/**
 * Fast 3-octave 3D fBm for high-FPS real-time Orrery stars & planets.
 * Cuts WGSL shader compile size and ALU cost ~25–35% vs 4-octave fBm.
 */
export const tslFbm3D3 = Fn(([pIn]: [Node<'vec3'>]) => {
  const shift = vec3(13.1, 7.7, 5.3);
  const p0 = vec3(pIn);
  const p1 = p0.mul(2.07).add(shift);
  const p2 = p1.mul(2.07).add(shift);

  return tslValueNoise3D(p0)
    .mul(0.5714)
    .add(tslValueNoise3D(p1).mul(0.2857))
    .add(tslValueNoise3D(p2).mul(0.1429));
});

/**
 * 4-octave 3D fBm matching stellar, planetary, brown-dwarf, and planetary-nebula shaders.
 */
export const tslFbm3D = Fn(([pIn]: [Node<'vec3'>]) => {
  const shift = vec3(13.1, 7.7, 5.3);
  const p0 = vec3(pIn);
  const p1 = p0.mul(2.07).add(shift);
  const p2 = p1.mul(2.07).add(shift);
  const p3 = p2.mul(2.07).add(shift);

  return tslValueNoise3D(p0)
    .mul(0.5)
    .add(tslValueNoise3D(p1).mul(0.25))
    .add(tslValueNoise3D(p2).mul(0.125))
    .add(tslValueNoise3D(p3).mul(0.0625));
});

const permute4 = Fn(([xIn]: [Node<'vec4'>]) => {
  const x = vec4(xIn);
  return mod(x.mul(34.0).add(1.0).mul(x), 289.0);
});

const taylorInvSqrt4 = Fn(([rIn]: [Node<'vec4'>]) => {
  return float(1.79284291400159).sub(vec4(rIn).mul(0.85373472095314));
});

/**
 * 3D Ashima/Gustavson Simplex Noise in [-1, 1], matching `StarShaderMaterial.ts`.
 */
export const tslSimplex3D = Fn(([vIn]: [Node<'vec3'>]) => {
  const v = vec3(vIn);
  const C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const D = vec4(0.0, 0.5, 1.0, 2.0);

  const i = floor(v.add(dot(v, C.yyy))).toVar();
  const x0 = v.sub(i).add(dot(i, C.xxx));

  const g = step(x0.yzx, x0.xyz);
  const l = float(1.0).sub(g);
  const i1 = min(g.xyz, l.zxy);
  const i2 = max(g.xyz, l.zxy);

  const x1 = x0.sub(i1).add(C.xxx);
  const x2 = x0.sub(i2).add(C.xxx.mul(2.0));
  const x3 = x0.sub(1.0).add(C.xxx.mul(3.0));

  i.assign(mod(i, 289.0));
  const p = permute4(
    permute4(
      permute4(i.z.add(vec4(0.0, i1.z, i2.z, 1.0)))
        .add(i.y.add(vec4(0.0, i1.y, i2.y, 1.0)))
    ).add(i.x.add(vec4(0.0, i1.x, i2.x, 1.0)))
  );

  const n_ = float(0.142857142857);
  const ns = D.wyz.mul(n_).sub(D.xzx);

  const j = p.sub(floor(p.mul(ns.z).mul(ns.z)).mul(49.0));
  const x_ = floor(j.mul(ns.z));
  const y_ = floor(j.sub(x_.mul(7.0)));

  const x = x_.mul(ns.x).add(ns.yyyy);
  const y = y_.mul(ns.x).add(ns.yyyy);
  const h = float(1.0).sub(abs(x)).sub(abs(y));

  const b0 = vec4(x.xy, y.xy);
  const b1 = vec4(x.zw, y.zw);

  const s0 = floor(b0).mul(2.0).add(1.0);
  const s1 = floor(b1).mul(2.0).add(1.0);
  const sh = step(h, vec4(0.0)).negate();

  const a0 = b0.xzyw.add(s0.xzyw.mul(sh.xxyy));
  const a1 = b1.xzyw.add(s1.xzyw.mul(sh.zzww));

  const p0 = vec3(a0.xy, h.x).toVar();
  const p1 = vec3(a0.zw, h.y).toVar();
  const p2 = vec3(a1.xy, h.z).toVar();
  const p3 = vec3(a1.zw, h.w).toVar();

  const norm = taylorInvSqrt4(
    vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3))
  );
  p0.mulAssign(norm.x);
  p1.mulAssign(norm.y);
  p2.mulAssign(norm.z);
  p3.mulAssign(norm.w);

  const m = max(
    float(0.6).sub(vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3))),
    0.0
  ).toVar();
  m.assign(m.mul(m));
  return float(42.0).mul(
    dot(m.mul(m), vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)))
  );
});
