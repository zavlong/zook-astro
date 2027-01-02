/**
 * Zook Astro — TSL Fullscreen Schwarzschild Relativistic Black Hole Shader
 *
 * 1:1 TSL replacement for `BlackHoleRelativisticScene.tsx` (fullscreen quad
 * RK2/Verlet geodesic ray-marcher, thin-disk blackbody ramp, Doppler beaming,
 * photon sphere aura, lensed background starfield, ACES filmic tone map).
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  Break,
  uniform,
  uv,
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
  atan,
  dot,
  cross,
  length,
  max,
  min,
  normalize,
  positionLocal,
} from 'three/tsl';
import type UniformNode from 'three/src/nodes/core/UniformNode.js';
import type Node from 'three/src/nodes/core/Node.js';
import { tslFbm2D5 } from './tslNoise';
import { sampleLensedStarfield } from './tslBlackHole';

const blackbodyDiskColor = Fn(([tempIn, isSMBH]: [Node<'float'>, Node<'float'>]) => {
  const t = clamp(float(tempIn), 0.0, 1.0);
  const c0 = vec3(0.18, 0.02, 0.01);
  const c1 = vec3(0.88, 0.2, 0.03);
  const c2 = vec3(1.0, 0.56, 0.12);
  const c3 = vec3(1.0, 0.89, 0.66);
  const c4 = mix(vec3(0.76, 0.9, 1.0), vec3(1.0, 0.95, 0.86), isSMBH);

  const out = mix(c0, c1, clamp(t.div(0.25), 0.0, 1.0)).toVar();
  If(t.greaterThanEqual(0.25).and(t.lessThan(0.55)), () => {
    out.assign(mix(c1, c2, t.sub(0.25).div(0.3)));
  }).ElseIf(t.greaterThanEqual(0.55).and(t.lessThan(0.82)), () => {
    out.assign(mix(c2, c3, t.sub(0.55).div(0.27)));
  }).ElseIf(t.greaterThanEqual(0.82), () => {
    out.assign(mix(c3, c4, t.sub(0.82).div(0.18)));
  });
  return out;
});

const acesToneMap = Fn(([xIn]: [Node<'vec3'>]) => {
  const x = vec3(xIn);
  return clamp(
    x.mul(x.mul(2.51).add(0.03)).div(x.mul(x.mul(2.43).add(0.59)).add(0.14)),
    0.0,
    1.0
  );
});

export interface TSLBlackHoleRelativisticOptions {
  isSMBH?: boolean;
}

export interface TSLBlackHoleRelativisticHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    camPos: UniformNode<'vec3'>;
    camRight: UniformNode<'vec3'>;
    camUp: UniformNode<'vec3'>;
    camForward: UniformNode<'vec3'>;
    tanHalfFov: UniformNode<'float'>;
    aspect: UniformNode<'float'>;
    time: UniformNode<'float'>;
    isSMBH: UniformNode<'float'>;
  };
  dispose: () => void;
}

/**
 * Fullscreen quad Schwarzschild geodesic ray-marching TSL material
 * (`BlackHoleRelativisticScene.tsx`).
 */
