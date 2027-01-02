/**
 * Zook Astro — Analytic Sub-Step Membrane Integrals, High-Freq Grit & 6-Pt Star
 *
 * Extracted helpers matching Nebula Lab `wingsWebb.json` math:
 *   - `evalTentBand(a, b, w, footprint)`: exact piecewise-quadratic antiderivative
 *     of `max(0, 1 - |t|/w)` convolved with ray footprint `sqrt(w² + footprint²)`.
 *   - `evalOffsetAt(a, b)`: exact sub-step zero-crossing fraction in `[0, 1]`.
 *   - `evalHighFreqGrit(pos, noiseTex, drift)`: resolution-independent 3D grit
 *     sampled ONLY inside dense clumps (`freq 16, 48, 148`).
 *   - `evalJwstStar6Pt`: crisp pinpoint star core + 6-point diffraction spikes.
 */

import type * as THREE from 'three';
import type { Node } from 'three/webgpu';
import {
  abs,
  clamp,
  dot,
  exp,
  float,
  max,
  min,
  normalize,
  select,
  sign,
  sqrt,
  texture3DLevel,
  vec3,
} from 'three/tsl';

/** Piecewise-quadratic antiderivative of the unit tent `max(0, 1 - |x|)`. */
function tentAntiderivative(x: Node<'float'>): Node<'float'> {
  const m = min(abs(x), float(1.0)).toConst();
  return sign(x).mul(m).mul(float(1.0).sub(m.mul(0.5)));
}

/**
 * Exact footprint-filtered analytic tent integral across segment `[a, b]`.
 * Guarantees razor-sharp, flicker-free thin glass/silk membranes at any angle.
 */
export function evalTentBand(
  a: Node<'float'>,
  b: Node<'float'>,
  w: Node<'float'>,
  footprint: Node<'float'>
): Node<'float'> {
  const spread = sqrt(w.mul(w).add(footprint.mul(footprint))).toConst();
  const invS = float(1.0).div(spread).toConst();
  const xa = a.mul(invS).toConst();
  const xb = b.mul(invS).toConst();
  const span = xb.sub(xa).toConst();
  const safeSpan = select(abs(span).greaterThan(0.0002), span, float(1.0)).toConst();
  const avg = tentAntiderivative(xb).sub(tentAntiderivative(xa)).div(safeSpan).toConst();
  const mid = xa.add(xb).mul(0.5).toConst();
  const pointVal = float(1.0).sub(min(abs(mid), float(1.0))).toConst();
  return clamp(select(abs(span).greaterThan(0.0002), avg, pointVal), 0.0, 1.0).mul(w.mul(invS));
}

/** Exact sub-step zero-crossing locator in `[0, 1]` for `[a, b]`. */
export function evalOffsetAt(a: Node<'float'>, b: Node<'float'>): Node<'float'> {
  const denom = b.sub(a).toConst();
  const safeD = select(abs(denom).greaterThan(0.0001), denom, float(1.0)).toConst();
  return clamp(a.negate().div(safeD), 0.0, 1.0);
}

/** Resolution-independent procedural 3D grit evaluated only in dense/core regions. */
export function evalHighFreqGrit(
  pos: Node<'vec3'>,
  noiseTex: THREE.Data3DTexture,
  drift: Node<'vec3'>
): { ridge: Node<'float'>; grit: Node<'float'>; ash: Node<'float'> } {
  const n1 = texture3DLevel(noiseTex, pos.mul(3.4).add(drift), 0).toConst();
  const n2 = texture3DLevel(noiseTex, pos.mul(9.2).sub(drift.mul(1.7)), 0).toConst();
  const n3 = texture3DLevel(noiseTex, pos.mul(22.5).add(n1.rgb.mul(0.24)), 0).toConst();
  return {
    ridge: n1.g.mul(0.45).add(n2.g.mul(0.35)).add(n3.g.mul(0.20)),
    grit: n2.b.mul(0.52).add(n3.b.mul(0.48)),
    ash: n3.r.mul(0.55).add(n2.r.mul(0.45)),
  };
}

/** Crisp pinpoint star core + delicate airy glow + 6-point JWST diffraction flare. */
export function evalJwstStar6Pt(
  ro: Node<'vec3'>,
  rd: Node<'vec3'>,
  starPos: Node<'vec3'>,
  starColor: Node<'vec3'>,
  brightness: number,
  radiusScale: number
): Node<'vec3'> {
  const toStar = starPos.sub(ro).toConst();
  const tAlong = dot(toStar, rd).toConst();
  const closest = ro.add(rd.mul(max(tAlong, 0.0))).toConst();
  const perp = closest.sub(starPos).toConst();
  const distSq = dot(perp, perp).toConst();

  const worldUp = select(abs(rd.y).lessThan(0.9), vec3(0, 1, 0), vec3(1, 0, 0)).toConst();
  const rawU = normalize(vec3(
    worldUp.y.mul(rd.z).sub(worldUp.z.mul(rd.y)),
    worldUp.z.mul(rd.x).sub(worldUp.x.mul(rd.z)),
    worldUp.x.mul(rd.y).sub(worldUp.y.mul(rd.x))
  )).toConst();
  const rawV = vec3(
    rd.y.mul(rawU.z).sub(rd.z.mul(rawU.y)),
    rd.z.mul(rawU.x).sub(rd.x.mul(rawU.z)),
    rd.x.mul(rawU.y).sub(rd.y.mul(rawU.x))
  ).toConst();

  const uP = dot(perp, rawU).div(float(radiusScale)).toConst();
  const vP = dot(perp, rawV).div(float(radiusScale)).toConst();

  // 3 axes separated by 60° (rotated 12° for organic JWST signature)
  const spikeAxis = (c: number, s: number) => {
    const rx = abs(uP.mul(c).sub(vP.mul(s))).toConst();
    const ry = abs(uP.mul(s).add(vP.mul(c))).toConst();
    return exp(ry.mul(ry).mul(-9500.0)).mul(exp(rx.mul(-15.5)));
  };

  const spikes = spikeAxis(0.9781, 0.2079)
    .add(spikeAxis(0.3090, 0.9511))
    .add(spikeAxis(-0.6691, 0.7431))
    .mul(0.62)
    .toConst();

  const core = exp(distSq.div(float(radiusScale * radiusScale)).mul(-6400.0)).mul(5.6).toConst();
  const halo = exp(distSq.div(float(radiusScale * radiusScale)).mul(-440.0)).mul(0.16).toConst();
  const inFront = select(tAlong.greaterThan(0.0), float(1.0), float(0.0)).toConst();

  return starColor.mul(core.add(halo).add(spikes)).mul(float(brightness)).mul(inFront);
}
