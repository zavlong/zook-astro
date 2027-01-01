/**
 * Zook Astro — TSL Schwarzschild Geodesic Gravitational Lensing Black Hole
 *
 * 1:1 TSL replacement for `BlackHoleLensed3D.tsx` (bounding-sphere RK2 geodesic
 * ray-marcher, photon ring, Einstein ring starfield, Doppler-beamed accretion
 * disk). Re-exports `createTSLBlackHoleRelativisticMaterial` from
 * `tslBlackHoleRelativistic.ts`.
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  Break,
  Discard,
  uniform,
  float,
  bool,
  vec2,
  vec3,
  vec4,
  mix,
  clamp,
  smoothstep,
  abs,
  pow,
  exp,
  log,
  sqrt,
  sin,
  cos,
  acos,
  atan,
  dot,
  cross,
  length,
  max,
  min,
  floor,
  fract,
  normalize,
  positionLocal,
} from 'three/tsl';
import type UniformNode from 'three/src/nodes/core/UniformNode.js';
import type Node from 'three/src/nodes/core/Node.js';
import { tslFbm2D, tslHash31 } from './tslNoise';

export {
  createTSLBlackHoleRelativisticMaterial,
  type TSLBlackHoleRelativisticOptions,
  type TSLBlackHoleRelativisticHandle,
} from './tslBlackHoleRelativistic';

export const sampleLensedStarfield = Fn(([dirIn]: [Node<'vec3'>]) => {
  const dir = normalize(vec3(dirIn));
  const col = vec3(0.0, 0.0, 0.0).toVar();

  const p1 = dir.mul(135.0);
  const i1 = floor(p1);
  const f1 = fract(p1).sub(0.5);
  const h1 = tslHash31(i1);
  If(h1.greaterThan(0.968), () => {
    const off = vec3(
      tslHash31(i1.add(vec3(1.7, 0.0, 0.0))),
      tslHash31(i1.add(vec3(0.0, 2.3, 0.0))),
      tslHash31(i1.add(vec3(0.0, 0.0, 3.1)))
    ).sub(0.5);
    const d = length(f1.sub(off.mul(0.55)));
    const s = exp(d.mul(d).mul(-78.0));
    const temp = tslHash31(i1.add(vec3(5.2, 1.9, 4.7)));
    const tint = mix(vec3(1.0, 0.78, 0.58), vec3(0.72, 0.86, 1.0), temp);
    col.addAssign(tint.mul(s).mul(float(0.65).add(h1.sub(0.968).mul(35.0))));
  });

  const p2 = dir.mul(52.0);
  const i2 = floor(p2);
  const f2 = fract(p2).sub(0.5);
  const h2 = tslHash31(i2.add(vec3(19.1, 7.7, 3.3)));
  If(h2.greaterThan(0.978), () => {
    const off = vec3(
      tslHash31(i2.add(vec3(4.1, 1.2, 0.0))),
      tslHash31(i2.add(vec3(0.0, 6.4, 2.2))),
      tslHash31(i2.add(vec3(3.3, 0.0, 8.1)))
    ).sub(0.5);
    const d = length(f2.sub(off.mul(0.45)));
    const s = exp(d.mul(d).mul(-55.0));
    const temp = tslHash31(i2.add(vec3(9.4, 3.8, 2.1)));
    const tint = mix(vec3(1.0, 0.85, 0.65), vec3(0.76, 0.9, 1.0), temp);
    col.addAssign(tint.mul(s).mul(1.35));
  });

  const band = exp(dir.y.mul(dir.y).mul(-12.0));
  col.addAssign(vec3(0.06, 0.085, 0.14).mul(band));
  return col;
});

export interface TSLBlackHoleLensedOptions {
  isSMBH?: boolean;
  isAccreting?: boolean;
  seed?: number;
}

export interface TSLBlackHoleLensedHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    time: UniformNode<'float'>;
    camLocal: UniformNode<'vec3'>;
    modelRot: UniformNode<'mat3'>;
    isSMBH: UniformNode<'float'>;
    isAccreting: UniformNode<'float'>;
    seed: UniformNode<'float'>;
  };
  dispose: () => void;
}

/**
 * Bounding-sphere RK2 Schwarzschild geodesic gravitational lensing TSL material
 * (`BlackHoleLensed3D.tsx`, BackSide volume of radius `6.2`).
 */
