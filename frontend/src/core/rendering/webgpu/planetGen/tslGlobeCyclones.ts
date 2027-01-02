/**
 * Zook Astro — Orbital Tropical Cyclones / Hurricanes with Poleward Recurvature & Landfall (TSL)
 *
 * Models 6 deterministic, lifecycle-animated tropical cyclones (3 Northern, 3 Southern)
 * on rotating ocean-bearing worlds:
 *   - Ocean-biased tropical genesis (`|lat| ≈ 8°–13°`)
 *   - Classic C-shaped poleward recurvature (westward Trade steering -> subtropical ridge ->
 *     eastward mid-latitude Westerlies)
 *   - True Coriolis handedness (CCW spin / CW-trailing outer bands in NH;
 *     CW spin / CCW-trailing outer bands in SH)
 *   - Atlas-driven coastal landfall collision (3-tap trail sampling fills the eye,
 *     shears/frays spiral arms, and weakens storms over land & mountain relief)
 *
 * Strictly uses `three/tsl` + integer `loadCubeAtlasTexel` (`textureLoad`) for full
 * WebGPU + WebGL2 compatibility.
 */

import type * as THREE from 'three';
import type { Node } from 'three/webgpu';
import {
  If, acos, atan, clamp, cos, cross, dot, exp, float, floor, fract,
  log, max, min, mix, normalize, pow, sin, smoothstep, step, vec3,
} from 'three/tsl';
import { loadCubeAtlasTexel, noise3 } from '../splats/gslGlobeSurfaceRelief';

export const NUM_ORBITAL_CYCLONES = 6;

const GOLDEN_ANGLE_RAD = 2.399963229728653;

