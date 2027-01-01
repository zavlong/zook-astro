/**
 * Zook Astro — Shared TSL Analytic Banded Planetary Ring-Shadow Helper
 *
 * Intersects ray `worldP + t * L` (`t > 0`) with equatorial ring plane
 * `dot(P, ringAxis) = 0`, attenuating sunlight with multi-band Cassini gaps.
 * Used identically by `gslGlobeModifiers.ts` (surface surfels & 5-deck clouds)
 * and `tslAtlasPlanetMaterial.ts` (orbital globe & 3D orrery).
 */

import type { Node } from 'three/webgpu';
import {
  If, abs, clamp, cos, dot, exp, float, length, max, sin, smoothstep,
} from 'three/tsl';

export function evalOrbitalRingShadow(
  worldP: Node<'vec3'>,
  worldL: Node<'vec3'>,
  ringAxis: Node<'vec3'>,
  ringParams: Node<'vec4'>
): Node<'float'> {
  const trans = float(1.0).toVar();
  If(ringParams.w.greaterThan(float(0.5)), () => {
    const rAx = ringAxis.div(max(length(ringAxis), float(1e-4)));
    const denom = dot(worldL, rAx);
    If(abs(denom).greaterThan(float(1e-4)), () => {
      const tHit = dot(worldP, rAx).negate().div(denom);
      If(tHit.greaterThan(float(0.0)), () => {
        const hitP = worldP.add(worldL.mul(tHit));
        const r = length(hitP);
        const innerRp = ringParams.x;
        const outerRp = ringParams.y;
        If(r.greaterThanEqual(innerRp).and(r.lessThanEqual(outerRp)), () => {
          const u = clamp(r.sub(innerRp).div(max(float(0.02), outerRp.sub(innerRp))), 0.0, 1.0);
          const band = float(0.62).add(sin(u.mul(26.0)).mul(cos(u.mul(9.5).add(0.4))).mul(0.38));
          const gap = float(1.0).sub(
            smoothstep(float(0.56), float(0.59), u)
              .mul(float(1.0).sub(smoothstep(float(0.62), float(0.65), u)))
              .mul(0.88)
          );
          const edge = smoothstep(float(0.0), float(0.08), u)
            .mul(float(1.0).sub(smoothstep(float(0.90), float(1.0), u)));
          const tau = clamp(ringParams.z, 0.0, 3.0).mul(band).mul(gap).mul(edge);
          trans.assign(clamp(exp(tau.mul(-1.45)), float(0.16), float(1.0)));
        });
      });
    });
  });
  return trans;
}
