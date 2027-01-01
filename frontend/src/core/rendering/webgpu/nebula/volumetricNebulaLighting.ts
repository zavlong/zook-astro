/**
 * Zook Astro — Quadratic `f²` Shadow Marching & 4-Channel Icosahedral Transport
 *
 *   - Pass 4 (`directLightTex`, `128×80×80` `HalfFloatType`):
 *     Marches 40 quadratically bunched steps (`sp = pW * f²`) from the central star
 *     through decoded `matterTex` + nested high-res `coreTex` (14× knot weight!)
 *     so dense dark torus clumps cast razor-sharp golden crepuscular rays.
 *   - Pass 5 (`illumTex`, `128×80×80` `HalfFloatType`):
 *     12 icosahedral directions × 3 scales outputting `(rimDirect, shadow, portalBounce, silkGlaze)`.
 */

import type { Node, Storage3DTexture } from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  abs,
  clamp,
  dot,
  exp,
  float,
  instanceIndex,
  int,
  max,
  normalize,
  sqrt,
  texture3DLevel,
  textureStore,
  uint,
  uvec3,
  vec3,
  vec4,
} from 'three/tsl';
import { LIGHT_DIM } from './volumetricNebulaTypes';
import { CORE_HALF_EXTENT } from './volumetricNebulaCoreBake';
import type { NebulaBakeUniforms } from './volumetricNebulaBake';

