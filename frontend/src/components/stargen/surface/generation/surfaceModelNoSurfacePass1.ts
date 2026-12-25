/**
 * Gas giant / supercritical world Pass 1 storm evaluation and iconFastMode
 * 4x4 grid bilinear interpolation helpers.
 */

import { sphericalFbm } from './surfaceMathUtils';
import type { SurfaceModelBuildContext } from './surfaceModelContext';

export function evaluateNoSurfaceCell(
  ctx: SurfaceModelBuildContext,
  lat: number,
  lon: number,
  latRad: number,
  idx: number,
  fbmOct: (n: number) => number
): void {
  const {
    isSupercritical,
    isIceGiant,
    ggBandFreqScale,
    ggBandPhase,
    ggStorms,
    obliquityProfile,
    seed,
    cloudGrid,
    fractureGrid,
    craterGrid,
    hypsometry,
  } = ctx;

  const bandFreq = (isSupercritical ? 9 : isIceGiant ? 8 : 14) * ggBandFreqScale;
  const swirl = sphericalFbm(lat * 1.4, lon * 0.9, seed + 701, fbmOct(4));
  const fineSwirl = sphericalFbm(lat * 3.2, lon * 2.4, seed + 1103, fbmOct(3));

  let deflectedLatRad = latRad;
  let bestStormInt = 0;
  let bestStormCode = 0;
  let stormCloudMod = 0;

  for (let sIdx = 0; sIdx < ggStorms.length; sIdx++) {
    const st = ggStorms[sIdx];
    const dLatRaw = lat - st.lat;
    const dLonRaw = ((lon - st.lon + 540) % 360) - 180;
    if (Math.abs(dLatRaw) > st.ryLat * 2.8 || Math.abs(dLonRaw) > st.rxLon * 4.2) continue;

    const dLat = dLatRaw + (swirl - 0.5) * st.ryLat * 0.28;
    const dLon = dLonRaw + (fineSwirl - 0.5) * st.rxLon * 0.25;
    const nx = dLon / st.rxLon;
    const ny = dLat / st.ryLat;
    const rNorm = Math.hypot(nx, ny);

    if (rNorm < 2.2) {
      const deflectEnv = Math.exp(-rNorm * rNorm * 0.65) * st.strength;
      deflectedLatRad +=
        ((dLatRaw >= 0 ? 1 : -1) * deflectEnv * 0.14) / Math.max(1, bandFreq * 0.12);
    }

    if (rNorm < 1.32) {
      const theta = Math.atan2(ny, nx);
      const spiralArms =
        Math.sin(theta * 2.0 + st.spinDir * rNorm * 8.5 + swirl * 3.8 + fineSwirl * 2.2) * 0.5 +
        0.5;
      const coreDome = rNorm < 0.92 ? Math.pow(1.0 - rNorm / 0.92, 1.35) : 0;
      const collarRing = Math.exp(-Math.pow((rNorm - 0.84) / 0.19, 2));

      if (st.isGreatOval) {
        const ovalInt = Math.min(
          1.0,
          (coreDome * (0.76 + 0.24 * spiralArms) + collarRing * 0.62) * st.strength
        );
        if (ovalInt > bestStormInt) {
          bestStormInt = ovalInt;
          bestStormCode = rNorm < 0.78 ? 0.85 : 0.62;
        }
        stormCloudMod +=
          coreDome * (0.22 + 0.28 * spiralArms) - collarRing * 0.18 + (rNorm < 0.28 ? 0.12 : 0);
      } else {
        const plumePulse =
          Math.sin(theta * 3.0 - st.spinDir * rNorm * 6.5 + fineSwirl * 4.5) * 0.5 + 0.5;
        const supercellInt = Math.min(
          1.0,
          (coreDome * (0.72 + 0.28 * plumePulse) + collarRing * 0.45) * st.strength
        );
        if (supercellInt > bestStormInt) {
          bestStormInt = supercellInt;
          bestStormCode = 0.42;
        }
        stormCloudMod += coreDome * (0.32 + 0.22 * plumePulse);
      }
    }

    const wakeDist = (dLonRaw * st.wakeDir) / st.rxLon;
    if (wakeDist > 0.75 && wakeDist < 3.8 && Math.abs(ny) < 1.25) {
      const wakeDecay = (1.0 - (wakeDist - 0.75) / 3.05) * Math.max(0, 1.0 - Math.abs(ny) / 1.25);
      const wakeEddy =
        Math.sin(wakeDist * 5.2 + ny * 3.6 + swirl * 5.0 + fineSwirl * 3.0) * 0.5 + 0.5;
      const wakeInt = wakeDecay * (0.35 + 0.65 * wakeEddy) * 0.68 * st.strength;
      if (wakeInt > bestStormInt) {
        bestStormInt = wakeInt;
        bestStormCode = st.isGreatOval ? 0.58 : 0.38;
      }
      stormCloudMod += wakeDecay * (wakeEddy - 0.45) * 0.36;
    }
  }

  const absLat = Math.abs(lat);
  if (absLat > 71) {
    const lonRad = (lon * Math.PI) / 180;
    const polyWave = Math.sin(lonRad * 6.0 + ggBandPhase) * 1.8;
    const polarDist = (absLat - (73.5 + polyWave)) / 15.0;
    if (polarDist > 0) {
      const polarSwirl = Math.sin(lonRad * 8.0 - polarDist * 9.0 + swirl * 4.2) * 0.5 + 0.5;
      const polarInt = Math.min(0.85, polarDist * (0.65 + 0.35 * polarSwirl));
      if (polarInt > bestStormInt) {
        bestStormInt = polarInt;
        bestStormCode = 0.2;
      }
      stormCloudMod += polarDist * (polarSwirl - 0.5) * 0.32;
    }
  }

  const ggTiltDamp = 1.0 - 0.35 * obliquityProfile.inversionBlend;
  const rawJetWave =
    Math.sin(deflectedLatRad * bandFreq + ggBandPhase + (swirl - 0.5) * 3.6) * 0.5 + 0.5;
  const jetWave = 0.5 + (rawJetWave - 0.5) * ggTiltDamp;
  const fineBands =
    Math.cos(deflectedLatRad * bandFreq * 2.1 - ggBandPhase * 0.6 - swirl * 2.4) * 0.22 * ggTiltDamp;
  const polarHoodBoost =
    obliquityProfile.inversionBlend > 0.01
      ? Math.max(0, (absLat - 48) / 42) * 0.14 * obliquityProfile.inversionBlend
      : 0;
  cloudGrid[idx] = Math.max(
    0,
    Math.min(1, jetWave * 0.72 + fineBands + swirl * 0.28 + stormCloudMod + polarHoodBoost)
  );
  fractureGrid[idx] = bestStormInt;
  craterGrid[idx] = bestStormCode;
  hypsometry[idx] = 0.5;
}

