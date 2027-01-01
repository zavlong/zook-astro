/**
 * Zook Astro — `gaussian-splat-lite` TSL `SplatModifier`s for 5-Deck Gas Giants & Polar Aurorae
 *
 * Pure `three/tsl` nodes (WebGPU compute + WebGL2 fallback safe):
 *  - `createGslGasGiantModifier()`: differential zonal jet streams (`u(lat)` advecting splat
 *    centers + quaternions around Y), rotating Great Red / Dark Spot + secondary ovals +
 *    Kelvin-Helmholtz belt-edge festoons, 4 atmospheric chemistry archetypes (Jupiter, Saturn,
 *    Neptune/Uranus, 1500 K Hot Jupiter), 4-step deck self-shadowing, Mie terminator & limb glow.
 *  - `createGslGlobeAuroraModifier()`: travelling Alfvén-wave curtain pleats across both
 *    `11 deg`-tilted magnetic ovals, flickering precipitation rays, and spectroscopic N2/O2
 *    (`427.8 / 557.7 / 630.0 nm`) + H2/He UV-cyan/violet-magenta HDR emission ramps.
 */

import * as THREE from 'three';
import { SplatModifier } from 'gaussian-splat-lite';
import type { Node } from 'three/webgpu';
import {
  If, abs, atan, clamp, cos, dot, exp, float, floor, fract,
  length, max, min, mix, normalize, pow, sin, smoothstep, sqrt, step, uint,
  vec3, vec4,
} from 'three/tsl';
import type { PlanetParams } from '../planetGen/planetParams';
import type { PlanetVisualPalette } from '../planetGen/planetParamsBuilder';
import { GSL_AURORA_DIPOLE_TILT_RAD } from './gslGlobeWorker';

const scratchColor = new THREE.Color();

/** Resolves gas-giant chemistry archetype (`0`=Jupiter, `1`=Saturn, `2`=Ice Giant, `3`=Hot Jupiter). */
export function resolveGasGiantStyle(
  params: PlanetParams, palette: PlanetVisualPalette, override?: number
): number {
  if (override !== undefined && Number.isFinite(override)) {
    return Math.min(3, Math.max(0, Math.round(override)));
  }
  if (params.eqTemp >= 900) return 3;
  scratchColor.set(palette.landLowHex);
  const landBlueDom = scratchColor.b > scratchColor.r * 1.15 && scratchColor.b > 0.35;
  scratchColor.set(palette.atmoHex);
  const atmoBlueDom = scratchColor.b > scratchColor.r * 1.18 && scratchColor.b > 0.50;
  if (landBlueDom || atmoBlueDom) return 2;
  const seedMod = (params.planetSeed >>> 0) % 3;
  return seedMod === 1 || (params.eqTemp < 115 && (params.planetSeed & 1) === 1) ? 1 : 0;
}

/** Resolves magnetospheric polar aurora intensity `[0..2]` from planetary atmosphere & spin dynamo. */
export function resolveAuroraIntensity(
  params: PlanetParams, palette: PlanetVisualPalette, override?: number
): number {
  if (override !== undefined && Number.isFinite(override)) {
    return Math.min(2.0, Math.max(0.0, override));
  }
  const pBar = params.surfacePressureBar ?? (palette.isNoSurface ? 10 : palette.atmosphereOpacity);
  if (palette.atmosphereOpacity < 0.08 && pBar < 0.01) return 0.0;
  if (palette.isNoSurface) {
    return params.eqTemp >= 900 ? 0.58 : params.rotationBands >= 1.0 ? 0.92 : 0.65;
  }
  if (palette.isMolten || params.rotationBands <= 0.25) return 0.0;
  const spinFactor = Math.min(1.0, Math.max(0.2, params.rotationBands / 3.0));
  const gravFactor = Math.min(1.0, Math.max(0.25, params.gravity / 0.85));
  return Math.min(1.0, Math.max(0.0, 0.78 * spinFactor * gravFactor * Math.min(1.0, palette.atmosphereOpacity * 2.2)));
}

function hash3(p: Node<'vec3'>): Node<'float'> {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453123));
}