const PHI = 1.618033988749895;
const INV_ICO = 1 / Math.hypot(1, PHI);
const ICO_DIRS: readonly (readonly [number, number, number])[] = [
  [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
  [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
  [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1],
].map(([x, y, z]) => [x * INV_ICO, y * INV_ICO, z * INV_ICO] as const);

export const NURSERY_OB_STARS: readonly (readonly [number, number, number, number])[] = [
  [-0.36, 0.46, 0.14, 1.05],
  [0.26, 0.52, -0.18, 0.95],
  [-0.04, 0.40, -0.34, 0.85],
  [0.44, 0.34, 0.24, 0.82],
];

export function createDirectShadowKernel(
  matterTex: Storage3DTexture,
  coreTex: Storage3DTexture,
  directLightTex: Storage3DTexture,
  u: NebulaBakeUniforms
) {
  const [w, h, d] = LIGHT_DIM;
  const voxelCount = w * h * d;
  const invSize = vec3(1 / w, 1 / h, 1 / d);
  const extChromatic = vec3(0.62, 0.96, 1.56);
  const coreExt = vec3(CORE_HALF_EXTENT[0], CORE_HALF_EXTENT[1], CORE_HALF_EXTENT[2]);

  const sampleMatterRho = (uvw: Node<'vec3'>) => {
    const m = texture3DLevel(matterTex, clamp(uvw, vec3(0.002), vec3(0.998)), 0).toConst();
    return m.r.mul(m.r).mul(8.0).add(m.g.mul(m.g).mul(0.56));
  };

  const sampleCoreRho = (pW: Node<'vec3'>) => {
    const out = float(0.0).toVar();
    If(abs(pW.x).lessThan(coreExt.x).and(abs(pW.y).lessThan(coreExt.y)).and(abs(pW.z).lessThan(coreExt.z)), () => {
      const cUvw = clamp(pW.div(coreExt).mul(0.5).add(0.5), vec3(0.004), vec3(0.996)).toConst();
      const cr = texture3DLevel(coreTex, cUvw, 0).r.toConst();
      out.assign(cr.mul(cr).mul(12.0));
    });
    return out;
  };

  // Quadratic `f²` radial march from central star — concentrates steps inside torus!
  const traceQuadraticFromOrigin = (pW: Node<'vec3'>, intensity: Node<'float'>, steps: number) => {
    const distSq = max(0.004, dot(pW, pW)).toConst();
    const dist = sqrt(distSq).toConst();
    const dt = float(1 / steps).toConst();
    const tau = float(0.0).toVar();

    Loop({ start: int(0), end: int(steps), type: 'int', condition: '<' }, ({ i }) => {
      const f = float(i).add(0.5).mul(dt).toConst();
      const spW = pW.mul(f.mul(f)).toConst();
      const uvw = spW.div(u.uDomainScale).mul(0.5).add(0.5).toConst();
      const rhoF = sampleMatterRho(uvw).toConst();
      const rhoC = sampleCoreRho(spW).toConst();
      const ds = f.mul(2.0).mul(dt).mul(dist).toConst();
      tau.addAssign(rhoF.mul(1.85).add(rhoC.mul(11.5)).mul(ds).mul(u.uDustScale));
    });

    const trans = exp(extChromatic.mul(tau.negate())).toConst();
    const atten = intensity.div(float(0.32).add(distSq.mul(2.2))).toConst();
    const vis = exp(tau.negate().mul(1.08)).toConst();
    return vec4(trans.mul(atten), vis.mul(clamp(atten.mul(0.52), 0.0, 1.0)));
  };

  const tracePoint = (pUnit: Node<'vec3'>, starPos: Node<'vec3'>, intensity: Node<'float'>, steps: number) => {
    const toStar = starPos.sub(pUnit).toConst();
    const distSq = max(0.004, dot(toStar, toStar)).toConst();
    const dist = sqrt(distSq).toConst();
    const stepLen = dist.div(float(steps)).toConst();
    const tau = float(0.0).toVar();

    Loop({ start: int(0), end: int(steps), type: 'int', condition: '<' }, ({ i }) => {
      const f = float(i).add(0.5).div(float(steps)).toConst();
      const sp = pUnit.add(toStar.mul(f)).toConst();
      tau.addAssign(sampleMatterRho(sp.mul(0.5).add(0.5)).mul(stepLen).mul(u.uDustScale).mul(1.22));
    });

    const trans = exp(extChromatic.mul(tau.negate())).toConst();
    const atten = intensity.div(float(0.36).add(distSq.mul(3.1))).toConst();
    return vec4(trans.mul(atten), exp(tau.negate().mul(1.15)).mul(clamp(atten.mul(0.45), 0.0, 1.0)));
  };

  return Fn(() => {
    If(instanceIndex.lessThan(uint(voxelCount)), () => {
      const ix = instanceIndex.mod(uint(w));
      const iy = instanceIndex.div(uint(w)).mod(uint(h));
      const iz = instanceIndex.div(uint(w * h));
      const coords = uvec3(ix, iy, iz).toConst();

      const pUnit = vec3(coords).add(0.5).mul(invSize).mul(2.0).sub(1.0).toConst();
      const pW = pUnit.mul(u.uDomainScale).toConst();
      const directRgb = vec3(0.0).toVar();
      const starVis = float(0.0).toVar();

      If(u.uMorphology.equal(int(2)), () => {
        for (let s = 0; s < NURSERY_OB_STARS.length; s++) {
          const [sx, sy, sz, si] = NURSERY_OB_STARS[s];
          const res = tracePoint(pUnit, vec3(sx, sy, sz), float(si * 0.56), 16).toConst();
          directRgb.addAssign(res.rgb);
          starVis.addAssign(res.a.mul(0.45));
        }
      })
        .ElseIf(u.uMorphology.equal(int(5)), () => {
          const lit = float(0.0).toVar();
          const addCore = (b: NebulaBakeUniforms['uBlob0']) => {
            If(b.w.greaterThan(0.02), () => {
              const r = tracePoint(pUnit, b.xyz.add(vec3(0.0, 0.08, 0.0)), float(0.54).mul(b.w), 12).toConst();
              directRgb.addAssign(r.rgb);
              starVis.addAssign(r.a.mul(0.42));
              lit.assign(1.0);
            });
          };
          addCore(u.uBlob0); addCore(u.uBlob1); addCore(u.uBlob2); addCore(u.uBlob3);
          If(lit.lessThan(0.5), () => {
            const rA = tracePoint(pUnit, vec3(-0.42, 0.14, -0.26), float(0.55), 10).toConst();
            const rB = tracePoint(pUnit, vec3(0.38, 0.08, 0.28), float(0.50), 10).toConst();
            directRgb.assign(rA.rgb.add(rB.rgb));
            starVis.assign(rA.a.add(rB.a).mul(0.5));
          });
        })
        .ElseIf(u.uMorphology.equal(int(6)), () => {
          const coreRes = tracePoint(pUnit, vec3(0.0, 0.02, 0.0), float(1.15), 20).toConst();
          directRgb.assign(coreRes.rgb.add(vec3(0.36, 0.38, 0.48)));
          starVis.assign(clamp(coreRes.a.add(0.35), 0.0, 1.0));
        })
        .Else(() => {
          // Planetary / Bipolar / Ring / Cat's Eye / Crab SNR: 40 quadratic `f²` steps!
          const res = traceQuadraticFromOrigin(pW, float(1.22), 40).toConst();
          directRgb.assign(res.rgb);
          starVis.assign(res.a);
        });

      textureStore(directLightTex, coords, vec4(directRgb, clamp(starVis, 0.0, 1.5)));
    });
  })().compute(voxelCount).setName('VolumetricNebula / DirectShadowBake');
}

export function createTransportBakeKernel(
  matterTex: Storage3DTexture,
  directLightTex: Storage3DTexture,
  illumTex: Storage3DTexture,
  u: NebulaBakeUniforms
) {
  const [w, h, d] = LIGHT_DIM;
  const voxelCount = w * h * d;
  const invSize = vec3(1 / w, 1 / h, 1 / d);
  const radii: readonly number[] = [0.026, 0.072, 0.175];

  return Fn(() => {
    If(instanceIndex.lessThan(uint(voxelCount)), () => {
      const ix = instanceIndex.mod(uint(w));
      const iy = instanceIndex.div(uint(w)).mod(uint(h));
      const iz = instanceIndex.div(uint(w * h));
      const coords = uvec3(ix, iy, iz).toConst();

      const pUnit = vec3(coords).add(0.5).mul(invSize).mul(2.0).sub(1.0).toConst();
      const hereDl = texture3DLevel(directLightTex, clamp(pUnit.mul(0.5).add(0.5), vec3(0.002), vec3(0.998)), 0).toConst();
      const inward = normalize(pUnit.negate().add(vec3(0.0001))).toConst();

      const bounceSum = float(0.0).toVar();
      const openSum = float(0.0).toVar();
      const rimSum = float(0.0).toVar();
      const glazeSum = float(0.0).toVar();

      for (let di = 0; di < ICO_DIRS.length; di++) {
        const dir = vec3(ICO_DIRS[di][0], ICO_DIRS[di][1], ICO_DIRS[di][2]).toConst();
        const inAlign = max(float(0.0), dot(dir, inward)).toConst();
        const localTau = float(0.0).toVar();

        for (let ri = 0; ri < radii.length; ri++) {
          const sp = pUnit.add(dir.mul(radii[ri])).toConst();
          const uvw = clamp(sp.mul(0.5).add(0.5), vec3(0.002), vec3(0.998)).toConst();
          const m = texture3DLevel(matterTex, uvw, 0).toConst();
          const dl = texture3DLevel(directLightTex, uvw, 0).toConst();
          const rho = m.r.mul(m.r).mul(8.0).add(m.b.mul(m.b).mul(0.8)).toConst();
          const xi = m.g.mul(m.g).mul(4.0).toConst();
          const stepW = ri === 0 ? 0.032 : ri === 1 ? 0.068 : 0.14;
          const stepTau = rho.mul(stepW).mul(u.uDustScale).mul(1.15).toConst();
          localTau.addAssign(stepTau);

          const tr = exp(localTau.negate().mul(1.05)).toConst();
          const dlLum = dot(dl.rgb, vec3(0.3, 0.5, 0.2)).toConst();
          bounceSum.addAssign(dlLum.mul(xi.mul(0.28).add(rho.mul(0.18))).mul(tr));
          glazeSum.addAssign(sqrt(max(float(0.0), tr)).mul(stepTau).mul(inAlign.mul(inAlign).mul(0.7).add(0.3)));
        }

        const dirOpen = exp(localTau.negate().mul(1.12)).toConst();
        openSum.addAssign(dirOpen);
        rimSum.addAssign(dirOpen.mul(inAlign.mul(inAlign)));
      }

      const norm = float(1 / ICO_DIRS.length);
      const openness = clamp(openSum.mul(norm), 0.0, 1.0).toConst();
      const shadow = float(1.0).sub(openness).toConst();
      const directLum = dot(hereDl.rgb, vec3(0.32, 0.48, 0.20)).toConst();
      const rim = clamp(rimSum.mul(norm).mul(1.8), 0.0, 1.4).toConst();

      textureStore(
        illumTex,
        coords,
        vec4(
          clamp(directLum.mul(float(1.0).sub(shadow.mul(0.62))).add(rim.mul(0.26)), 0.0, 2.5),
          shadow,
          clamp(bounceSum.mul(norm).mul(0.55), 0.0, 2.0),
          clamp(glazeSum.mul(norm).mul(0.68).add(rim.mul(0.28)), 0.0, 2.0)
        )
      );
    });
  })().compute(voxelCount).setName('VolumetricNebula / TransportBake');
}