export function createTSLBlackHoleRelativisticMaterial(
  options: TSLBlackHoleRelativisticOptions = {}
): TSLBlackHoleRelativisticHandle {
  const uCamPos = uniform(new THREE.Vector3(0, 1.8, 10.2));
  const uCamRight = uniform(new THREE.Vector3(1, 0, 0));
  const uCamUp = uniform(new THREE.Vector3(0, 1, 0));
  const uCamForward = uniform(new THREE.Vector3(0, 0, -1));
  const uTanHalfFov = uniform(Math.tan(THREE.MathUtils.degToRad(22.5)));
  const uAspect = uniform(16 / 9);
  const uTime = uniform(0.0);
  const uIsSMBH = uniform(options.isSMBH ? 1.0 : 0.0);

  const R_HORIZON = 1.01;
  const R_DISK_IN = 2.35;
  const R_DISK_OUT = 11.8;
  const R_ESCAPE = 46.0;

  const material = new MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });

  material.vertexNode = vec4(positionLocal.xy, 0.0, 1.0);

  material.colorNode = Fn(() => {
    const ndc = uv().mul(2.0).sub(1.0);
    const rayDir = normalize(
      uCamForward
        .add(uCamRight.mul(ndc.x.mul(uAspect).mul(uTanHalfFov)))
        .add(uCamUp.mul(ndc.y.mul(uTanHalfFov)))
    );

    const p = vec3(uCamPos).toVar();
    const d = vec3(rayDir).toVar();
    const hVec = cross(p, d);
    const h2 = dot(hVec, hVec);

    const accum = vec3(0.0, 0.0, 0.0).toVar();
    const trans = float(1.0).toVar();
    const photonGlow = float(0.0).toVar();
    const captured = bool(false).toVar();

    Loop(140, () => {
      const r = length(p);
      If(r.lessThanEqual(R_HORIZON), () => {
        captured.assign(true);
        Break();
      });
      If(r.greaterThan(R_ESCAPE).and(dot(p, d).greaterThan(0.0)), () => {
        Break();
      });

      const dt = clamp(r.mul(0.08), 0.03, 0.9).toVar();
      If(r.greaterThan(R_DISK_IN - 0.8).and(r.lessThan(R_DISK_OUT + 1.0)), () => {
        dt.assign(min(dt, max(float(0.045), abs(p.y).mul(0.45).add(0.04))));
      });

      const invR = float(1.0).div(max(r, 1e-4));
      const invR5 = invR.mul(invR).mul(invR).mul(invR).mul(invR);
      const acc = p.mul(h2.mul(-1.5).mul(invR5));

      const prevP = vec3(p);
      const midP = p.add(d.mul(dt.mul(0.5)));
      const midR = max(float(R_HORIZON), length(midP));
      const midInvR = float(1.0).div(midR);
      const midInvR5 = midInvR.mul(midInvR).mul(midInvR).mul(midInvR).mul(midInvR);
      const midAcc = midP.mul(h2.mul(-1.5).mul(midInvR5));
      const nextD = d.add(midAcc.mul(dt));
      const nextP = p.add(d.add(acc.mul(dt.mul(0.5))).mul(dt));

      const phDist = abs(r.sub(1.52));
      photonGlow.addAssign(exp(phDist.mul(phDist).mul(-26.0)).mul(dt).mul(0.055));

      If(
        prevP.y.mul(nextP.y).lessThanEqual(0.0).and(abs(prevP.y.sub(nextP.y)).greaterThan(1e-6)),
        () => {
          const tHit = clamp(abs(prevP.y).div(abs(prevP.y).add(abs(nextP.y))), 0.0, 1.0);
          const hitPos = mix(prevP, nextP, tHit);
          const hr = length(hitPos.xz);

          If(hr.greaterThanEqual(R_DISK_IN).and(hr.lessThanEqual(R_DISK_OUT)), () => {
            const rNorm = hr.sub(R_DISK_IN).div(R_DISK_OUT - R_DISK_IN);
            const envelope = smoothstep(R_DISK_IN, R_DISK_IN + 0.55, hr).mul(
              pow(max(float(0.0), float(1.0).sub(rNorm)), 1.35)
            );

            const angle = atan(hitPos.z, hitPos.x);
            const omega = float(5.2).div(pow(hr, 1.5));
            const swirl = angle.sub(uTime.mul(omega)).sub(log(hr).mul(3.1));
            const ringCoord = vec2(cos(swirl), sin(swirl));
            const radialFreq = hr.mul(1.45);
            const f1 = tslFbm2D5(
              ringCoord.mul(radialFreq.mul(0.65)).add(vec2(hr.mul(0.45), uTime.mul(-0.06)))
            );
            const f2 = tslFbm2D5(
              ringCoord
                .mul(radialFreq.mul(1.35))
                .add(vec2(f1.mul(1.6), hr.mul(0.9).sub(uTime.mul(0.11))))
            );
            const rings = float(0.55).add(
              sin(hr.mul(13.5).add(f1.mul(6.5)).sub(uTime.mul(0.25))).mul(0.45)
            );
            const fineRings = float(0.65).add(sin(hr.mul(29.0).add(f2.mul(5.0))).mul(0.35));
            const streaks = clamp(
              f1.mul(0.48).add(f2.mul(0.52)).mul(rings).mul(fineRings).mul(1.55),
              0.08,
              1.45
            );

            const tProfile = pow(float(R_DISK_IN).div(hr), 0.72).mul(
              pow(max(float(0.04), float(1.0).sub(sqrt(float(R_DISK_IN).div(hr)).mul(0.82))), 0.22)
            );
            const tempNorm = clamp(tProfile.mul(1.18).add(streaks.sub(0.55).mul(0.24)), 0.0, 1.0);

            const speed = min(float(0.6), sqrt(float(0.5).div(max(float(0.35), hr.sub(0.5)))));
            const gamma = float(1.0).div(sqrt(float(1.0).sub(speed.mul(speed))));
            const velVec = normalize(vec3(hitPos.z.negate(), 0.0, hitPos.x)).mul(speed);
            const gGrav = sqrt(max(float(0.08), float(1.0).sub(float(1.0).div(hr))));
            const gClamped = clamp(
              gGrav.div(gamma.mul(float(1.0).add(dot(velVec, normalize(d))))),
              0.35,
              2.2
            );
            const beaming = pow(gClamped, 2.65);

            const baseCol = blackbodyDiskColor(
              clamp(tempNorm.add(gClamped.sub(1.0).mul(0.28)), 0.0, 1.0),
              uIsSMBH
            ).toVar();
            If(uIsSMBH.lessThan(0.5), () => {
              const blueShift = smoothstep(1.05, 1.85, gClamped).mul(float(1.0).sub(rNorm.mul(0.6)));
              baseCol.assign(mix(baseCol, vec3(0.72, 0.88, 1.0), blueShift.mul(0.38)));
            });

            const innerOff = hr.sub(R_DISK_IN + 0.28).mul(1.8);
            const innerHot = exp(innerOff.mul(innerOff).negate()).mul(1.45);
            const emission = baseCol.mul(
              streaks.mul(1.25).add(innerHot).mul(envelope).mul(beaming).mul(1.15)
            );
            const diskOp = clamp(envelope.mul(float(0.28).add(streaks.mul(0.58))), 0.0, 0.92);

            If(diskOp.greaterThan(0.002), () => {
              accum.addAssign(emission.mul(trans));
              trans.mulAssign(float(1.0).sub(diskOp));
              If(trans.lessThan(0.02), () => {
                Break();
              });
            });
          });
        }
      );

      p.assign(nextP);
      d.assign(nextD);
    });

    const photonCol = mix(vec3(1.0, 0.88, 0.72), vec3(1.0, 0.82, 0.54), uIsSMBH);
    accum.addAssign(photonCol.mul(trans).mul(min(float(1.8), photonGlow)));

    If(captured.not(), () => {
      const bg = vec3(0.004, 0.006, 0.014).add(sampleLensedStarfield(d));
      accum.addAssign(bg.mul(trans));
    });

    const mapped = acesToneMap(accum.mul(0.95));
    return pow(max(vec3(0.0, 0.0, 0.0), mapped), vec3(1.0 / 2.2, 1.0 / 2.2, 1.0 / 2.2));
  })();

  return {
    material,
    uniforms: {
      camPos: uCamPos,
      camRight: uCamRight,
      camUp: uCamUp,
      camForward: uCamForward,
      tanHalfFov: uTanHalfFov,
      aspect: uAspect,
      time: uTime,
      isSMBH: uIsSMBH,
    },
    dispose: () => material.dispose(),
  };
}
