/**
 * Zook Astro — Shared Orbital 3D Perlin-Worley Cloud Field & Cast Shadows (TSL)
 *
 * Strictly `three/tsl` nodes + integer `loadCubeAtlasTexel` (`textureLoad`) so
 * orbital volumetric clouds (`tslVolumetricGlobeClouds.ts`), Hybrid globes
 * (`tslAtlasPlanetMaterial.ts`), and Full 2DGS globes (`gslGlobeModifiers.ts`)
 * share identical swirling Coriolis weather fields and synchronized cast shadows
 * across BOTH WebGPU and WebGL2.
 */

import type * as THREE from 'three';
import type { Node } from 'three/webgpu';
import {
  If, abs, acos, atan, clamp, cos, cross, exp, float,
  max, min, mix, normalize, sin, smoothstep, vec3,
} from 'three/tsl';
import { loadCubeAtlasTexel, noise3 } from '../splats/gslGlobeSurfaceRelief';

/** Rotates a 3D unit vector around local Y by `ang` radians. */
export function rotY3(v: Node<'vec3'>, ang: Node<'float'>): Node<'vec3'> {
  const ca = cos(ang);
  const sa = sin(ang);
  return vec3(v.x.mul(ca).sub(v.z.mul(sa)), v.y, v.x.mul(sa).add(v.z.mul(ca)));
}

/**
 * Smooth cellular-like inverted ridge billow for organic orbital cauliflower tops
 * (zero blocky Voronoi cell edges at low raymarch step counts).
 */
export function worley3Fast(p: Node<'vec3'>): Node<'float'> {
  const nA = noise3(p);
  const nB = noise3(p.mul(2.07).add(vec3(3.1, -2.4, 5.2)));
  const billow = float(1.0).sub(abs(nA.mul(2.0).sub(1.0))).mul(0.64)
    .add(float(1.0).sub(abs(nB.mul(2.0).sub(1.0))).mul(0.36));
  return clamp(billow, 0.0, 1.0);
}

/**
 * Evaluates continuous swirling orbital weather density in [0, 1]:
 *   - Rotating terrestrial / ocean / storm worlds: latitude-sheared zonal drift
 *     + dual-scale Coriolis curl-warped baroclinic cyclones & trade-wind fronts
 *     + optional 3D Worley cauliflower ridge sculpting (`detailed = true`).
 *   - Tidally locked worlds (`isLocked > 0.5`): twisted substellar super-cyclone.
 *   - Venusian / Titan shrouds (`shroudW > 0`): super-rotating chevron bands.
 */
