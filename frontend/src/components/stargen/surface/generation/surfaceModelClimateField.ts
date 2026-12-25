/**
 * Atmospheric circulation regime classification, icon-fast climate field pre-sampling,
 * and per-cell cloud cover evaluation for Pass 2.
 */

import {
  computeObliquityCloudEnvelope,
  type ObliquityClimateProfile,
} from './obliquityClimate';
import { sphericalFbm } from './surfaceMathUtils';
import type { SurfaceModelBuildContext } from './surfaceModelContext';

export interface SynopticCyclone {
  lat: number;
  lon: number;
  radius: number;
  spin: number;
}

export interface IconFastClimateGrids {
  warpLat: Float32Array;
  warpLon: Float32Array;
  climateWave: Float32Array;
  moistNoise: Float32Array;
}

export function resolveWeatherRegime(
  isNoSurface: boolean,
  isSupercritical: boolean,
  isIceGiant: boolean,
  pBarAtmo: number,
  isTidallyLocked: boolean,
  hasLiquid: boolean,
  rotHours: number,
  obliquityProfile: ObliquityClimateProfile
): string {
  if (isNoSurface) {
    return isSupercritical
      ? 'Supercritical Convective Jet Bands & Deep Vortices'
      : isIceGiant
      ? 'Supersonic Zonal Methane-Cloud Jet Streams & Dark Spot Vortices'
      : 'Multi-Band Zonal Jet Streams, Equatorial Superrotation & Anticyclonic Ovals';
  }
  if (pBarAtmo < 0.001) {
    return 'Airless / Ballistic Exosphere (No Tropospheric Weather)';
  }
  if (isTidallyLocked) {
    return pBarAtmo >= 2.0
      ? 'Tidally Locked Superrotating Jet & Massive Dayside Substellar Megastorm'
      : hasLiquid
      ? 'Tidally Locked Dayside Eyeball Megastorm & Equatorial Kelvin-Rossby Jet'
      : 'Tidally Locked Dayside Convective Updraft & Nightside Cold-Trap Subsidence';
  }
  if (rotHours < 16) {
    return obliquityProfile.isInvertedInsolation
      ? 'Rapid-Rotator Inverted-Insolation Jets & Polar Convergence'
      : 'Rapid-Rotator Multi-Cell Zonal Jet Streams & Baroclinic Cyclone Tracks';
  }
  if (rotHours > 96) {
    return obliquityProfile.isInvertedInsolation
      ? 'Slow-Rotator Inverted Pole-to-Pole Hadley Cell & Equatorial Clearing'
      : 'Slow-Rotator Global Hadley Cell & Superrotating Equatorial Cloud Chevrons';
  }
  if (obliquityProfile.isInvertedInsolation) {
    return 'Inverted-Insolation Pole-to-Pole Monsoon & Equatorial Subsidence';
  }
  if (obliquityProfile.effectiveObliquityDeg >= 36) {
    return 'High-Obliquity Broadened Monsoon & Weakened Subtropical Belts';
  }
  if (obliquityProfile.effectiveObliquityDeg < 8) {
    return 'Low-Obliquity Steep-Gradient Three-Cell Circulation & Permanent Polar Caps';
  }
  return hasLiquid
    ? 'Three-Cell Hadley/Ferrel Circulation, ITCZ Squall Belt & Mid-Latitude Cyclones'
    : 'Three-Cell Baroclinic Frontal Waves & Subtropical Subsidence Belts';
}

export function buildSynopticMidCyclones(
  seed: number,
  obliquityProfile: ObliquityClimateProfile
): SynopticCyclone[] {
  const cycBaseLat = Math.max(
    36,
    Math.min(68, 46 + (obliquityProfile.effectiveObliquityDeg - 23.4) * 0.25)
  );
  return [
    { lat: cycBaseLat + (seed % 11), lon: ((seed * 37) % 360) - 180, radius: 18 + (seed % 7), spin: 1 },
    {
      lat: Math.min(78, cycBaseLat + 5) + ((seed >> 3) % 8),
      lon: ((seed * 37 + 165) % 360) - 180,
      radius: 16 + ((seed >> 2) % 6),
      spin: 1,
    },
    {
      lat: -(cycBaseLat + ((seed >> 4) % 11)),
      lon: ((seed * 53 + 80) % 360) - 180,
      radius: 18 + ((seed >> 3) % 7),
      spin: -1,
    },
    {
      lat: -(Math.min(78, cycBaseLat + 5) + ((seed >> 5) % 8)),
      lon: ((seed * 53 + 255) % 360) - 180,
      radius: 17 + ((seed >> 4) % 6),
      spin: -1,
    },
  ];
}

