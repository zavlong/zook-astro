/**
 * Zook Astro — WebGPU 3D Radiative-Transfer Lighting Compute Baker
 *
 * Two strictly acyclic compute passes writing 96×80×80 `Storage3DTexture`s:
 *   - Pass 3 (`directLightTex`): Radial chromatic Beer-Lambert shadow march
 *     across planetary nebulae, OB quartet nurseries, localized sector H-II
 *     clouds (`5`), and thin galactic spiral disks (`6`).
 *   - Pass 4 (`illumTex`): 12-direction icosahedral multi-scale occlusion +
 *     bounced secondary dust/plasma illumination.
 */

import type { Node, Storage3DTexture } from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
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
import type { NebulaBakeUniforms } from './volumetricNebulaBake';

const PHI = 1.618033988749895;
const INV_ICO = 1 / Math.hypot(1, PHI);
const ICO_DIRS: readonly (readonly [number, number, number])[] = [
  [-1, PHI, 0],
  [1, PHI, 0],
  [-1, -PHI, 0],
  [1, -PHI, 0],
  [0, -1, PHI],
  [0, 1, PHI],
  [0, -1, -PHI],
  [0, 1, -PHI],
  [PHI, 0, -1],
  [PHI, 0, 1],
  [-PHI, 0, -1],
  [-PHI, 0, 1],
].map(([x, y, z]) => [x * INV_ICO, y * INV_ICO, z * INV_ICO] as const);

export const NURSERY_OB_STARS: readonly (readonly [number, number, number, number])[] = [
  [-0.36, 0.46, 0.14, 1.05],
  [0.26, 0.52, -0.18, 0.95],
  [-0.04, 0.40, -0.34, 0.85],
  [0.44, 0.34, 0.24, 0.82],
];