export function evalOrbitalCloudMacro(
  localDir: Node<'vec3'>,
  seedShift: Node<'float'>,
  bandFactor: Node<'float'>,
  timeSec: Node<'float'>,
  isLocked: Node<'float'>,
  shroudW: Node<'float'>,
  detailed: boolean
): Node<'float'> {
  const zonalSpeed = float(0.014)
    .add(cos(localDir.y.mul(3.14159)).mul(0.012))
    .mul(float(0.65).add(bandFactor));
  const adv = rotY3(localDir, timeSec.mul(zonalSpeed));

  const seedVec = vec3(seedShift, seedShift.mul(-0.42), seedShift.mul(0.71));
  const s1 = adv.mul(3.6).add(seedVec).add(vec3(0.0, timeSec.mul(0.003), timeSec.mul(-0.0022)));
  const w1 = vec3(
    noise3(s1).sub(0.5),
    noise3(s1.add(vec3(5.2, -3.1, 4.7))).sub(0.5),
    noise3(s1.add(vec3(-4.4, 2.8, -5.3))).sub(0.5)
  );
  const curl1 = cross(adv, w1);
  const s2 = adv.mul(8.4).add(curl1.mul(2.15)).add(seedVec.mul(1.6)).add(vec3(timeSec.mul(-0.0045), timeSec.mul(0.002), timeSec.mul(0.0055)));
  const w2 = vec3(
    noise3(s2).sub(0.5),
    noise3(s2.add(vec3(3.7, -6.1, 2.9))).sub(0.5),
    noise3(s2.add(vec3(-2.5, 4.9, -3.8))).sub(0.5)
  );
  const curl2 = cross(adv, w2);

  const coriolis = float(0.18).add(abs(localDir.y).mul(0.48));
  const warped = normalize(adv.add(curl1.mul(coriolis)).add(curl2.mul(0.18)));

  const bandY = mix(float(3.4), float(8.8), bandFactor);
  const p = vec3(
    warped.x.mul(3.7).add(seedShift),
    warped.y.mul(bandY).sub(seedShift.mul(0.35)),
    warped.z.mul(3.7).add(seedShift.mul(0.65))
  );
  const n0 = noise3(p);
  const n1 = noise3(p.mul(2.25).add(vec3(4.3, -2.7, 1.9)));
  const n2 = noise3(p.mul(4.85).add(vec3(-3.1, 6.2, -2.4)));
  const fbm = n0.mul(0.48).add(n1.mul(0.32)).add(n2.mul(0.20));
  const ridge = float(1.0).sub(abs(n1.mul(2.0).sub(1.0))).mul(0.08);
  const rotBase = fbm.add(ridge).sub(0.04).toVar();

  if (detailed) {
    const n3 = noise3(p.mul(10.0).add(vec3(2.4, -5.1, 4.8)));
    const worley = worley3Fast(warped.mul(7.2).add(seedVec.mul(0.75)));
    rotBase.assign(mix(rotBase.add(n3.mul(0.09)), worley, float(0.28)));
  }

  // Tidally locked substellar super-cyclone centered on +Z
  const lockedVal = float(0.0).toVar();
  If(isLocked.greaterThan(float(0.05)), () => {
    const psi = acos(clamp(localDir.z, -1.0, 1.0));
    const rNorm = psi.div(1.18);
    const twistA = exp(rNorm.mul(-1.35)).mul(4.4)
      .add(float(1.0).sub(smoothstep(0.0, 1.45, rNorm)).mul(1.2))
      .add(timeSec.mul(0.03));
    const cT = cos(twistA);
    const sT = sin(twistA);
    const pTw = vec3(
      localDir.x.mul(cT).sub(localDir.y.mul(sT)),
      localDir.x.mul(sT).add(localDir.y.mul(cT)),
      localDir.z
    );
    const tc0 = noise3(pTw.mul(3.8).add(seedVec));
    const tc1 = noise3(pTw.mul(8.4).add(seedVec.mul(1.3)));
    const turb = tc0.mul(0.56).add(tc1.mul(0.44));
    const theta = atan(pTw.y, pTw.x);
    const armWave = sin(theta.mul(3.0).add(tc0.sub(0.5).mul(1.8))).mul(0.5).add(0.5);
    const eyeDip = mix(float(0.35), float(1.0), smoothstep(0.025, 0.11, psi));
    const eyewall = exp(psi.sub(0.19).div(0.145).mul(psi.sub(0.19).div(0.145)).negate())
      .mul(0.68).mul(mix(float(0.50), float(1.28), turb));
    const armMask = smoothstep(0.04, 0.16, psi).mul(smoothstep(1.85, 0.45, psi));
    const arms = turb.mul(mix(float(0.24), float(1.22), armWave)).mul(armMask);
    lockedVal.assign(smoothstep(0.16, 0.80, eyewall.add(arms.mul(0.95)).mul(eyeDip).mul(smoothstep(2.05, 1.25, psi))));
  });

  // Venusian / Titan super-rotating global chevron shroud
  const shroudVal = float(0.0).toVar();
  If(shroudW.greaterThan(float(0.01)), () => {
    const chevAng = localDir.y.mul(localDir.y).mul(-2.5).add(sin(localDir.y.mul(4.5)).mul(0.45));
    const pChev = rotY3(localDir, chevAng.add(timeSec.mul(0.045)));
    const sn0 = noise3(pChev.mul(2.8).add(vec3(0.0, localDir.y.mul(4.2), 0.0)).add(seedVec));
    const sn1 = noise3(pChev.mul(6.2).add(vec3(sn0.mul(1.1), localDir.y.mul(4.8), 0.0)).add(seedVec));
    const zWave = sin(localDir.y.mul(11.5).add(sn0.sub(0.5).mul(2.4))).mul(0.5).add(0.5);
    shroudVal.assign(clamp(float(0.72).add(mix(sn0.mul(0.58).add(sn1.mul(0.42)), zWave, 0.28).mul(0.28)), 0.72, 1.0));
  });

  return clamp(mix(mix(rotBase, lockedVal, isLocked), shroudVal, shroudW), 0.0, 1.0);
}

