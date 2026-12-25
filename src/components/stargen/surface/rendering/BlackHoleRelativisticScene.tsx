/**
 * Zook Astro — Real-Time Schwarzschild Geodesic Ray-Marched Black Hole (WebGPU / TSL)
 *
 * Traces curved null geodesics around a Schwarzschild event horizon (r_s = 1.0)
 * using RK2 midpoint integration in native WGSL (via Three.js TSL), producing:
 * - True black event horizon shadow
 * - Gravitationally lensed upper & lower arches of the back accretion disk
 * - Glowing photon ring around r = 1.5 r_s
 * - Keplerian-sheared plasma disk with relativistic Doppler beaming
 * - Gravitationally lensed procedural background starfield & galactic band
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  abs,
  atan2,
  Break,
  clamp,
  cos,
  cross,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  If,
  length,
  log,
  Loop,
  max,
  min,
  mix,
  pow,
  sin,
  smoothstep,
  sqrt,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { tslFbm3 } from '../../../../core/rendering/tslNoise';

export interface BlackHoleRelativisticSceneProps {
  autoSpin: boolean;
  starMass?: number;
}

const WORLD_TO_RS = 1.0 / 5.5;

export const BlackHoleRelativisticScene: React.FC<BlackHoleRelativisticSceneProps> = ({
  autoSpin,
  starMass = 10,
}) => {
  const { camera, size } = useThree();
  const timeRef = useRef<number>(0);
  const rightVec = useRef(new THREE.Vector3());
  const upVec = useRef(new THREE.Vector3());
  const fwdVec = useRef(new THREE.Vector3());

  const { geometry, material, uniforms } = useMemo(() => {
    const uCamPos = uniform(new THREE.Vector3(0, 1.8, 10.2));
    const uCamRight = uniform(new THREE.Vector3(1, 0, 0));
    const uCamUp = uniform(new THREE.Vector3(0, 1, 0));
    const uCamForward = uniform(new THREE.Vector3(0, 0, -1));
    const uTanHalfFov = uniform(Math.tan(THREE.MathUtils.degToRad(22.5)));
    const uAspect = uniform(16 / 9);
    const uTime = uniform(0);
    const uIsSMBH = uniform(starMass >= 1000 ? 1.0 : 0.0);

    const R_HORIZON = float(1.01);
    const R_DISK_IN = float(2.35);
    const R_DISK_OUT = float(11.8);
    const R_ESCAPE = float(46.0);

    const hash13 = (p3: ReturnType<typeof vec3>) => {
      const p = fract(p3.mul(0.1031));
      const q = p.add(dot(p, vec3(p.z, p.y, p.x).add(31.32)));
      return fract(q.x.add(q.y).mul(q.z));
    };

    const sampleBackground = (dir: ReturnType<typeof vec3>) => {
      const d = dir.normalize();
      const bandPlane = abs(d.y.mul(0.86).add(d.x.mul(0.32)).sub(d.z.mul(0.39)));
      const bandGlow = exp(bandPlane.mul(bandPlane).mul(-16.0));
      const bandTex = tslFbm3(d.mul(3.2), 3);
      const base = vec3(0.004, 0.006, 0.014)
        .add(vec3(0.032, 0.048, 0.095).mul(bandGlow).mul(bandTex.mul(0.85).add(0.35)))
        .add(vec3(0.045, 0.025, 0.060).mul(bandGlow).mul(smoothstep(0.45, 0.78, bandTex)).mul(0.55));

      const p1 = d.mul(135.0);
      const cell1 = floor(p1);
      const f1 = fract(p1).sub(0.5);
      const h1 = hash13(cell1);
      const off1 = vec3(hash13(cell1.add(11.3)), hash13(cell1.add(27.1)), hash13(cell1.add(43.9))).sub(0.5);
      const sd1 = length(f1.sub(off1.mul(0.55)));
      const star1 = exp(sd1.mul(sd1).mul(-95.0)).mul(smoothstep(0.968, 0.999, h1)).mul(2.2);
      const sCol1 = mix(vec3(1.0, 0.82, 0.65), vec3(0.75, 0.88, 1.0), hash13(cell1.add(71.7)));

      return base.add(sCol1.mul(star1));
    };

    const traceBH = Fn(() => {
      const ndc = uv().mul(2.0).sub(1.0);
      const rayDir = uCamForward
        .add(uCamRight.mul(ndc.x.mul(uAspect).mul(uTanHalfFov)))
        .add(uCamUp.mul(ndc.y.mul(uTanHalfFov)))
        .normalize();

      const p = uCamPos.toVar();
      const d = rayDir.toVar();
      const hVec = cross(p, d);
      const h2 = dot(hVec, hVec);

      const accum = vec3(0.0).toVar();
      const trans = float(1.0).toVar();
      const photonGlow = float(0.0).toVar();
      const captured = float(0.0).toVar();

      Loop(128, () => {
        const r = length(p);
        If(r.lessThanEqual(R_HORIZON), () => {
          captured.assign(1.0);
          Break();
        });
        If(r.greaterThan(R_ESCAPE).and(dot(p, d).greaterThan(0.0)), () => {
          Break();
        });

        const dt = clamp(r.mul(0.09), 0.035, 0.95).toVar();
        const inDiskZone = r.greaterThan(R_DISK_IN.sub(0.8)).and(r.lessThan(R_DISK_OUT.add(1.0)));
        If(inDiskZone, () => {
          dt.assign(min(dt, max(0.048, abs(p.y).mul(0.45).add(0.042))));
        });

        const invR = float(1.0).div(r);
        const invR5 = invR.mul(invR).mul(invR).mul(invR).mul(invR);
        const acc = p.mul(h2.mul(-1.5).mul(invR5));

        const prevP = p.toVar();
        const midP = p.add(d.mul(dt.mul(0.5)));
        const midR = max(R_HORIZON, length(midP));
        const midInvR = float(1.0).div(midR);
        const midInvR5 = midInvR.mul(midInvR).mul(midInvR).mul(midInvR).mul(midInvR);
        const midAcc = midP.mul(h2.mul(-1.5).mul(midInvR5));
        const nextD = d.add(midAcc.mul(dt));
        const nextP = p.add(d.add(acc.mul(dt.mul(0.5))).mul(dt));

        const phDist = abs(r.sub(1.52));
        photonGlow.addAssign(exp(phDist.mul(phDist).mul(-26.0)).mul(dt).mul(0.055));

        const crossed = prevP.y.mul(nextP.y).lessThanEqual(0.0).and(abs(prevP.y.sub(nextP.y)).greaterThan(1e-6));
        If(crossed, () => {
          const tHit = clamp(abs(prevP.y).div(abs(prevP.y).add(abs(nextP.y))), 0.0, 1.0);
          const hitPos = mix(prevP, nextP, tHit);
          const hr = length(vec2(hitPos.x, hitPos.z));
          If(hr.greaterThanEqual(R_DISK_IN).and(hr.lessThanEqual(R_DISK_OUT)), () => {
            const rNorm = hr.sub(R_DISK_IN).div(R_DISK_OUT.sub(R_DISK_IN));
            const envelope = smoothstep(R_DISK_IN, R_DISK_IN.add(0.55), hr).mul(
              pow(max(1e-4, float(1.0).sub(rNorm)), 1.35)
            );
            const angle = atan2(hitPos.z, hitPos.x);
            const omega = float(5.2).div(pow(hr, 1.5));
            const swirl = angle.sub(uTime.mul(omega)).sub(log(hr).mul(3.1));
            const ringCoord = vec3(cos(swirl).mul(hr.mul(0.95)), sin(swirl).mul(hr.mul(0.95)), hr.mul(0.42).sub(uTime.mul(0.06)));
            const f1 = tslFbm3(ringCoord, 4);
            const rings = sin(hr.mul(13.5).add(f1.mul(6.5)).sub(uTime.mul(0.25))).mul(0.45).add(0.55);
            const streaks = clamp(f1.mul(rings).mul(1.55), 0.12, 1.45);

            const tProfile = pow(R_DISK_IN.div(hr), 0.72).mul(pow(max(0.04, float(1.0).sub(sqrt(R_DISK_IN.div(hr)).mul(0.82))), 0.22));
            const speed = min(0.60, sqrt(float(0.5).div(max(0.35, hr.sub(0.5)))));
            const gamma = float(1.0).div(sqrt(float(1.0).sub(speed.mul(speed))));
            const vel = vec3(hitPos.z.negate(), 0.0, hitPos.x).normalize().mul(speed);
            const gGrav = sqrt(max(0.08, float(1.0).sub(float(1.0).div(hr))));
            const gDop = clamp(gGrav.div(gamma.mul(dot(vel, d.normalize()).add(1.0))), 0.35, 2.2);
            const beaming = pow(gDop, 2.45);

            const temp = clamp(tProfile.mul(1.18).add(streaks.sub(0.55).mul(0.24)).add(gDop.sub(1.0).mul(0.28)), 0.0, 1.0);
            const hotTint = mix(vec3(0.76, 0.90, 1.0), vec3(1.0, 0.95, 0.86), uIsSMBH);
            const bb0 = mix(vec3(0.18, 0.02, 0.01), vec3(0.88, 0.20, 0.03), smoothstep(0.0, 0.30, temp));
            const bb1 = mix(bb0, vec3(1.0, 0.56, 0.12), smoothstep(0.25, 0.58, temp));
            const bb2 = mix(bb1, vec3(1.0, 0.89, 0.66), smoothstep(0.52, 0.84, temp));
            const baseCol = mix(bb2, hotTint, smoothstep(0.80, 1.0, temp));

            const dIn = hr.sub(R_DISK_IN.add(0.28)).mul(1.8);
            const innerHot = exp(dIn.mul(dIn).negate()).mul(1.45);
            const diskEm = baseCol.mul(streaks.mul(1.25).add(innerHot).mul(envelope).mul(beaming).mul(1.1));
            const diskOp = clamp(envelope.mul(streaks.mul(0.58).add(0.28)), 0.0, 0.92);

            accum.addAssign(trans.mul(diskEm));
            trans.mulAssign(float(1.0).sub(diskOp));
            If(trans.lessThan(0.02), () => {
              Break();
            });
          });
        });

        p.assign(nextP);
        d.assign(nextD);
      });

      const photonCol = mix(vec3(1.0, 0.88, 0.72), vec3(1.0, 0.82, 0.54), uIsSMBH);
      accum.addAssign(
        trans.mul(photonCol).mul(min(float(1.8), photonGlow)).mul(float(1.0).sub(captured.mul(0.9)))
      );

      If(captured.lessThan(0.5), () => {
        accum.addAssign(trans.mul(sampleBackground(d)));
      });

      const x = accum.mul(0.95);
      const mapped = clamp(
        x.mul(x.mul(2.51).add(0.03)).div(x.mul(x.mul(2.43).add(0.59)).add(0.14)),
        0.0,
        1.0
      );
      return vec4(mapped, 1.0);
    });

    // Non-indexed quad avoids Three.js 0.174 WebGPU setIndexBuffer race on first-frame BH open
    const geo = new THREE.PlaneGeometry(2, 2).toNonIndexed();
    const mat = new MeshBasicNodeMaterial({
      depthTest: false,
      depthWrite: false,
    });
    const out = traceBH();
    mat.colorNode = out.rgb;
    mat.vertexNode = vec4(uv().mul(2.0).sub(1.0), 0.0, 1.0);

    return {
      geometry: geo,
      material: mat,
      uniforms: { uCamPos, uCamRight, uCamUp, uCamForward, uTanHalfFov, uAspect, uTime, uIsSMBH },
    };
  }, []);

  useEffect(() => {
    uniforms.uIsSMBH.value = starMass >= 1000 ? 1.0 : 0.0;
  }, [uniforms, starMass]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame((_, delta) => {
    if (autoSpin) {
      timeRef.current += Math.min(delta, 0.05) * 0.65;
    }
    camera.updateMatrixWorld();
    camera.matrixWorld.extractBasis(rightVec.current, upVec.current, fwdVec.current);
    fwdVec.current.negate().normalize();
    rightVec.current.normalize();
    upVec.current.normalize();

    uniforms.uCamPos.value.copy(camera.position).multiplyScalar(WORLD_TO_RS);
    uniforms.uCamRight.value.copy(rightVec.current);
    uniforms.uCamUp.value.copy(upVec.current);
    uniforms.uCamForward.value.copy(fwdVec.current);
    const fov = (camera as THREE.PerspectiveCamera).fov || 45;
    uniforms.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(fov * 0.5));
    uniforms.uAspect.value = size.width / Math.max(1, size.height);
    uniforms.uTime.value = timeRef.current;
  });

  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={-1} />;
};
