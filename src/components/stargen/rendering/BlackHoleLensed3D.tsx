/**
 * Zook Astro — Real-Time Schwarzschild Geodesic Gravitational Lensing (WebGPU / TSL)
 *
 * Pure rendering layer: ray-marches curved null geodesics inside a bounding
 * sphere surrounding a black hole so the accretion disk naturally bends over
 * and under the event horizon shadow, forms a crisp photon ring, exhibits
 * relativistic Doppler beaming and gravitational redshift, and stretches
 * background starlight into Einstein rings.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  abs,
  acos,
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
  positionLocal,
  pow,
  sin,
  smoothstep,
  sqrt,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { tslFbm3 } from '../../../core/rendering/tslNoise';
import type { System3DStarSpec } from '../generation/system3DLayoutGen';
import type { SelectedMapEntity } from '../types';
import type { HoveredSystemBody } from './SystemScene3D';
import { RelativisticJetCones3D } from './RelativisticJetCones3D';

export interface BlackHoleLensed3DProps {
  spec: System3DStarSpec;
  isPlaying: boolean;
  dilationFactorRef?: React.MutableRefObject<number>;
  hoverPayload: HoveredSystemBody;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
}

const R_BOUND = 6.2;

const BH_LENS_VOLUME_GEO = new THREE.SphereGeometry(R_BOUND, 48, 36);
const BH_SHADOW_OCCLUDER_GEO = new THREE.SphereGeometry(1.02, 32, 24);
const BH_PICK_GEO = new THREE.SphereGeometry(1.15, 16, 12);

export const BlackHoleLensed3D: React.FC<BlackHoleLensed3DProps> = ({
  spec,
  isPlaying,
  dilationFactorRef,
  hoverPayload,
  onHoverBody,
  onSelectEntity,
  onTrackEntity,
}) => {
  const lensMeshRef = useRef<THREE.Mesh | null>(null);
  const tmpCamLocal = useRef(new THREE.Vector3());
  const tmpQuat = useRef(new THREE.Quaternion());
  const tmpMat4 = useRef(new THREE.Matrix4());

  const { lensMat, uTime, uCamLocal, uModelRot } = useMemo(() => {
    const timeU = uniform(0);
    const camLocalU = uniform(new THREE.Vector3(0, 2, 8));
    const modelRotU = uniform(new THREE.Matrix3());
    const uIsSMBH = uniform(spec.isSMBH ? 1.0 : 0.0);
    const uIsAccreting = uniform(spec.isAccretingBH ? 1.0 : 0.0);
    const uSeed = uniform(spec.jetSeed * 0.17);

    const R_BOUND_F = float(R_BOUND);
    const R_S = float(0.42);
    const R_HORIZON = float(0.45);
    const R_PHOTON = float(0.63);
    const R_DISK_IN = float(1.02);
    const R_DISK_OUT = float(5.05);

    const hash31 = (p3: ReturnType<typeof vec3>) => {
      const p = fract(p3.mul(0.1031));
      const q = p.add(dot(p, vec3(p.z, p.y, p.x).add(31.32)));
      return fract(q.x.add(q.y).mul(q.z));
    };

    const sampleStarfield = (dir: ReturnType<typeof vec3>) => {
      const p1 = dir.mul(135.0);
      const i1 = floor(p1);
      const f1 = fract(p1).sub(0.5);
      const h1 = hash31(i1);
      const off1 = vec3(
        hash31(i1.add(vec3(1.7, 0.0, 0.0))),
        hash31(i1.add(vec3(0.0, 2.3, 0.0))),
        hash31(i1.add(vec3(0.0, 0.0, 3.1)))
      ).sub(0.5);
      const d1 = length(f1.sub(off1.mul(0.55)));
      const s1 = exp(d1.mul(d1).mul(-78.0)).mul(smoothstep(0.968, 0.999, h1));
      const tint1 = mix(vec3(1.0, 0.78, 0.58), vec3(0.72, 0.86, 1.0), hash31(i1.add(vec3(5.2, 1.9, 4.7))));
      const band = exp(dir.y.mul(dir.y).mul(-12.0));
      return tint1.mul(s1.mul(1.8)).add(vec3(0.06, 0.085, 0.14).mul(band));
    };

    const traceLens = Fn(() => {
      const ro = camLocalU.toVar();
      const rd = positionLocal.sub(camLocalU).normalize();

      const roLen = length(ro);
      If(roLen.greaterThan(R_BOUND_F.sub(0.001)), () => {
        const b = dot(ro, rd);
        const c = dot(ro, ro).sub(R_BOUND_F.mul(R_BOUND_F));
        const disc = b.mul(b).sub(c);
        If(disc.greaterThan(0.0), () => {
          const tEnter = max(0.0, b.negate().sub(sqrt(disc)));
          ro.addAssign(rd.mul(tEnter.add(0.001)));
        });
      });

      const pos = ro.toVar();
      const vel = rd.toVar();
      const prevPos = ro.toVar();
      const hVec = cross(pos, vel);
      const h2 = dot(hVec, hVec);

      const accumCol = vec3(0.0).toVar();
      const accumAlpha = float(0.0).toVar();
      const captured = float(0.0).toVar();
      const minR = length(pos).toVar();
      const passCount = float(0.0).toVar();

      Loop(80, (l) => {
        const r2 = dot(pos, pos);
        const r = sqrt(max(r2, 1e-6));
        minR.assign(min(minR, r));

        If(r.lessThan(R_HORIZON), () => {
          captured.assign(1.0);
          Break();
        });
        If(float(l.i).greaterThan(2).and(r.greaterThan(R_BOUND_F.add(0.08))).and(dot(pos, vel).greaterThan(0.0)), () => {
          Break();
        });

        const ds = clamp(r.mul(0.14).sub(0.015), 0.04, 0.34).toVar();
        If(uIsAccreting.greaterThan(0.5).and(r.lessThan(R_DISK_OUT.mul(1.08))).and(r.greaterThan(R_DISK_IN.mul(0.85))), () => {
          ds.assign(min(ds, max(0.048, abs(pos.y).mul(0.42).add(0.04))));
        });

        const invR5 = float(1.0).div(max(r2.mul(r2).mul(r), 1e-5));
        const acc0 = pos.mul(h2.mul(-1.5).mul(R_S).mul(invR5));
        const midPos = pos.add(vel.mul(ds.mul(0.5)));
        const midVel = vel.add(acc0.mul(ds.mul(0.5)));
        const mr2 = dot(midPos, midPos);
        const mr = sqrt(max(mr2, 1e-6));
        const invMR5 = float(1.0).div(max(mr2.mul(mr2).mul(mr), 1e-5));
        const accM = midPos.mul(h2.mul(-1.5).mul(R_S).mul(invMR5));

        prevPos.assign(pos);
        pos.addAssign(midVel.mul(ds));
        vel.assign(vel.add(accM.mul(ds)).normalize());

        const yCross = prevPos.y.mul(pos.y).lessThanEqual(0.0).and(abs(prevPos.y.sub(pos.y)).greaterThan(1e-5));
        If(uIsAccreting.greaterThan(0.5).and(accumAlpha.lessThan(0.985)).and(yCross), () => {
          const frac = clamp(abs(prevPos.y).div(max(1e-5, abs(prevPos.y.sub(pos.y)))), 0.0, 1.0);
          const hit = mix(prevPos, pos, frac);
          const hr = length(vec2(hit.x, hit.z));
          If(hr.greaterThanEqual(R_DISK_IN).and(hr.lessThanEqual(R_DISK_OUT)), () => {
            const u = hr.sub(R_DISK_IN).div(R_DISK_OUT.sub(R_DISK_IN));
            const radialEnv = smoothstep(0.0, 0.065, u).mul(pow(max(1e-4, float(1.0).sub(u)), 1.65));
            const phi = atan2(hit.z, hit.x);
            const omega = float(2.65).div(pow(max(0.55, hr), 1.35));
            const twist = phi.sub(timeU.mul(omega)).add(log(max(0.25, hr)).mul(3.8)).add(uSeed);
            const n1 = tslFbm3(vec3(cos(twist).mul(hr.mul(1.8)), sin(twist).mul(hr.mul(1.8)), hr.mul(0.9).sub(timeU.mul(0.18))), 4);
            const ringWave = sin(hr.mul(19.0).add(n1.mul(4.2)).sub(timeU.mul(0.55))).mul(0.45).add(0.55);
            const plasma = clamp(n1.mul(0.85).add(0.35).mul(ringWave), 0.0, 1.6);
            const dIsco = u.sub(0.045).mul(14.0);
            const iscoHeat = exp(dIsco.mul(dIsco).negate());

            const tang = vec3(hit.z.negate(), 0.0, hit.x).normalize();
            const beta = clamp(sqrt(R_S.div(max(hr, R_S.mul(1.05)).mul(2.0))), 0.08, 0.56);
            const cosTheta = dot(tang, vel.negate());
            const doppler = sqrt(max(0.08, float(1.0).sub(beta.mul(beta)))).div(
              max(0.22, float(1.0).sub(beta.mul(cosTheta)))
            );
            const g = clamp(doppler.mul(sqrt(max(0.14, float(1.0).sub(R_S.div(max(hr, R_S.mul(1.02))))))), 0.42, 1.88);
            const beaming = pow(g, 2.45);

            const temp = clamp(float(1.0).sub(u.mul(0.85)).add(iscoHeat.mul(0.55)).add(n1.sub(0.5).mul(0.28)).add(g.sub(1.0).mul(0.45)), 0.0, 1.45);
            const coolCol = mix(vec3(0.38, 0.10, 0.05), vec3(0.42, 0.09, 0.03), uIsSMBH);
            const midCol = mix(vec3(1.0, 0.54, 0.18), vec3(0.98, 0.42, 0.10), uIsSMBH);
            const hotCol = mix(vec3(0.92, 0.95, 1.0), vec3(1.0, 0.90, 0.62), uIsSMBH);
            const diskCol = mix(
              mix(coolCol, midCol, smoothstep(0.05, 0.58, temp)),
              hotCol,
              smoothstep(0.50, 1.05, temp)
            );
            const passAtten = mix(float(1.0), float(0.82), smoothstep(0.5, 1.5, passCount));
            const brightness = radialEnv.mul(plasma.mul(1.15)).add(iscoHeat.mul(1.45)).mul(beaming).mul(passAtten);
            const dAlpha = clamp(
              radialEnv.mul(plasma.mul(0.46).add(0.42)).add(iscoHeat.mul(0.58)).mul(min(g, float(1.5)).mul(0.32).add(0.68)),
              0.0,
              0.94
            );
            accumCol.addAssign(float(1.0).sub(accumAlpha).mul(diskCol.mul(brightness)).mul(dAlpha));
            accumAlpha.addAssign(float(1.0).sub(accumAlpha).mul(dAlpha));
            passCount.addAssign(1.0);
          });
        });
      });

      const outCol = accumCol.toVar();
      const outAlpha = accumAlpha.toVar();

      const photonDist = abs(minR.sub(R_PHOTON));
      const photonGlow = exp(photonDist.mul(photonDist).mul(-95.0));

      If(captured.greaterThan(0.5), () => {
        outAlpha.assign(1.0);
      }).Else(() => {
        const ringTint = mix(
          mix(vec3(0.68, 0.48, 0.98), vec3(0.95, 0.88, 1.0), uIsAccreting),
          vec3(1.0, 0.86, 0.58),
          uIsSMBH
        );
        const ringStr = mix(float(0.42), float(1.05), uIsAccreting);
        outCol.addAssign(float(1.0).sub(accumAlpha).mul(ringTint.mul(photonGlow.mul(ringStr))));
        outAlpha.assign(max(outAlpha, clamp(photonGlow.mul(mix(float(0.55), float(0.88), uIsAccreting)), 0.0, 0.92)));

        const deflection = acos(clamp(dot(vel, rd), -1.0, 1.0));
        const lensWeight = smoothstep(0.035, 0.28, deflection);
        const worldDir = modelRotU.mul(vel).normalize();
        const lensedBg = sampleStarfield(worldDir).mul(lensWeight).mul(mix(float(1.15), float(0.85), uIsAccreting));
        outCol.addAssign(float(1.0).sub(accumAlpha).mul(lensedBg));
        const bgLum = max(lensedBg.r, max(lensedBg.g, lensedBg.b));
        outAlpha.assign(max(outAlpha, clamp(bgLum.mul(lensWeight).mul(1.1), 0.0, 0.95)));
      });

      const impact = length(cross(ro, rd));
      const boundFade = mix(smoothstep(R_BOUND_F.sub(0.08), R_BOUND_F.sub(1.35), impact), float(1.0), captured);
      const finalCol = outCol.mul(boundFade);
      const toneMapped = finalCol.div(finalCol.mul(0.42).add(1.0));
      return vec4(toneMapped, clamp(outAlpha.mul(boundFade), 0.0, 1.0));
    });

    const out = traceLens();
    const mat = new MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.BackSide,
    });
    mat.colorNode = out.rgb;
    mat.opacityNode = out.a;

    return { lensMat: mat, uTime: timeU, uCamLocal: camLocalU, uModelRot: modelRotU };
  }, [spec.isSMBH, spec.isAccretingBH, spec.jetSeed]);

  useEffect(() => () => lensMat.dispose(), [lensMat]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const dilation = dilationFactorRef?.current ?? 1;
    if (isPlaying) {
      uTime.value += dt * (1.0 + Math.log2(Math.max(1, dilation)) * 0.45);
    } else {
      uTime.value += dt * 0.35;
    }

    const mesh = lensMeshRef.current;
    if (!mesh) return;
    tmpCamLocal.current.copy(state.camera.position);
    mesh.worldToLocal(tmpCamLocal.current);
    uCamLocal.value.copy(tmpCamLocal.current);

    mesh.getWorldQuaternion(tmpQuat.current);
    tmpMat4.current.makeRotationFromQuaternion(tmpQuat.current);
    uModelRot.value.setFromMatrix4(tmpMat4.current);
  });

  const ent: SelectedMapEntity = { kind: 'star', starIdx: spec.starIdx };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return;
    e.stopPropagation();
    onSelectEntity(ent);
  };

  return (
    <group rotation={[0.14, 0, 0.16]}>
      <mesh
        geometry={BH_PICK_GEO}
        scale={spec.visualRadius}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHoverBody(hoverPayload);
        }}
        onPointerOut={() => onHoverBody(null)}
        onClick={handleClick}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onTrackEntity(ent);
        }}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      <mesh
        ref={lensMeshRef}
        geometry={BH_LENS_VOLUME_GEO}
        scale={spec.visualRadius}
        material={lensMat}
        renderOrder={3}
        raycast={() => null}
      />

      <mesh
        geometry={BH_SHADOW_OCCLUDER_GEO}
        scale={spec.visualRadius}
        renderOrder={4}
        raycast={() => null}
      >
        <meshBasicMaterial colorWrite={false} depthWrite depthTest />
      </mesh>

      {spec.isAccretingBH && (
        <RelativisticJetCones3D
          mode={spec.isSMBH ? 'smbh' : 'blackhole'}
          visualRadius={spec.visualRadius}
          isPlaying={isPlaying}
          seed={spec.jetSeed}
        />
      )}
    </group>
  );
};