export function buildIconFastClimateGrids(
  width: number,
  height: number,
  pass1Step: number,
  seed: number,
  waveAtmoScale: number
): IconFastClimateGrids {
  const len = width * height;
  const warpLat = new Float32Array(len);
  const warpLon = new Float32Array(len);
  const climateWave = new Float32Array(len);
  const moistNoise = new Float32Array(len);

  for (
    let y = 0;
    y < height;
    y = y < height - 1 && y + pass1Step >= height ? height - 1 : y + pass1Step
  ) {
    const lat = 90 - y;
    for (let x = 0; x < width; x += pass1Step) {
      const lon = x - 180;
      const idx = y * width + x;
      const wLat = (sphericalFbm(lat * 1.15, lon * 1.15, seed + 401, 3) - 0.5) * 32.0;
      const wLon = (sphericalFbm(lat * 1.15 + 37, lon * 1.15 - 53, seed + 419, 3) - 0.5) * 44.0;
      const cWave = (sphericalFbm(lat * 1.25, lon * 1.25, seed + 313, 3) - 0.5) * 8.0 * waveAtmoScale;
      const mNoise =
        sphericalFbm(lat * 1.05 + wLat * 0.38, lon * 1.05 + wLon * 0.38, seed + 509, 3) * 0.74 +
        sphericalFbm(lat * 2.35, lon * 2.35, seed + 547, 2) * 0.26;
      warpLat[idx] = wLat;
      warpLon[idx] = wLon;
      climateWave[idx] = cWave;
      moistNoise[idx] = mNoise;
    }
  }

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
          if ((dy === 0 || dy === ySpan) && dx === 0) continue;
          const fx = dx / pass1Step;
          const w00 = (1 - fx) * (1 - fy);
          const w10 = fx * (1 - fy);
          const w01 = (1 - fx) * fy;
          const w11 = fx * fy;
          const idx = yRow + x0 + dx;
          warpLat[idx] =
            warpLat[i00] * w00 + warpLat[i10] * w10 + warpLat[i01] * w01 + warpLat[i11] * w11;
          warpLon[idx] =
            warpLon[i00] * w00 + warpLon[i10] * w10 + warpLon[i01] * w01 + warpLon[i11] * w11;
          climateWave[idx] =
            climateWave[i00] * w00 +
            climateWave[i10] * w10 +
            climateWave[i01] * w01 +
            climateWave[i11] * w11;
          moistNoise[idx] =
            moistNoise[i00] * w00 +
            moistNoise[i10] * w10 +
            moistNoise[i01] * w01 +
            moistNoise[i11] * w11;
        }
      }
    }
  }

  return { warpLat, warpLon, climateWave, moistNoise };
}