export function createTSLBlackHoleLensedMaterial(
  options: TSLBlackHoleLensedOptions = {}
): TSLBlackHoleLensedHandle {
  const uTime = uniform(0.0);
  const uCamLocal = uniform(new THREE.Vector3(0, 2, 8));
  const uModelRot = uniform(new THREE.Matrix3());
  const uIsSMBH = uniform(options.isSMBH ? 1.0 : 0.0);
  const uIsAccreting = uniform(options.isAccreting !== false ? 1.0 : 0.0);
  const uSeed = uniform(options.seed ?? 0.0);

  const R_BOUND = 6.2;
  const R_S = 0.42;
  const R_HORIZON = 0.45;
  const R_PHOTON = 0.63;
  const R_DISK_IN = 1.02;
  const R_DISK_OUT = 5.05;

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.BackSide,
  });

  material.colorNode = Fn(() => {
    const ro = vec3(uCamLocal).toVar();
    const rd = normalize(positionLocal.sub(uCamLocal));

    const roLen = length(ro);
    If(roLen.greaterThan(R_BOUND - 0.001), () => {
      const b = dot(ro, rd);
      const c = dot(ro, ro).sub(R_BOUND * R_BOUND);
      const disc = b.mul(b).sub(c);
      If(disc.lessThanEqual(0.0), () => {
        Discard();
      });
      const tEnter = max(float(0.0), b.negate().sub(sqrt(max(float(0.0), disc))));
      ro.addAssign(rd.mul(tEnter.add(0.001)));
    });

    const pos = vec3(ro).toVar();
    const vel = vec3(rd).toVar();
    const prevPos = vec3(ro).toVar();

    const hVec = cross(pos, vel);
    const h2 = dot(hVec, hVec);

    const accumCol = vec3(0.0, 0.0, 0.0).toVar();
    const accumAlpha = float(0.0).toVar();
    const captured = bool(false).toVar();
    const minR = length(pos).toVar();
    const passCount = float(0.0).toVar();

    Loop(84, ({ i }) => {
      const r2 = dot(pos, pos);
      const r = sqrt(max(r2, 1e-6));
      minR.assign(min(minR, r));

      If(r.lessThan(R_HORIZON), () => {
        captured.assign(true);
        Break();
      });
      If(
        float(i).greaterThan(2.0).and(r.greaterThan(R_BOUND + 0.08)).and(dot(pos, vel).greaterThan(0.0)),
        () => {
          Break();
        }
      );

      const ds = clamp(r.mul(0.14).sub(0.015), 0.038, 0.34).toVar();
      If(
        uIsAccreting.greaterThan(0.5)
          .and(r.lessThan(R_DISK_OUT * 1.08))
          .and(r.greaterThan(R_DISK_IN * 0.85)),
        () => {
          ds.assign(min(ds, max(float(0.045), abs(pos.y).mul(0.42).add(0.038))));
        }
      );

      const invR5 = float(1.0).div(max(r2.mul(r2).mul(r), 1e-5));
      const acc0 = pos.mul(float(-1.5 * R_S).mul(h2).mul(invR5));
      const midPos = pos.add(vel.mul(ds.mul(0.5)));
      const midVel = vel.add(acc0.mul(ds.mul(0.5)));
      const mr2 = dot(midPos, midPos);
      const mr = sqrt(max(mr2, 1e-6));
      const invMR5 = float(1.0).div(max(mr2.mul(mr2).mul(mr), 1e-5));
      const accM = midPos.mul(float(-1.5 * R_S).mul(h2).mul(invMR5));

      prevPos.assign(pos);
      pos.addAssign(midVel.mul(ds));
      vel.assign(normalize(vel.add(accM.mul(ds))));

      If(uIsAccreting.greaterThan(0.5).and(accumAlpha.lessThan(0.985)), () => {
        const y0 = prevPos.y;
        const y1 = pos.y;
        const crossed = y0
          .greaterThan(0.0)
          .and(y1.lessThanEqual(0.0))
          .or(y0.lessThan(0.0).and(y1.greaterThanEqual(0.0)));
        If(crossed, () => {
          const frac = clamp(abs(y0).div(max(float(1e-5), abs(y0.sub(y1)))), 0.0, 1.0);
          const hit = mix(prevPos, pos, frac);
          const hr = length(hit.xz);

          If(hr.greaterThanEqual(R_DISK_IN).and(hr.lessThanEqual(R_DISK_OUT)), () => {
            const u = hr.sub(R_DISK_IN).div(R_DISK_OUT - R_DISK_IN);
            const radialEnv = smoothstep(0.0, 0.065, u).mul(
              pow(max(float(0.0), float(1.0).sub(u)), 1.65)
            );

            const phi = atan(hit.z, hit.x);
            const keplerOmega = float(2.65).div(pow(max(float(0.55), hr), 1.35));
            const twist = phi
              .sub(uTime.mul(keplerOmega))
              .add(log(max(float(0.25), hr)).mul(3.8))
              .add(uSeed);

            const sp1 = vec2(cos(twist), sin(twist)).mul(hr.mul(1.9));
            const n1 = tslFbm2D(sp1.add(vec2(hr.mul(0.95).sub(uTime.mul(0.18)), uSeed.mul(0.3))));
            const ringWave = float(0.55).add(
              sin(hr.mul(19.0).add(n1.mul(4.2)).sub(uTime.mul(0.55))).mul(0.45)
            );
            const fineRings = float(0.72).add(
              sin(hr.mul(42.0).sub(phi.mul(2.0)).add(n1.mul(2.5))).mul(0.28)
            );
            const plasma = clamp(
              float(0.35).add(n1.mul(0.85)).mul(ringWave).mul(fineRings),
              0.0,
              1.6
            );

            const iscoOff = u.sub(0.045).mul(14.0);
            const iscoHeat = exp(iscoOff.mul(iscoOff).negate());

            const tang = normalize(vec3(hit.z.negate(), 0.0, hit.x));
            const beta = clamp(sqrt(float(R_S).div(max(hr, R_S * 1.05).mul(2.0))), 0.08, 0.56);
            const cosTheta = dot(tang, vel.negate());
            const gammaInv = sqrt(max(float(0.08), float(1.0).sub(beta.mul(beta))));
            const doppler = gammaInv.div(max(float(0.22), float(1.0).sub(beta.mul(cosTheta))));
            const gravRedshift = sqrt(
              max(float(0.14), float(1.0).sub(float(R_S).div(max(hr, R_S * 1.02))))
            );
            const g = clamp(doppler.mul(gravRedshift), 0.42, 1.88);
            const beaming = pow(g, 2.45);

            const temp = clamp(
              float(1.0)
                .sub(u.mul(0.85))
                .add(iscoHeat.mul(0.55))
                .add(n1.sub(0.5).mul(0.28))
                .add(g.sub(1.0).mul(0.45)),
              0.0,
              1.45
            );
            const coolCol = uIsSMBH
              .greaterThan(0.5)
              .select(vec3(0.42, 0.09, 0.03), vec3(0.38, 0.1, 0.05));
            const midCol = uIsSMBH
              .greaterThan(0.5)
              .select(vec3(0.98, 0.42, 0.1), vec3(1.0, 0.54, 0.18));
            const hotCol = uIsSMBH
              .greaterThan(0.5)
              .select(vec3(1.0, 0.9, 0.62), vec3(0.92, 0.95, 1.0));
            const diskCol = mix(coolCol, midCol, smoothstep(0.05, 0.58, temp)).toVar();
            diskCol.assign(mix(diskCol, hotCol, smoothstep(0.5, 1.05, temp)));
            If(uIsSMBH.lessThan(0.5), () => {
              diskCol.assign(
                mix(diskCol, vec3(0.76, 0.88, 1.0), smoothstep(0.95, 1.38, temp).mul(0.65))
              );
            });

            const passAtten = passCount
              .lessThan(0.5)
              .select(float(1.0), passCount.lessThan(1.5).select(float(0.92), float(0.72)));
            const brightness = radialEnv
              .mul(plasma)
              .mul(1.15)
              .add(iscoHeat.mul(1.45))
              .mul(beaming)
              .mul(passAtten);
            const dAlpha = clamp(
              radialEnv
                .mul(float(0.42).add(plasma.mul(0.46)))
                .add(iscoHeat.mul(0.58))
                .mul(float(0.68).add(min(g, 1.5).mul(0.32))),
              0.0,
              0.94
            );

            If(dAlpha.greaterThan(0.002), () => {
              accumCol.addAssign(
                float(1.0).sub(accumAlpha).mul(diskCol).mul(brightness).mul(dAlpha)
              );
              accumAlpha.addAssign(float(1.0).sub(accumAlpha).mul(dAlpha));
              passCount.addAssign(1.0);
            });
          });
        });
      });
    });

    const photonDist = abs(minR.sub(R_PHOTON));
    const photonGlow = exp(photonDist.mul(photonDist).mul(-95.0));

    const outCol = vec3(accumCol).toVar();
    const outAlpha = float(accumAlpha).toVar();

    If(captured, () => {
      outAlpha.assign(1.0);
    }).Else(() => {
      const ringTint = uIsSMBH
        .greaterThan(0.5)
        .select(
          vec3(1.0, 0.86, 0.58),
          uIsAccreting.greaterThan(0.5).select(vec3(0.95, 0.88, 1.0), vec3(0.68, 0.48, 0.98))
        );
      const ringStrength = uIsAccreting.greaterThan(0.5).select(float(1.05), float(0.42));
      const ringAlpha = clamp(
        photonGlow.mul(uIsAccreting.greaterThan(0.5).select(float(0.88), float(0.55))),
        0.0,
        0.92
      );
      outCol.addAssign(float(1.0).sub(accumAlpha).mul(ringTint).mul(photonGlow).mul(ringStrength));
      outAlpha.assign(max(outAlpha, ringAlpha));

      const deflection = acos(clamp(dot(vel, rd), -1.0, 1.0));
      const lensWeight = smoothstep(0.035, 0.28, deflection);
      If(lensWeight.greaterThan(0.005), () => {
        const worldDeflected = normalize(uModelRot.mul(vel));
        const stars = sampleLensedStarfield(worldDeflected);
        const starBoost = uIsAccreting.greaterThan(0.5).select(float(0.85), float(1.15));
        const lensedBg = stars.mul(lensWeight).mul(starBoost).toVar();
        If(uIsAccreting.lessThan(0.5), () => {
          const haloOff = deflection.sub(0.52).mul(3.8);
          const einsteinHalo = exp(haloOff.mul(haloOff).negate()).mul(0.16);
          lensedBg.addAssign(vec3(0.55, 0.42, 0.95).mul(einsteinHalo));
          outAlpha.assign(max(outAlpha, clamp(einsteinHalo.mul(1.4), 0.0, 0.35)));
        });
        outCol.addAssign(float(1.0).sub(accumAlpha).mul(lensedBg));
        const bgLum = max(lensedBg.r, max(lensedBg.g, lensedBg.b));
        outAlpha.assign(max(outAlpha, clamp(bgLum.mul(lensWeight).mul(1.1), 0.0, 0.95)));
      });
    });

    const impact = length(cross(ro, rd));
    const boundFade = captured.select(
      float(1.0),
      smoothstep(R_BOUND - 0.08, R_BOUND - 1.35, impact)
    );
    outAlpha.mulAssign(boundFade);
    outCol.mulAssign(boundFade);

    If(outAlpha.lessThan(0.004), () => {
      Discard();
    });

    const mapped = outCol.div(vec3(1.0, 1.0, 1.0).add(outCol.mul(0.42)));
    return vec4(mapped, clamp(outAlpha, 0.0, 1.0));
  })();

  return {
    material,
    uniforms: {
      time: uTime,
      camLocal: uCamLocal,
      modelRot: uModelRot,
      isSMBH: uIsSMBH,
      isAccreting: uIsAccreting,
      seed: uSeed,
    },
    dispose: () => material.dispose(),
  };
}