function clampCpu(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstepCpu(lo: number, hi: number, x: number): number {
  const t = clampCpu((x - lo) / Math.max(1e-6, hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Pure CPU mirror of the 3-cell latitude-sheared differential cloud drift rate (rad/s):
 *   - Tropics (`|sinLat| < 0.45`, Trade Winds): gentle westward lag (`~ -0.0032 rad/s`)
 *   - Mid-latitudes (`0.46 < |sinLat| < 0.86`, Ferrel Westerlies): gentle eastward lead (`~ +0.0044 rad/s`)
 *   - Polar Easterlies (`|sinLat| > 0.86`): gentle westward drift (`~ -0.0024 rad/s`)
 */
export function evalOrbitalZonalDriftCpu(sinLat: number, bandFactor: number): number {
  const absY = Math.abs(sinLat);
  const tradeW = 1 - smoothstepCpu(0.38, 0.54, absY);
  const westW = smoothstepCpu(0.38, 0.54, absY) * (1 - smoothstepCpu(0.82, 0.92, absY));
  const polarW = smoothstepCpu(0.82, 0.92, absY);
  const baseRate = tradeW * -0.0032 + westW * 0.0044 + polarW * -0.0024;
  return baseRate * (0.65 + bandFactor * 0.55);
}

/**
 * Pure CPU mirror of a tropical cyclone's poleward C-shaped recurvature track.
 * Unit sphere convention matches `SurfaceGlobe3D.tsx`: `(cosLat*sinLon, sinLat, cosLat*cosLon)`.
 */
export function evalCycloneTrackCpu(
  u: number,
  hemi: 1 | -1,
  lat0Rad: number,
  lat1Rad: number,
  lonBaseRad: number
): { latRad: number; lonRad: number; dir: [number, number, number] } {
  const uu = clampCpu(u, 0, 1);
  const latMag = lat0Rad + (lat1Rad - lat0Rad) * smoothstepCpu(0.0, 0.96, uu);
  const latRad = hemi * latMag;
  const wCurve = smoothstepCpu(0.42, 1.0, uu);
  const dLon = -0.62 * Math.sin(uu * 2.35) + 0.85 * wCurve * wCurve;
  const lonRad = lonBaseRad + dLon;
  const cosLat = Math.cos(latRad);
  return {
    latRad,
    lonRad,
    dir: [cosLat * Math.sin(lonRad), Math.sin(latRad), cosLat * Math.cos(lonRad)],
  };
}

/**
 * Pure CPU mirror of the 3-tap landfall collision physics:
 *   - Open ocean (`elev < seaLevel`): low friction, tight open eye, full intensity
 *   - Coastal/inland (`elev > seaLevel`): high friction, eye fills, storm weakens & shears
 */
export function evalLandfallResponseCpu(
  elevNow: number,
  elevPrev1: number,
  elevPrev2: number,
  seaLevel: number
): { landFriction: number; strengthMul: number; eyeOpen: number } {
  const lo = seaLevel - 0.008;
  const hi = seaLevel + 0.018;
  const landNow = smoothstepCpu(lo, hi, elevNow);
  const landPrev1 = smoothstepCpu(lo, hi, elevPrev1);
  const landPrev2 = smoothstepCpu(lo, hi, elevPrev2);
  const inlandDepth = landNow * 0.45 + landPrev1 * 0.35 + landPrev2 * 0.20;
  const highRelief = smoothstepCpu(seaLevel + 0.05, seaLevel + 0.22, elevNow);
  const landFriction = clampCpu(inlandDepth + highRelief * 0.35, 0, 1);
  const strengthMul = clampCpu(1.0 - smoothstepCpu(0.20, 0.92, landFriction) * 0.82, 0.14, 1.0);
  const eyeOpen = Math.pow(1.0 - landFriction, 1.8);
  return { landFriction, strengthMul, eyeOpen };
}

function hash1Node(x: Node<'float'>): Node<'float'> {
  return fract(sin(x.mul(127.1).add(311.7)).mul(43758.5453123));
}

function cycloneDirAt(
  u: Node<'float'>,
  hemiF: Node<'float'>,
  lat0: Node<'float'>,
  lat1: Node<'float'>,
  lonBase: Node<'float'>
): Node<'vec3'> {
  const uu = clamp(u, 0.0, 1.0);
  const latMag = mix(lat0, lat1, smoothstep(0.0, 0.96, uu));
  const lat = hemiF.mul(latMag);
  const wCurve = smoothstep(0.42, 1.0, uu);
  const dLon = sin(uu.mul(2.35)).mul(-0.62).add(wCurve.mul(wCurve).mul(0.85));
  const lon = lonBase.add(dLon);
  const cosLat = cos(lat);
  return normalize(vec3(cosLat.mul(sin(lon)), sin(lat), cosLat.mul(cos(lon))));
}

export interface PrepareOrbitalCyclonesOptions {
  atlasTexture: THREE.DataArrayTexture | null;
  probeDir: Node<'vec3'>;
  uLayers0: Node<'vec4'>;
  uLayers1: Node<'vec4'>;
  hasAtlas: Node<'float'>;
  seaLevel: Node<'float'>;
  hasLiquid: Node<'float'>;
  cloudCoverage: Node<'float'>;
  seedShift: Node<'float'>;
  bandFactor: Node<'float'>;
  timeSec: Node<'float'>;
  isLocked: Node<'float'>;
  shroudW: Node<'float'>;
}

export interface PreparedCycloneSlot {
  eyeDir: Node<'vec3'>;
  tanE: Node<'vec3'>;
  tanN: Node<'vec3'>;
  hemi: number;
  hemiF: Node<'float'>;
  radius: Node<'float'>;
  cosCutoff: Node<'float'>;
  strength: Node<'float'>;
  landFriction: Node<'float'>;
  eyeOpen: Node<'float'>;
  trackPhase: Node<'float'>;
  spinPhase: Node<'float'>;
  armSeed: Node<'float'>;
}

export interface CycloneEvalResult {
  density: Node<'float'>;
  eyeCarve: Node<'float'>;
  towerBoost: Node<'float'>;
}

/**
 * Computes and caches per-fragment cyclone kinematics, ocean-genesis snap, and
 * proximity-gated 3-tap atlas landfall collision ONCE before any raymarch loop.
 */
export function prepareOrbitalCyclones(
  opts: PrepareOrbitalCyclonesOptions
): PreparedCycloneSlot[] {
  const globalMask = opts.hasLiquid
    .mul(step(float(0.001), opts.seaLevel))
    .mul(smoothstep(float(0.14), float(0.42), opts.cloudCoverage))
    .mul(float(1.0).sub(opts.isLocked))
    .mul(float(1.0).sub(opts.shroudW));

  const slots: PreparedCycloneSlot[] = [];

  for (let k = 0; k < NUM_ORBITAL_CYCLONES; k++) {
    const hemi: 1 | -1 = k < 3 ? 1 : -1;
    const hemiF = float(hemi);
    const localSlot = k % 3;
    const sBase = opts.seedShift.mul(13.71).add(float(k * 17.31 + 1.9));

    const hLon = hash1Node(sBase.add(1.3));
    const hPhase = hash1Node(sBase.add(4.7));
    const hLat0 = hash1Node(sBase.add(9.1));
    const hLat1 = hash1Node(sBase.add(13.7));
    const hSize = hash1Node(sBase.add(19.3));
    const hSpd = hash1Node(sBase.add(23.9));
    const armSeed = hash1Node(sBase.add(31.1));

    const cycleSpeed = float(0.0085).add(hSpd.mul(0.0035))
      .mul(float(0.75).add(opts.bandFactor.mul(0.45)));
    const rawCycle = opts.timeSec.mul(cycleSpeed).add(hPhase);
    const u = fract(rawCycle);
    const cycleId = floor(rawCycle);

    const slotLonOffset = float((localSlot * Math.PI * 2) / 3 + (hemi === -1 ? Math.PI / 3 : 0));
    const lonBase = slotLonOffset
      .add(hLon.sub(0.5).mul(1.05))
      .add(cycleId.mul(GOLDEN_ANGLE_RAD))
      .toVar();

    const lat0 = mix(float(0.14), float(0.23), hLat0);
    const lat1 = mix(float(0.68), float(0.90), hLat1);

    const genesisOcean = float(1.0).toVar();
    if (opts.atlasTexture) {
      const tex = opts.atlasTexture;
      If(opts.hasAtlas.greaterThan(float(0.5)).and(globalMask.greaterThan(float(0.01))), () => {
        const gDir0 = cycloneDirAt(float(0.05), hemiF, lat0, lat1, lonBase);
        const gElev0 = clamp(loadCubeAtlasTexel(tex, gDir0, opts.uLayers0, opts.uLayers1).x, 0.0, 1.0);
        If(gElev0.greaterThan(opts.seaLevel.add(0.005)), () => {
          lonBase.addAssign(float(0.65));
        });
        const gDir1 = cycloneDirAt(float(0.05), hemiF, lat0, lat1, lonBase);
        const gElev1 = clamp(loadCubeAtlasTexel(tex, gDir1, opts.uLayers0, opts.uLayers1).x, 0.0, 1.0);
        genesisOcean.assign(smoothstep(opts.seaLevel.add(0.022), opts.seaLevel.sub(0.012), gElev1));
      });
    }

    const eyeDir = cycloneDirAt(u, hemiF, lat0, lat1, lonBase);
    const rawTanE = vec3(eyeDir.z, float(0.0), eyeDir.x.negate());
    const tanE = normalize(rawTanE.add(vec3(1e-5, 0.0, 0.0)));
    const tanN = normalize(cross(eyeDir, tanE));

    const radius = mix(float(0.24), float(0.36), hSize)
      .mul(mix(float(0.88), float(1.16), smoothstep(float(0.35), float(0.85), opts.cloudCoverage)));
    // Cosine cutoff with modest margin so outer spiral rainbands clip cleanly.
    const cosCutoff = cos(min(float(0.68), radius.mul(1.22)));

    const landFriction = float(0.0).toVar();
    const landDecay = float(1.0).toVar();
    const eyeOpen = float(1.0).toVar();

    if (opts.atlasTexture) {
      const tex = opts.atlasTexture;
      If(
        opts.hasAtlas.greaterThan(float(0.5))
          .and(globalMask.greaterThan(float(0.01)))
          .and(dot(opts.probeDir, eyeDir).greaterThan(float(0.82))),
        () => {
          const prevDir1 = cycloneDirAt(max(float(0.02), u.sub(0.10)), hemiF, lat0, lat1, lonBase);
          const prevDir2 = cycloneDirAt(max(float(0.02), u.sub(0.22)), hemiF, lat0, lat1, lonBase);
          const eNow = clamp(loadCubeAtlasTexel(tex, eyeDir, opts.uLayers0, opts.uLayers1).x, 0.0, 1.0);
          const eP1 = clamp(loadCubeAtlasTexel(tex, prevDir1, opts.uLayers0, opts.uLayers1).x, 0.0, 1.0);
          const eP2 = clamp(loadCubeAtlasTexel(tex, prevDir2, opts.uLayers0, opts.uLayers1).x, 0.0, 1.0);

          const lo = opts.seaLevel.sub(0.008);
          const hi = opts.seaLevel.add(0.018);
          const lNow = smoothstep(lo, hi, eNow);
          const lP1 = smoothstep(lo, hi, eP1);
          const lP2 = smoothstep(lo, hi, eP2);
          const inland = lNow.mul(0.45).add(lP1.mul(0.35)).add(lP2.mul(0.20));
          const highRelief = smoothstep(opts.seaLevel.add(0.05), opts.seaLevel.add(0.22), eNow);
          const fric = clamp(inland.add(highRelief.mul(0.35)), 0.0, 1.0);

          landFriction.assign(fric);
          landDecay.assign(clamp(float(1.0).sub(smoothstep(0.20, 0.92, fric).mul(0.82)), 0.14, 1.0));
          eyeOpen.assign(pow(max(float(0.0), float(1.0).sub(fric)), 1.8));
        }
      );
    }

    const lifeEnv = smoothstep(float(0.0), float(0.13), u)
      .mul(smoothstep(float(1.0), float(0.78), u));
    const strength = lifeEnv.mul(genesisOcean).mul(landDecay).mul(globalMask);

    const spinRate = float(0.24).add(hSpd.mul(0.10));
    const spinPhase = opts.timeSec.mul(spinRate).add(armSeed.mul(6.2831853));

    slots.push({
      eyeDir,
      tanE,
      tanN,
      hemi,
      hemiF,
      radius,
      cosCutoff,
      strength,
      landFriction,
      eyeOpen,
      trackPhase: u,
      spinPhase,
      armSeed,
    });
  }

  return slots;
}

/**
 * Evaluates combined density, eye carving factor, and 3D eyewall tower boost
 * at body-fixed unit vector `bodyDir` across all prepared tropical cyclone slots.
 */
export function evalOrbitalCyclonesAtDir(
  slots: readonly PreparedCycloneSlot[],
  bodyDir: Node<'vec3'>,
  seedShift: Node<'float'>,
  detailed: boolean
): CycloneEvalResult {
  const bestDens = float(0.0).toVar();
  const eyeCarve = float(1.0).toVar();
  const towerBoost = float(0.0).toVar();
  const seedVec = vec3(seedShift, seedShift.mul(-0.42), seedShift.mul(0.71));

  for (let k = 0; k < slots.length; k++) {
    const s = slots[k];
    const cosD = dot(bodyDir, s.eyeDir);

    If(s.strength.greaterThan(float(0.015)).and(cosD.greaterThan(s.cosCutoff)), () => {
      const r = acos(clamp(cosD, -1.0, 1.0));
      const rNormRaw = r.div(max(s.radius, float(0.05)));

      const lx = dot(bodyDir, s.tanE);
      const ly = dot(bodyDir, s.tanN);

      // Mid-latitude extratropical comma elongation along the eastward-poleward tail.
      const commaAmt = smoothstep(float(0.48), float(0.95), s.trackPhase);
      const shearShift = commaAmt.mul(0.24).mul(max(float(0.0), ly.mul(s.hemiF))).div(max(s.radius, float(0.05)));
      const lxAdj = lx.sub(shearShift.mul(s.radius));
      const theta = atan(ly, lxAdj);

      // Coriolis-correct spiral (with looser pitch so arms sweep into realistic synoptic bands):
      //   NH (`hemi = +1`): CCW spin (`theta - spinPhase`), outer arms trail CW (`+2.95 * log(r)`).
      //   SH (`hemi = -1`): CW spin (`theta + spinPhase`), outer arms trail CCW (`-2.95 * log(r)`).
      const rNorm = rNormRaw.mul(mix(float(1.0), float(0.84), commaAmt.mul(step(float(0.0), lxAdj)))).toVar();
      const spiralAng = theta
        .sub(s.spinPhase.mul(s.hemiF))
        .add(log(rNorm.add(0.055)).mul(float(2.95 * s.hemi)))
        .toVar();

      const turb = float(0.62).toVar();
      const fbmBreak = float(0.68).toVar();
      if (detailed) {
        // Strong multi-scale advection warp breaks up geometric symmetry into real satellite eddies.
        const nWarp = noise3(bodyDir.mul(10.5).add(seedVec.mul(1.6)).add(vec3(s.armSeed.mul(5.1), 0.0, s.armSeed.mul(-3.7))));
        const nFine = noise3(bodyDir.mul(24.0).add(seedVec.mul(2.3)).add(vec3(nWarp.mul(1.8), nWarp.mul(-1.4), s.armSeed.mul(2.9))));
        const warpGain = mix(float(1.65), float(2.85), s.landFriction);
        spiralAng.addAssign(nWarp.sub(0.5).mul(warpGain).add(nFine.sub(0.5).mul(0.85)));
        rNorm.addAssign(nWarp.sub(0.5).mul(0.16).mul(smoothstep(float(0.08), float(0.35), rNorm)));
        turb.assign(clamp(nWarp.mul(0.56).add(nFine.mul(0.44)), 0.0, 1.0));
        fbmBreak.assign(smoothstep(float(0.18), float(0.82), turb));
      }

      // Natural quadrant asymmetry (stronger right-front convection & trailing outflow tail).
      const asym = float(0.76).add(sin(theta.sub(s.spinPhase.mul(s.hemiF)).add(s.armSeed.mul(6.28))).mul(0.28));

      // 1. Tight pinhole eye over open oceans (fills softly on coastal landfall).
      const eyeProfile = float(1.0).sub(smoothstep(float(0.018), float(0.058), rNorm));
      const matureOpen = s.eyeOpen.mul(smoothstep(float(0.18), float(0.62), s.strength));
      const slotCarve = mix(float(1.0), float(0.22), eyeProfile.mul(matureOpen));
      eyeCarve.assign(min(eyeCarve, slotCarve));

      // 2. Broad, billowing Central Dense Overcast (CDO) shield around the eye.
      const cdoFalloff = rNorm.div(mix(float(0.31), float(0.42), s.landFriction));
      const cdo = exp(cdoFalloff.mul(cdoFalloff).negate())
        .mul(smoothstep(float(0.018), float(0.070), rNorm))
        .mul(mix(float(0.52), float(1.05), fbmBreak))
        .mul(mix(float(0.78), float(0.42), s.landFriction))
        .mul(asym);

      // 3. Subtle towering convective eyewall crest just outside the pinhole eye.
      const wallRad = mix(float(0.078), float(0.125), s.landFriction);
      const wallW = mix(float(0.052), float(0.095), s.landFriction);
      const dWall = rNorm.sub(wallRad).div(wallW);
      const eyewall = exp(dWall.mul(dWall).negate())
        .mul(mix(float(0.58), float(0.26), s.landFriction))
        .mul(mix(float(0.65), float(1.18), turb));

      // 4. Feathery asymmetric spiral rainbands & trailing cirrus outflow fading smoothly to zero.
      const arm2 = sin(spiralAng.mul(2.0).add(s.armSeed.mul(6.28))).mul(0.5).add(0.5);
      const arm3 = sin(spiralAng.mul(3.0).sub(s.armSeed.mul(3.14))).mul(0.5).add(0.5);
      const armWave = pow(max(float(0.0), mix(arm2, arm3, float(0.45))), 1.15);
      const armMask = smoothstep(float(0.05), float(0.18), rNorm)
        .mul(pow(smoothstep(float(1.02), float(0.18), rNorm), 1.35));
      const bandDensity = armWave.mul(armMask).mul(mix(float(0.26), float(1.12), fbmBreak)).mul(asym);

      // Gentle overcast fill inside the pinhole eye as landfall friction collapses the eyewall.
      const landFill = eyeProfile.mul(s.landFriction).mul(0.46);
      const edgeFeather = smoothstep(float(1.0), float(0.52), rNorm);
      const rawStorm = clamp(cdo.add(eyewall).add(bandDensity.mul(0.84)).add(landFill), 0.0, 1.0);
      const slotDens = rawStorm.mul(s.strength).mul(edgeFeather)
        .mul(mix(float(1.0), float(0.22), eyeProfile.mul(matureOpen)));

      bestDens.assign(max(bestDens, slotDens));
      towerBoost.assign(max(towerBoost, eyewall.mul(0.45).add(cdo.mul(0.24)).mul(s.strength).mul(float(1.0).sub(s.landFriction.mul(0.62)))));
    });
  }

  return {
    density: clamp(bestDens, 0.0, 1.0),
    eyeCarve: clamp(eyeCarve, 0.06, 1.0),
    towerBoost: clamp(towerBoost, 0.0, 0.42),
  };
}