export function interpolatePass1IconGrid(ctx: SurfaceModelBuildContext): void {
  const {
    width,
    height,
    pass1Step,
    isNoSurface,
    cloudGrid,
    fractureGrid,
    craterGrid,
    hypsometry,
    rawBaseElevGrid,
    craterDeltaGrid,
    crackDeltaGrid,
    volcDeltaGrid,
    volcanoGrid,
    tectonicPlateGrid,
  } = ctx;

  for (let y0 = 0; y0 < height - 1; y0 += pass1Step) {
    const y1 = Math.min(height - 1, y0 + pass1Step);
    const ySpan = y1 - y0;
    for (let x0 = 0; x0 < width; x0 += pass1Step) {
      const x1 = (x0 + pass1Step) % width;
      const i00 = y0 * width + x0;
      const i10 = y0 * width + x1;
      const i01 = y1 * width + x0;
      const i11 = y1 * width + x1;

      for (let dy = 0; dy <= ySpan; dy++) {
        const fy = dy / ySpan;
        const yRow = (y0 + dy) * width;
        for (let dx = 0; dx < pass1Step; dx++) {
          if (dy === 0 && dx === 0) continue;
          if (dy === ySpan && dx === 0) continue;
          const fx = dx / pass1Step;
          const w00 = (1 - fx) * (1 - fy);
          const w10 = fx * (1 - fy);
          const w01 = (1 - fx) * fy;
          const w11 = fx * fy;
          const idx = yRow + x0 + dx;

          if (isNoSurface) {
            cloudGrid[idx] =
              cloudGrid[i00] * w00 + cloudGrid[i10] * w10 + cloudGrid[i01] * w01 + cloudGrid[i11] * w11;
            fractureGrid[idx] =
              fractureGrid[i00] * w00 +
              fractureGrid[i10] * w10 +
              fractureGrid[i01] * w01 +
              fractureGrid[i11] * w11;
            craterGrid[idx] =
              craterGrid[i00] * w00 + craterGrid[i10] * w10 + craterGrid[i01] * w01 + craterGrid[i11] * w11;
            hypsometry[idx] = 0.5;
          } else {
            rawBaseElevGrid[idx] =
              rawBaseElevGrid[i00] * w00 +
              rawBaseElevGrid[i10] * w10 +
              rawBaseElevGrid[i01] * w01 +
              rawBaseElevGrid[i11] * w11;
            craterDeltaGrid[idx] =
              craterDeltaGrid[i00] * w00 +
              craterDeltaGrid[i10] * w10 +
              craterDeltaGrid[i01] * w01 +
              craterDeltaGrid[i11] * w11;
            crackDeltaGrid[idx] =
              crackDeltaGrid[i00] * w00 +
              crackDeltaGrid[i10] * w10 +
              crackDeltaGrid[i01] * w01 +
              crackDeltaGrid[i11] * w11;
            volcDeltaGrid[idx] =
              volcDeltaGrid[i00] * w00 +
              volcDeltaGrid[i10] * w10 +
              volcDeltaGrid[i01] * w01 +
              volcDeltaGrid[i11] * w11;
            craterGrid[idx] =
              craterGrid[i00] * w00 + craterGrid[i10] * w10 + craterGrid[i01] * w01 + craterGrid[i11] * w11;
            fractureGrid[idx] =
              fractureGrid[i00] * w00 +
              fractureGrid[i10] * w10 +
              fractureGrid[i01] * w01 +
              fractureGrid[i11] * w11;
            volcanoGrid[idx] =
              volcanoGrid[i00] * w00 +
              volcanoGrid[i10] * w10 +
              volcanoGrid[i01] * w01 +
              volcanoGrid[i11] * w11;
            tectonicPlateGrid[idx] = tectonicPlateGrid[i00];
          }
        }
      }
    }
  }
}