export function evaluateCellCloudCover(
  ctx: SurfaceModelBuildContext,
  params: {
    lat: number;
    lon: number;
    absLat: number;
    effAbsLat: number;
    latRad: number;
    warpLat: number;
    warpLon: number;
    distFromSubstellar: number;
    localMoisture: number;
    isLiquidOceanCell: boolean;
    rotHours: number;
    subStormLat: number;
    subStormLon: number;
    midCyclones: SynopticCyclone[];
  }
): number {
  const {
    lat,
    lon,
    absLat,
    effAbsLat,
    latRad,
    warpLat,
    warpLon,
    distFromSubstellar,
    localMoisture,
    isLiquidOceanCell,
    rotHours,
    subStormLat,
    subStormLon,
    midCyclones,
  } = params;
  const { seed, iconFastMode, cloudOpacity, hasLiquid, isTidallyLocked, obliquityProfile } = ctx;
  const fbmOct = (n: number) => (iconFastMode ? Math.max(2, n - 1) : n);
  const evapBoost = isLiquidOceanCell ? 1.18 : hasLiquid ? 0.74 + 0.38 * localMoisture : 0.88;
  const baseDeck = cloudOpacity > 0.78 ? 0.54 : 0.0;

  if (isTidallyLocked) {
    const dLatS = lat - subStormLat + warpLat * 0.22;
    const dLonS =
      (((lon - subStormLon + 540) % 360) - 180) * Math.cos(latRad * 0.68) + warpLon * 0.22;
    const rDeg = Math.hypot(dLatS, dLonS);
    const az = Math.atan2(dLatS, dLonS);

    const hemiSpin = lat >= 0 ? 1 : -1;
    const spiralTurb = sphericalFbm(lat * 2.1, lon * 1.9, seed + 887, fbmOct(3));
    const spiralPhase = az * 2.0 * hemiSpin + rDeg * 0.088 + spiralTurb * 2.8;
    const spiralRainbands = Math.pow(0.5 + 0.5 * Math.cos(spiralPhase), 1.55);

    const substellarAnvil = Math.exp(-Math.pow(rDeg / 35.0, 1.8));
    const substellarSpiralComplex =
      Math.exp(-Math.pow(rDeg / 68.0, 2.0)) * (0.38 + 0.62 * spiralRainbands);

    const chevronLon = ((lon - subStormLon - absLat * 1.15 + 540) % 360) - 180;
    const eastJetEnv =
      chevronLon > -12 && chevronLon < 120
        ? Math.exp(-Math.pow((chevronLon - 42.0) / 56.0, 2)) * Math.exp(-Math.pow(absLat / 22.0, 2))
        : 0;
    const jetStreaks = sphericalFbm(
      lat * 3.0 - absLat * 0.35,
      lon * 1.2 - absLat * 1.35,
      seed + 991,
      fbmOct(4)
    );
    const eastJetClouds = eastJetEnv * (0.36 + 0.64 * jetStreaks);

    const daysideConvectiveEnv =
      distFromSubstellar <= 0.52
        ? 1.0
        : Math.max(
            cloudOpacity > 0.78 ? 0.42 : 0.06,
            Math.exp(-Math.pow((distFromSubstellar - 0.52) / 0.22, 2))
          );
    const bgWisps =
      sphericalFbm(lat * 1.8 + warpLat * 0.35, lon * 1.5 + warpLon * 0.35, seed + 937, fbmOct(4)) *
      0.34 *
      daysideConvectiveEnv;

    const rawLockedStorm =
      Math.max(substellarAnvil * 0.98, substellarSpiralComplex * 0.88, eastJetClouds * 0.78) +
      bgWisps;
    const scaledStorm = Math.max(0, (rawLockedStorm * evapBoost - 0.18) / 0.82);
    return Math.max(0, Math.min(1, baseDeck + scaledStorm * (1 - baseDeck * 0.46)));
  }

  const atmoSwirl = sphericalFbm(lat * 1.6, lon * 1.2, seed + 887, fbmOct(4));
  let rawRotCloud = 0;

  if (rotHours < 16) {
    const zonalShear = sphericalFbm(
      lat * 3.2 + (atmoSwirl - 0.5) * 18,
      lon * 0.85 + Math.cos(latRad * 6) * 38,
      seed + 991,
      fbmOct(5)
    );
    const multiBandBelt = 0.78 + 0.28 * Math.cos(latRad * 6.5 + (atmoSwirl - 0.5) * 1.4);
    rawRotCloud = Math.max(0, (zonalShear * multiBandBelt * evapBoost - 0.34) / 0.66);
  } else if (rotHours > 96) {
    const chevronShift = lon * 1.15 - absLat * 1.65 + (atmoSwirl - 0.5) * 32;
    const globalHadleyWave = sphericalFbm(
      lat * 1.45 + warpLat * 0.25,
      chevronShift,
      seed + 991,
      fbmOct(5)
    );
    const eqAndPolarHood = computeObliquityCloudEnvelope(effAbsLat, rotHours, obliquityProfile);
    rawRotCloud = Math.max(0, (globalHadleyWave * eqAndPolarHood * evapBoost - 0.32) / 0.68);
  } else {
    const shearedCloud = sphericalFbm(
      lat * 2.1 + (atmoSwirl - 0.5) * 28,
      lon * 1.65 + Math.cos(latRad * 3) * 26,
      seed + 991,
      fbmOct(5)
    );
    const threeCellEnv = computeObliquityCloudEnvelope(effAbsLat, rotHours, obliquityProfile);

    let cycloneBoost = 0;
    for (let c = 0; c < midCyclones.length; c++) {
      const cyc = midCyclones[c];
      const dLatC = lat - cyc.lat + warpLat * 0.15;
      if (Math.abs(dLatC) > cyc.radius * 1.45) continue;
      const dLonC =
        (((lon - cyc.lon + 540) % 360) - 180) * Math.cos(latRad * 0.75) + warpLon * 0.15;
      const rC = Math.hypot(dLatC, dLonC);
      if (rC < cyc.radius * 1.35) {
        const azC = Math.atan2(dLatC, dLonC);
        const commaSpiral = Math.pow(
          0.5 + 0.5 * Math.cos(azC * cyc.spin - rC * 0.22 + atmoSwirl * 2.2),
          1.45
        );
        const eyeWall = rC < 2.2 ? 0.55 + 0.45 * (rC / 2.2) : 1.0;
        const cycVal =
          Math.exp(-Math.pow(rC / (cyc.radius * 0.82), 1.75)) *
          (0.35 + 0.65 * commaSpiral) *
          eyeWall;
        if (cycVal > cycloneBoost) cycloneBoost = cycVal;
      }
    }

    const combined3Cell = Math.max(
      shearedCloud * threeCellEnv,
      cycloneBoost * 0.92 + shearedCloud * 0.18
    );
    rawRotCloud = Math.max(0, (combined3Cell * evapBoost - 0.35) / 0.65);
  }

  return Math.max(0, Math.min(1, baseDeck + rawRotCloud * (1 - baseDeck * 0.5)));
}