function noise3(p: Node<'vec3'>): Node<'float'> {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0)));
  const nx00 = mix(hash3(i), hash3(i.add(vec3(1.0, 0.0, 0.0))), u.x);
  const nx10 = mix(hash3(i.add(vec3(0.0, 1.0, 0.0))), hash3(i.add(vec3(1.0, 1.0, 0.0))), u.x);
  const nx01 = mix(hash3(i.add(vec3(0.0, 0.0, 1.0))), hash3(i.add(vec3(1.0, 0.0, 1.0))), u.x);
  const nx11 = mix(hash3(i.add(vec3(0.0, 1.0, 1.0))), hash3(i.add(vec3(1.0, 1.0, 1.0))), u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

/** Right-handed rotation of `v` around `+Y` by `ang` radians (matches XYZW axis-angle quaternion). */
function rotYRH(v: Node<'vec3'>, ang: Node<'float'>): Node<'vec3'> {
  const ca = cos(ang), sa = sin(ang);
  return vec3(v.x.mul(ca).add(v.z.mul(sa)), v.y, v.z.mul(ca).sub(v.x.mul(sa)));
}

/** Hamilton quaternion product `a * b` for XYZW unit quaternions. */
function quatMul(a: Node<'vec4'>, b: Node<'vec4'>): Node<'vec4'> {
  return vec4(
    a.w.mul(b.x).add(a.x.mul(b.w)).add(a.y.mul(b.z)).sub(a.z.mul(b.y)),
    a.w.mul(b.y).sub(a.x.mul(b.z)).add(a.y.mul(b.w)).add(a.z.mul(b.x)),
    a.w.mul(b.z).add(a.x.mul(b.y)).sub(a.y.mul(b.x)).add(a.z.mul(b.w)),
    a.w.mul(b.w).sub(a.x.mul(b.x)).sub(a.y.mul(b.y)).sub(a.z.mul(b.z))
  );
}

function wrapDeltaLon(d: Node<'float'>): Node<'float'> {
  return fract(d.div(6.2831853).add(0.5)).sub(0.5).mul(6.2831853);
}

/** Alternating zonal jet velocity `u(lat)` (prograde equatorial jet + alternating temperate belts). */
function evalZonalJetSpeed(latY: Node<'float'>, bandFactor: Node<'float'>, shellT: Node<'float'>): Node<'float'> {
  const eqJet = exp(latY.mul(latY).mul(-12.5)).mul(0.088);
  const altJets = cos(latY.mul(18.5)).mul(0.044).add(sin(latY.mul(33.0)).mul(0.019));
  const polarDamp = float(1.0).sub(smoothstep(float(0.76), float(0.99), abs(latY)).mul(0.65));
  return eqJet.add(altJets).mul(polarDamp).mul(float(0.84).add(shellT.mul(0.34)))
    .mul(float(0.65).add(bandFactor.mul(0.75)));
}

/**
 * Evaluates banded turbulent gas-giant height/density field, including Great Red/Dark Spot
 * vortex, secondary oval storm eyes, and Kelvin-Helmholtz belt-boundary festoon curls.
 */
function evalGasTurbulence(
  dir: Node<'vec3'>, seedShift: Node<'float'>, bandFactor: Node<'float'>, timeSec: Node<'float'>
) {
  const y = dir.y;
  const lon = atan(dir.z, dir.x);
  const seedVec = vec3(seedShift, seedShift.mul(-0.47), seedShift.mul(0.73));

  // Primary anticyclonic Great Red / Great Dark Spot vortex (~21 deg South, sunlit front hemisphere)
  const dLon1 = wrapDeltaLon(lon.sub(float(1.18).add(sin(seedShift).mul(0.32)).add(timeSec.mul(0.016))));
  const dLat1 = y.sub(float(-0.36));
  const r2_1 = dLon1.div(0.27).mul(dLon1.div(0.27)).add(dLat1.div(0.13).mul(dLat1.div(0.13)));
  const r1 = sqrt(max(r2_1, float(1e-4)));
  const grsCore = exp(r2_1.mul(-1.85));
  const grsCollar = exp(abs(r1.sub(0.82)).mul(-6.5)).mul(0.85);
  const grsSwirl = sin(atan(dLat1.div(0.13), dLon1.div(0.27)).mul(3.0).add(r1.mul(8.5)).sub(timeSec.mul(0.65)));

  // Secondary oval storm eyes (North temperate + South high-lat Oval BA)
  const dLon2 = wrapDeltaLon(lon.sub(seedShift.mul(-1.7).add(2.2).sub(timeSec.mul(0.022))));
  const dLat2 = y.sub(float(0.42));
  const oval2 = exp(dLon2.div(0.13).mul(dLon2.div(0.13)).add(dLat2.div(0.068).mul(dLat2.div(0.068))).mul(-2.2));

  const dLon3 = wrapDeltaLon(lon.sub(seedShift.mul(3.1).sub(1.9).add(timeSec.mul(0.028))));
  const dLat3 = y.sub(float(-0.56));
  const oval3 = exp(dLon3.div(0.11).mul(dLon3.div(0.11)).add(dLat3.div(0.056).mul(dLat3.div(0.056))).mul(-2.4));

  // Kelvin-Helmholtz festoon curls shearing along high-shear belt boundaries
  const shearEdge = abs(sin(y.mul(18.5)));
  const n0 = noise3(vec3(dir.x.mul(3.8), y.mul(mix(float(7.5), float(13.5), bandFactor)), dir.z.mul(3.8)).add(seedVec));
  const khWave = sin(lon.mul(13.0).sub(timeSec.mul(0.38)).add(n0.mul(4.6)).add(y.mul(9.0)))
    .mul(shearEdge).mul(float(1.0).sub(grsCore.mul(0.75)));
  const festoonMask = smoothstep(float(0.48), float(0.92), khWave.mul(0.5).add(0.5)).mul(shearEdge);

  const yWarped = y.add(n0.sub(0.5).mul(0.095)).add(khWave.mul(0.036)).add(grsCore.mul(grsSwirl).mul(0.032));
  const bandFreq = mix(float(11.5), float(21.0), bandFactor);
  const bandWave = sin(yWarped.mul(bandFreq).add(seedShift)).mul(0.62)
    .add(cos(yWarped.mul(bandFreq.mul(2.15)).sub(seedShift.mul(1.4))).mul(0.26))
    .add(sin(yWarped.mul(bandFreq.mul(3.8)).add(n0.mul(3.0))).mul(0.12));

  const pFine = vec3(dir.x.mul(9.5).add(khWave.mul(0.55)), yWarped.mul(22.0), dir.z.mul(9.5)).add(seedVec.mul(1.7));
  const streak = noise3(pFine).mul(0.62).add(noise3(pFine.mul(2.35).add(vec3(3.1, -4.4, 2.7))).mul(0.38));

  const bandCoord = clamp(bandWave.mul(0.5).add(0.5).add(streak.sub(0.5).mul(0.24)), 0.0, 1.0);
  const cloudHeight = clamp(
    bandCoord.mul(0.58).add(streak.mul(0.28)).add(grsCore.mul(0.30)).add(grsCollar.mul(0.18)).add(oval2.add(oval3).mul(0.22)),
    0.0, 1.0
  );
  return {
    bandT: bandCoord,
    heightVal: cloudHeight,
    grsMask: clamp(grsCore.mul(float(0.85).add(grsSwirl.mul(0.15))), 0.0, 1.0),
    grsCollar,
    festOval: clamp(festoonMask.add(oval2.add(oval3).mul(0.85)), 0.0, 1.0),
  };
}

/** Creates the Animated 5-Deck Orbital Gas Giant `SplatModifier` (up to `450k` splats). */
export function createGslGasGiantModifier() {
  return new SplatModifier({
    uniforms: {
      planetOrigin: { type: 'worldPosition', value: new THREE.Vector3(0, 0, 0) },
      cameraPos: { type: 'worldPosition', value: new THREE.Vector3(0, 0, 3.25) },
      invMeshRot: { type: 'mat3', value: new THREE.Matrix3() },
      meshRot: { type: 'mat3', value: new THREE.Matrix3() },
      lightDir: { type: 'vec3', value: new THREE.Vector3(24, 10, 14) },
      starColor: { type: 'vec3', value: new THREE.Color('#fff4e6') },
      bandPrimary: { type: 'vec3', value: new THREE.Color('#e7caa4') },
      bandSecondary: { type: 'vec3', value: new THREE.Color('#b8764a') },
      atmoColor: { type: 'vec3', value: new THREE.Color('#e6c08a') },
      /** `(radius, gasGiantStyle 0..3, seedLow, timeSec)` */
      gasParams: { type: 'vec4', value: new THREE.Vector4(1.0, 0.0, 42.0, 0.0) },
      /** `(sizeScale, opacityScale, bandFactor, eqTempK)` */
      gasStyle: { type: 'vec4', value: new THREE.Vector4(1.0, 1.0, 0.55, 125.0) },
    },
    tsl: (splat, u) => {
      const radius = max(float(0.01), u.gasParams.x);
      const styleF = u.gasParams.y;
      const seedShift = u.gasParams.z.mul(0.013);
      const timeSec = u.gasParams.w;
      const sizeScale = clamp(u.gasStyle.x, 0.5, 1.8);
      const opScale = clamp(u.gasStyle.y, 0.2, 2.2);
      const bandFactor = clamp(u.gasStyle.z, 0.0, 1.0);
      const eqTempK = u.gasStyle.w;

      const worldRel = splat.center.sub(u.planetOrigin);
      const rLen = length(worldRel);
      const localDir0 = u.invMeshRot.mul(worldRel.div(max(rLen, float(1e-4))));
      const shellT = clamp(rLen.div(radius).sub(0.988).div(0.036), 0.0, 1.0);

      // Real-time differential zonal jet advection (centers + orientations rotate smoothly around Y)
      const deltaLon = evalZonalJetSpeed(localDir0.y, bandFactor, shellT).mul(timeSec);
      const advLocalDir = rotYRH(localDir0, deltaLon);
      const advWorldDir = normalize(u.meshRot.mul(advLocalDir));
      const facing = dot(advWorldDir, normalize(u.cameraPos.sub(u.planetOrigin)));

      If(facing.lessThan(float(-0.34)), () => {
        splat.scale.assign(vec3(0.0));
        splat.color.a.assign(float(0.0));
      }).Else(() => {
        splat.center.assign(u.planetOrigin.add(advWorldDir.mul(rLen)));
        const spinAxisW = normalize(u.meshRot.mul(vec3(0.0, 1.0, 0.0)));
        const halfA = deltaLon.mul(0.5);
        splat.rotation.assign(normalize(quatMul(vec4(spinAxisW.mul(sin(halfA)), cos(halfA)), splat.rotation)));

        const { bandT, heightVal, grsMask, grsCollar, festOval } = evalGasTurbulence(advLocalDir, seedShift, bandFactor, timeSec);

        const isSaturn = step(0.5, styleF).mul(float(1.0).sub(step(1.5, styleF)));
        const isIce = step(1.5, styleF).mul(float(1.0).sub(step(2.5, styleF)));
        const isHot = step(2.5, styleF);

        // 0: Jupiter (cream/ochre/rust/terracotta + slate festoons + ivory GRS collar + vivid crimson GRS)
        const jupBand = mix(mix(vec3(0.58, 0.28, 0.16), vec3(0.84, 0.64, 0.42), smoothstep(0.14, 0.58, bandT)), vec3(0.95, 0.90, 0.80), smoothstep(0.58, 0.92, bandT));
        const jupFest = mix(jupBand, vec3(0.42, 0.50, 0.60), festOval.mul(0.32).mul(float(1.0).sub(shellT.mul(0.4))));
        const jupCollar = mix(jupFest, vec3(0.98, 0.92, 0.80), grsCollar.mul(0.45));
        const jupCol = mix(jupCollar, vec3(0.92, 0.22, 0.08), smoothstep(0.16, 0.72, grsMask).mul(0.95));
        // 1: Saturn (pale champagne gold / butterscotch + olive-taupe polar hood)
        const satBand = mix(mix(vec3(0.76, 0.60, 0.38), vec3(0.91, 0.82, 0.62), smoothstep(0.12, 0.62, bandT)), vec3(0.97, 0.93, 0.80), smoothstep(0.62, 0.94, bandT));
        const satCol = mix(mix(satBand, vec3(0.88, 0.68, 0.42), grsMask.mul(0.45)), vec3(0.46, 0.48, 0.44), smoothstep(0.72, 0.94, abs(advLocalDir.y)).mul(0.58));
        // 2: Neptune / Uranus (deep cobalt / cerulean methane + dark spot + white cirrus streaks)
        const iceBand = mix(mix(vec3(0.08, 0.24, 0.56), vec3(0.18, 0.52, 0.82), smoothstep(0.15, 0.65, bandT)), vec3(0.44, 0.76, 0.94), smoothstep(0.65, 0.95, bandT));
        const iceCol = mix(
          mix(iceBand, vec3(0.04, 0.10, 0.32), smoothstep(0.18, 0.70, grsMask).mul(0.85)),
          vec3(0.88, 0.96, 1.0), smoothstep(0.58, 0.88, heightVal).mul(smoothstep(0.52, 0.95, shellT)).mul(0.78)
        );
        // 3: Hot Jupiter (dark silicate/obsidian bands + incandescent 1500 K dayside thermal glow)
        const hotCol = mix(mix(vec3(0.12, 0.08, 0.14), vec3(0.42, 0.18, 0.14), smoothstep(0.18, 0.68, bandT)), vec3(0.74, 0.46, 0.28), smoothstep(0.68, 0.94, bandT));

        const archetypeCol = jupCol.mul(float(1.0).sub(isSaturn).sub(isIce).sub(isHot))
          .add(satCol.mul(isSaturn)).add(iceCol.mul(isIce)).add(hotCol.mul(isHot));
        const baseAlbedo = mix(archetypeCol, mix(u.bandSecondary, u.bandPrimary, bandT), float(0.18));

        // 4-step sun-marching depth self-shadowing across the 5 vertical gas decks
        const L = normalize(u.lightDir);
        const localL = normalize(u.invMeshRot.mul(L));
        const depthMul = float(1.0).sub(shellT.mul(0.58));
        const h1 = evalGasTurbulence(normalize(advLocalDir.add(localL.mul(0.020).mul(depthMul))), seedShift, bandFactor, timeSec).heightVal;
        const h2 = evalGasTurbulence(normalize(advLocalDir.add(localL.mul(0.055).mul(depthMul))), seedShift, bandFactor, timeSec).heightVal;
        const h3 = evalGasTurbulence(normalize(advLocalDir.add(localL.mul(0.115).mul(depthMul))), seedShift, bandFactor, timeSec).heightVal;
        const h4 = evalGasTurbulence(normalize(advLocalDir.add(localL.mul(0.210).mul(depthMul))), seedShift, bandFactor, timeSec).heightVal;
        const tau = max(float(0.0), h1.sub(heightVal).add(0.26))
          .add(max(float(0.0), h2.sub(heightVal).add(0.24)).mul(0.85))
          .add(max(float(0.0), h3.sub(heightVal).add(0.20)).mul(0.68))
          .add(max(float(0.0), h4.sub(heightVal).add(0.16)).mul(0.50))
          .mul(mix(float(1.55), float(0.48), shellT)).add(float(1.0).sub(shellT).mul(0.58));

        const deckLit = clamp(exp(tau.mul(-1.32)).mul(float(1.0).sub(exp(tau.mul(-2.8)).mul(0.32))).mul(mix(float(0.68), float(1.30), shellT)), 0.08, 1.32);
        const rawNdl = dot(advWorldDir, L);
        const ndl = pow(smoothstep(float(-0.04), float(0.42), rawNdl), 1.35);
        const termBand = smoothstep(float(-0.22), float(0.04), rawNdl).mul(float(1.0).sub(smoothstep(float(0.04), float(0.32), rawNdl)));

        const V = normalize(u.cameraPos.sub(splat.center));
        const cosScatter = max(float(0.0), dot(normalize(splat.center.sub(u.cameraPos)), L));
        const mieScatter = pow(cosScatter, 10.0).mul(0.95).add(pow(cosScatter, 2.5).mul(0.24));

        const starTint = mix(vec3(1.0), u.starColor, 0.30);
        const dayLit = mix(mix(baseAlbedo.mul(0.36), u.atmoColor.mul(0.24), float(0.30)), baseAlbedo.mul(starTint).mul(1.24), deckLit);
        const warmTerm = mix(vec3(1.25, 0.44, 0.20), vec3(1.42, 0.78, 0.36), shellT).mul(starTint);
        const litWithTerm = mix(dayLit, warmTerm, termBand.mul(0.52).mul(float(1.0).sub(isIce.mul(0.55))));
        const mieRim = mix(vec3(1.32, 0.88, 0.52), vec3(0.56, 0.88, 1.32), isIce)
          .mul(mieScatter).mul(termBand.mul(0.85).add(ndl.mul(0.24))).mul(float(0.35).add(shellT.mul(0.65)));

        const fresnel = pow(clamp(float(1.0).sub(max(float(0.0), dot(advWorldDir, V))), 0.0, 1.0), 3.1);
        const limbHue = mix(mix(u.atmoColor, vec3(0.34, 0.76, 1.0), isIce), vec3(1.15, 0.46, 0.22), isHot);
        const limbGlow = limbHue.mul(fresnel).mul(0.68).mul(smoothstep(float(-0.24), float(0.45), rawNdl).add(isHot.mul(0.35)));

        // Style 3 Hot Jupiter: 1500 K eastward-shifted dayside thermal glow advecting into nightside bands
        const dayGlow = smoothstep(float(-0.12), float(0.75), dot(rotYRH(advWorldDir, float(-0.32)), L));
        const nightEmber = float(1.0).sub(smoothstep(float(-0.45), float(0.25), rawNdl)).mul(smoothstep(0.32, 0.82, float(1.0).sub(bandT))).mul(float(1.0).sub(shellT.mul(0.55)));
        const thermalCol = mix(vec3(1.35, 0.24, 0.05), vec3(1.85, 0.92, 0.36), dayGlow.mul(0.82).add(float(1.0).sub(shellT).mul(0.18)));
        const hotEmission = thermalCol.mul(dayGlow.mul(1.18).add(nightEmber.mul(0.52))).mul(clamp(eqTempK.sub(850.0).div(900.0), 0.35, 1.35)).mul(isHot);

        const nightAmb = mix(vec3(0.006, 0.008, 0.014), vec3(0.018, 0.008, 0.012), isHot);
        const seedF = float(splat.seed.bitAnd(uint(0xffff))).div(65535.0);
        const finalRgb = mix(nightAmb, litWithTerm, ndl).add(mieRim).add(limbGlow).add(hotEmission).mul(float(0.95).add(seedF.mul(0.10)));

        const upperMask = mix(float(1.0), smoothstep(0.18, 0.78, heightVal.add(festOval.mul(0.22))), smoothstep(0.15, 0.95, shellT));
        const outAlpha = clamp(splat.color.a.mul(upperMask).mul(opScale).mul(smoothstep(float(-0.22), float(0.14), facing)), 0.0, 0.96);

        splat.shapeAmount.assign(mix(float(0.42), float(0.04), shellT));
        const sMul = sizeScale.mul(mix(float(1.08), float(0.92), shellT));
        splat.scale.mulAssign(vec3(sMul, sMul, sMul));
        splat.color.rgb.assign(finalRgb);
        splat.color.a.assign(outAlpha);
      });
    },
  });
}

/** Creates the Dual-Pole Magnetospheric Aurora Curtain `SplatModifier`. */
export function createGslGlobeAuroraModifier() {
  return new SplatModifier({
    uniforms: {
      planetOrigin: { type: 'worldPosition', value: new THREE.Vector3(0, 0, 0) },
      cameraPos: { type: 'worldPosition', value: new THREE.Vector3(0, 0, 3.25) },
      invMeshRot: { type: 'mat3', value: new THREE.Matrix3() },
      meshRot: { type: 'mat3', value: new THREE.Matrix3() },
      lightDir: { type: 'vec3', value: new THREE.Vector3(24, 10, 14) },
      /** `(radius, intensity, isGasGiant, timeSec)` */
      auroraParams: { type: 'vec4', value: new THREE.Vector4(1.0, 0.85, 0.0, 0.0) },
      /** `(sizeScale, opacityScale, seedLow, dipoleTiltRad)` */
      auroraStyle: { type: 'vec4', value: new THREE.Vector4(1.0, 1.0, 42.0, GSL_AURORA_DIPOLE_TILT_RAD) },
      /** `(ovalLatRad, dipoleTiltRad, magnetopauseRp, reserved)` */
      auroraGeo: { type: 'vec4', value: new THREE.Vector4(1.2217305, GSL_AURORA_DIPOLE_TILT_RAD, 10.0, 0.0) },
      auroraLowerCol: { type: 'vec3', value: new THREE.Color(0.78, 0.18, 1.24) },
      auroraCoreCol: { type: 'vec3', value: new THREE.Color(0.14, 1.18, 0.46) },
      auroraUpperCol: { type: 'vec3', value: new THREE.Color(1.12, 0.16, 0.32) },
    },
    tsl: (splat, u) => {
      const radius = max(float(0.01), u.auroraParams.x);
      const intensity = clamp(u.auroraParams.y, 0.0, 2.0);
      const isGasGiant = step(0.5, u.auroraParams.z);
      const timeSec = u.auroraParams.w;
      const sizeScale = clamp(u.auroraStyle.x, 0.5, 1.8);
      const opScale = clamp(u.auroraStyle.y, 0.2, 2.2);
      const seedShift = u.auroraStyle.z.mul(0.019);
      const ovalLatRad = clamp(u.auroraGeo.x, float(0.58), float(1.48));
      const tiltRad = u.auroraGeo.y;

      const worldRel = splat.center.sub(u.planetOrigin);
      const rLen = length(worldRel);
      const localDir0 = u.invMeshRot.mul(worldRel.div(max(rLen, float(1e-4))));

      const arcNorm = splat.color.r;
      const h = mix(clamp(rLen.div(radius).sub(1.016).div(0.079), 0.0, 1.0), splat.color.g, float(0.45));
      const rayPhase = splat.color.b;

      // Remap canonical ~70 deg un-tilted dipole arcs to per-planet L-shell oval latitude & dipole tilt
      const magLon = atan(localDir0.z, localDir0.x);
      const hemiSign = mix(float(-1.0), float(1.0), step(0.0, localDir0.y));
      const xzLen = sqrt(max(float(1e-8), localDir0.x.mul(localDir0.x).add(localDir0.z.mul(localDir0.z))));
      const canonLatAbs = atan(abs(localDir0.y), xzLen);
      const targetLatAbs = clamp(ovalLatRad.add(canonLatAbs.sub(float(1.2217305))), float(0.52), float(1.50));
      const signedDeltaLat = targetLatAbs.sub(canonLatAbs).mul(hemiSign);

      const cLatT = cos(targetLatAbs), sLatT = sin(targetLatAbs).mul(hemiSign);
      const cLon = cos(magLon), sLon = sin(magLon);
      const mx = cLatT.mul(cLon), my = sLatT, mz = cLatT.mul(sLon);

      // Animated travelling Alfvén-wave curtain pleats (radial & azimuthal folding)
      const p1 = sin(magLon.mul(7.0).add(timeSec.mul(1.12)).add(arcNorm.mul(2.5)).add(seedShift));
      const p2 = sin(magLon.mul(13.0).sub(timeSec.mul(1.68)).add(hemiSign.mul(1.3)));
      const p3 = cos(magLon.mul(21.0).add(timeSec.mul(2.45)).sub(h.mul(2.4)));
      const foldLat = p1.mul(0.016).add(p2.mul(0.0085)).mul(radius);
      const foldAlt = p1.mul(0.005).add(p3.mul(0.0035)).mul(radius);

      const azimMag = normalize(vec3(mz.negate(), float(0.0), mx));
      const foldDirM = normalize(vec3(mx, my, mz));
      const meridM = normalize(vec3(my.negate().mul(mx), float(1.0).sub(my.mul(my)), my.negate().mul(mz)));
      const dispM = foldDirM.mul(foldAlt).add(meridM.mul(foldLat)).add(azimMag.mul(p2.mul(0.006).mul(radius)));
      const baseM = foldDirM.mul(rLen).add(dispM);

      // Rotate position by -tiltRad around local Z into planet-local frame, then to world
      const ct = cos(tiltRad), st = sin(tiltRad);
      const finalLocal = vec3(baseM.x.mul(ct).add(baseM.y.mul(st)), baseM.y.mul(ct).sub(baseM.x.mul(st)), baseM.z);
      const finalCenter = u.planetOrigin.add(u.meshRot.mul(finalLocal));
      const worldN = normalize(finalCenter.sub(u.planetOrigin));
      const facing = dot(worldN, normalize(u.cameraPos.sub(u.planetOrigin)));

      If(facing.lessThan(float(-0.42)).or(intensity.lessThan(float(0.02))), () => {
        splat.scale.assign(vec3(0.0));
        splat.color.a.assign(float(0.0));
      }).Else(() => {
        splat.center.assign(finalCenter);

        // Apply world-space latitude-shift + dipole-tilt quaternion to align vertical curtain rays
        const latAxisW = normalize(u.meshRot.mul(vec3(sLon.negate(), float(0.0), cLon)));
        const hLat = signedDeltaLat.mul(0.5);
        const qLatW = vec4(latAxisW.mul(sin(hLat)), cos(hLat));
        const tiltAxisW = normalize(u.meshRot.mul(vec3(float(0.0), float(0.0), float(1.0))));
        const hTilt = tiltRad.negate().mul(0.5);
        const qTiltW = vec4(tiltAxisW.mul(sin(hTilt)), cos(hTilt));
        splat.rotation.assign(normalize(quatMul(normalize(quatMul(qTiltW, qLatW)), splat.rotation)));

        // Flickering field-aligned electron precipitation rays + travelling substorm surges
        const rayBeam = pow(max(float(0.0), sin(magLon.mul(38.0).add(p1.mul(2.8)).add(timeSec.mul(2.15)).add(arcNorm.mul(4.1))).mul(0.5).add(0.5)), 2.2);
        const fineRay = pow(max(float(0.0), sin(magLon.mul(74.0).sub(timeSec.mul(3.4)).add(rayPhase.mul(6.283))).mul(0.5).add(0.5)), 1.8);
        const surge = sin(magLon.mul(3.0).sub(timeSec.mul(0.62)).add(arcNorm.mul(1.8)).add(seedShift)).mul(0.42).add(0.58);
        const precip = sin(h.mul(8.5).add(timeSec.mul(4.6)).add(rayPhase.mul(6.283))).mul(0.24).add(0.76);
        const rayEnergy = clamp(rayBeam.mul(0.62).add(fineRay.mul(0.38)).mul(surge).mul(precip), 0.08, 1.35);

        // Gas-driven spectroscopic emission spectrum with subtle polychromatic spatial modulation
        const polyCyan = sin(magLon.mul(2.5).add(timeSec.mul(0.24)).add(seedShift)).mul(0.5).add(0.5);
        const polyViolet = sin(magLon.mul(3.5).sub(timeSec.mul(0.19)).add(arcNorm.mul(2.2))).mul(0.5).add(0.5);
        const corePoly = mix(
          mix(u.auroraCoreCol, mix(u.auroraCoreCol, vec3(0.14, 1.18, 1.36), float(0.42)), polyCyan.mul(0.45)),
          mix(u.auroraCoreCol, u.auroraLowerCol, float(0.48)),
          polyViolet.mul(0.28)
        );
        const specRgb = mix(
          mix(u.auroraLowerCol, corePoly, smoothstep(float(0.08), float(0.28), h)),
          u.auroraUpperCol, smoothstep(float(0.52), float(0.84), h)
        ).mul(mix(float(1.12), float(1.38), isGasGiant));

        // Brightest across nightside & terminator (`1 - smoothstep(-0.18, 0.32, ndl)`), subdued on dayside
        const ndl = dot(worldN, normalize(u.lightDir));
        const nightTerm = float(1.0).sub(smoothstep(float(-0.18), float(0.32), ndl));
        const solarVis = mix(mix(float(0.16), float(0.32), isGasGiant), float(1.0), nightTerm);
        const limbBoost = float(1.0).add(pow(clamp(float(1.0).sub(abs(dot(worldN, normalize(u.cameraPos.sub(finalCenter))))), 0.0, 1.0), 1.8).mul(0.65));
        const vertFade = smoothstep(float(0.0), float(0.09), h).mul(float(1.0).sub(smoothstep(float(0.62), float(1.0), h).mul(0.78)));
        const horizonFade = smoothstep(float(-0.41), float(-0.18), facing);

        const rawHdr = specRgb.mul(float(0.85).add(rayEnergy.mul(1.05))).mul(solarVis).mul(limbBoost).mul(intensity);
        const hdrRgb = min(rawHdr, mix(vec3(1.10, 1.25, 1.18), vec3(2.15, 2.15, 2.15), isGasGiant));
        const outAlpha = clamp(
          splat.color.a.mul(vertFade).mul(float(0.42).add(rayEnergy.mul(0.78)))
            .mul(solarVis).mul(opScale).mul(horizonFade).mul(min(intensity, float(1.4))),
          float(0.0), mix(float(0.28), float(0.56), isGasGiant)
        );

        splat.shapeAmount.assign(float(0.04));
        const azimComp = clamp(cLatT.div(float(0.34202)), float(0.45), float(2.2));
        const sMul = sizeScale.mul(float(0.88).add(rayEnergy.mul(0.24)));
        splat.scale.mulAssign(vec3(sMul.mul(azimComp), sMul.mul(float(0.94).add(h.mul(0.25))), sMul));
        splat.color.rgb.assign(hdrRgb);
        splat.color.a.assign(outAlpha);
      });
    },
  });
}

export type GslGasGiantModifier = ReturnType<typeof createGslGasGiantModifier>;
export type GslGlobeAuroraModifier = ReturnType<typeof createGslGlobeAuroraModifier>;