export function createDirectShadowKernel(
  matterTex: Storage3DTexture,
  directLightTex: Storage3DTexture,
  u: NebulaBakeUniforms
) {
  const [w, h, d] = LIGHT_DIM;
  const voxelCount = w * h * d;
  const invSize = vec3(1 / w, 1 / h, 1 / d);
  const extChromatic = vec3(0.55, 0.90, 1.48);

  const traceStar = (
    p: Node<'vec3'>,
    starPos: Node<'vec3'>,
    intensity: Node<'float'>,
    numSteps: number
  ) => {
    const toStar = starPos.sub(p).toConst();
    const distSq = max(0.004, dot(toStar, toStar)).toConst();
    const dist = sqrt(distSq).toConst();
    const stepLen = dist.div(float(numSteps)).toConst();
    const tau = float(0.0).toVar();

    Loop({ start: int(0), end: int(numSteps), type: 'int', condition: '<' }, ({ i }) => {
      const f = float(i).add(0.5).div(float(numSteps)).toConst();
      const sp = p.add(toStar.mul(f)).toConst();
      const uvw = clamp(sp.mul(0.5).add(0.5), vec3(0.002), vec3(0.998)).toConst();
      const rhoSample = texture3DLevel(matterTex, uvw, 0).r.toConst();
      tau.addAssign(rhoSample.mul(stepLen).mul(u.uDustScale).mul(1.22));
    });

    const trans = exp(extChromatic.mul(tau.negate())).toConst();
    const atten = intensity.div(float(0.36).add(distSq.mul(3.1))).toConst();
    const vis = exp(tau.negate().mul(1.15)).toConst();
    return vec4(trans.mul(atten), vis.mul(clamp(atten.mul(0.45), 0.0, 1.0)));
  };

  return Fn(() => {
    If(instanceIndex.lessThan(uint(voxelCount)), () => {
      const ix = instanceIndex.mod(uint(w));
      const iy = instanceIndex.div(uint(w)).mod(uint(h));
      const iz = instanceIndex.div(uint(w * h));
      const coords = uvec3(ix, iy, iz).toConst();

      const p = vec3(coords).add(0.5).mul(invSize).mul(2.0).sub(1.0).toConst();
      const directRgb = vec3(0.0).toVar();
      const starVis = float(0.0).toVar();

      If(u.uMorphology.equal(int(2)), () => {
        for (let s = 0; s < NURSERY_OB_STARS.length; s++) {
          const [sx, sy, sz, si] = NURSERY_OB_STARS[s];
          const res = traceStar(p, vec3(sx, sy, sz), float(si * 0.56), 16).toConst();
          directRgb.addAssign(res.rgb);
          starVis.addAssign(res.a.mul(0.45));
        }
      })
        .ElseIf(u.uMorphology.equal(int(5)), () => {
          // Sector H-II: soft localized illumination from seeded cloud cores
          const lit = float(0.0).toVar();
          const addCore = (b: NebulaBakeUniforms['uBlob0']) => {
            If(b.w.greaterThan(0.02), () => {
              const r = traceStar(p, b.xyz.add(vec3(0.0, 0.08, 0.0)), float(0.52).mul(b.w), 12).toConst();
              directRgb.addAssign(r.rgb);
              starVis.addAssign(r.a.mul(0.42));
              lit.assign(1.0);
            });
          };
          addCore(u.uBlob0);
          addCore(u.uBlob1);
          addCore(u.uBlob2);
          addCore(u.uBlob3);
          If(lit.lessThan(0.5), () => {
            const rA = traceStar(p, vec3(-0.42, 0.14, -0.26), float(0.55), 10).toConst();
            const rB = traceStar(p, vec3(0.38, 0.08, 0.28), float(0.50), 10).toConst();
            directRgb.assign(rA.rgb.add(rB.rgb));
            starVis.assign(rA.a.add(rB.a).mul(0.5));
          });
        })
        .ElseIf(u.uMorphology.equal(int(6)), () => {
          // Galaxy Disk: strong warm central nucleus lighting so dust lanes silhouette clearly
          const coreRes = traceStar(p, vec3(0.0, 0.02, 0.0), float(1.15), 20).toConst();
          const selfAmbient = vec3(0.36, 0.38, 0.48).toConst();
          directRgb.assign(coreRes.rgb.add(selfAmbient));
          starVis.assign(clamp(coreRes.a.add(0.35), 0.0, 1.0));
        })
        .Else(() => {
          const res = traceStar(p, vec3(0.0, 0.0, 0.0), float(1.15), 26).toConst();
          directRgb.assign(res.rgb);
          starVis.assign(res.a);

          If(u.uMorphology.equal(int(0)), () => {
            const ax = normalize(vec3(0.76, 0.56, 0.32)).toConst();
            const poleA = traceStar(p, ax.mul(0.36), float(0.16), 10).toConst();
            const poleB = traceStar(p, ax.mul(-0.36), float(0.16), 10).toConst();
            directRgb.addAssign(poleA.rgb.add(poleB.rgb));
            starVis.addAssign(poleA.a.add(poleB.a).mul(0.18));
          });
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
  const radii: readonly number[] = [0.05, 0.13, 0.27];

  return Fn(() => {
    If(instanceIndex.lessThan(uint(voxelCount)), () => {
      const ix = instanceIndex.mod(uint(w));
      const iy = instanceIndex.div(uint(w)).mod(uint(h));
      const iz = instanceIndex.div(uint(w * h));
      const coords = uvec3(ix, iy, iz).toConst();

      const p = vec3(coords).add(0.5).mul(invSize).mul(2.0).sub(1.0).toConst();
      const bouncedRgb = vec3(0.0).toVar();
      const openSum = float(0.0).toVar();

      for (let di = 0; di < ICO_DIRS.length; di++) {
        const dir = vec3(ICO_DIRS[di][0], ICO_DIRS[di][1], ICO_DIRS[di][2]).toConst();
        const localTau = float(0.0).toVar();
        const rayBounce = vec3(0.0).toVar();

        for (let ri = 0; ri < radii.length; ri++) {
          const dist = radii[ri];
          const sp = p.add(dir.mul(dist)).toConst();
          const uvw = clamp(sp.mul(0.5).add(0.5), vec3(0.002), vec3(0.998)).toConst();
          const m = texture3DLevel(matterTex, uvw, 0).toConst();
          const dl = texture3DLevel(directLightTex, uvw, 0).toConst();

          const stepWeight = ri === 0 ? 0.05 : ri === 1 ? 0.08 : 0.14;
          localTau.addAssign(m.r.mul(stepWeight).mul(u.uDustScale).mul(1.15));

          const emitCarry = exp(localTau.negate().mul(0.9)).toConst();
          const energy = m.g.mul(0.42).add(m.r.mul(0.28)).toConst();
          rayBounce.addAssign(dl.rgb.mul(energy).mul(emitCarry).mul(0.42));
        }

        openSum.addAssign(exp(localTau.negate().mul(1.08)));
        bouncedRgb.addAssign(rayBounce);
      }

      const norm = float(1 / ICO_DIRS.length);
      textureStore(illumTex, coords, vec4(bouncedRgb.mul(norm), clamp(openSum.mul(norm), 0.0, 1.0)));
    });
  })().compute(voxelCount).setName('VolumetricNebula / TransportBake');
}