export interface OrbitalCastCloudShadowOptions {
  atlasTexture: THREE.DataArrayTexture | null;
  localDir: Node<'vec3'>;
  localL: Node<'vec3'>;
  rawNdl: Node<'float'>;
  uLayers0: Node<'vec4'>;
  uLayers1: Node<'vec4'>;
  hasAtlas: Node<'float'>;
  cloudCoverage: Node<'float'>;
  bandFactor: Node<'float'>;
  seedShift: Node<'float'>;
  timeSec: Node<'float'>;
  cloudDriftY: Node<'float'>;
  isLocked: Node<'float'>;
  isNoSurface: Node<'float'>;
  shadowEnabled: Node<'float'>;
}

/**
 * Evaluates a synchronized 2-tap sun-ray-projected cast cloud shadow factor
 * in `[0.28, 1.0]` shared identically between Hybrid (`tslAtlasPlanetMaterial.ts`)
 * and Full 2DGS (`gslGlobeModifiers.ts`) orbital globes.
 */
export function evalOrbitalCastCloudShadow(opts: OrbitalCastCloudShadowOptions): Node<'float'> {
  const cloudCov = clamp(opts.cloudCoverage, 0.0, 1.0);
  const shadowMul = float(1.0).toVar();

  If(
    cloudCov.greaterThan(float(0.015))
      .and(opts.shadowEnabled.greaterThan(float(0.5)))
      .and(opts.rawNdl.greaterThan(float(-0.04)))
      .and(opts.isNoSurface.lessThan(float(0.5))),
    () => {
      const driftNeg = opts.cloudDriftY.negate();
      const cDir = rotY3(opts.localDir, driftNeg);
      const cL = rotY3(opts.localL, driftNeg);
      const shroudW = smoothstep(0.88, 0.96, cloudCov);
      const invSinSun = float(1.0).div(max(float(0.26), opts.rawNdl));
      const shOffA = min(float(0.055), float(0.019).mul(invSinSun));
      const shOffB = min(float(0.085), float(0.034).mul(invSinSun));
      const shDirA = normalize(cDir.add(cL.mul(shOffA)));
      const shDirB = normalize(cDir.add(cL.mul(shOffB)));

      const shProcA = evalOrbitalCloudMacro(shDirA, opts.seedShift, opts.bandFactor, opts.timeSec, opts.isLocked, shroudW, false);
      const shProcB = evalOrbitalCloudMacro(shDirB, opts.seedShift, opts.bandFactor, opts.timeSec, opts.isLocked, shroudW, false);
      const shField = shProcA.mul(0.68).add(shProcB.mul(0.32)).toVar();

      if (opts.atlasTexture) {
        const tex = opts.atlasTexture;
        If(opts.hasAtlas.greaterThan(0.5), () => {
          const shAtlas = clamp(loadCubeAtlasTexel(tex, shDirA, opts.uLayers0, opts.uLayers1).a, 0.0, 1.0);
          shField.assign(mix(shAtlas, shField, float(0.68)));
        });
      }

      const shThresh = mix(float(0.76), float(0.24), cloudCov);
      const shDens = smoothstep(shThresh.sub(0.05), shThresh.add(0.18), shField);
      const shStrength = shDens
        .mul(smoothstep(float(0.015), float(0.20), cloudCov))
        .mul(smoothstep(float(-0.02), float(0.20), opts.rawNdl))
        .mul(0.46);
      shadowMul.assign(clamp(float(1.0).sub(shStrength), 0.54, 1.0));
    }
  );

  return shadowMul;
}
