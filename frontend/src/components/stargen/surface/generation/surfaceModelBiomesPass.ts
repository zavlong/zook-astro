/**
 * Pass 2 of planetary surface synthesis: thermal field, circulation moisture,
 * biome assignment orchestration, and clouds.
 */

import {
  computeObliquityCirculationMoisture,
  sampleObliquityInsolation,
} from './obliquityClimate';
import { computeLocalBoilingPointK } from './surfaceBioSolventPalette';
import { sphericalFbm } from './surfaceMathUtils';
import type { SurfaceModelBuildContext } from './surfaceModelContext';
import {
  buildIconFastClimateGrids,
  buildSynopticMidCyclones,
  evaluateCellCloudCover,
  resolveWeatherRegime,
} from './surfaceModelClimateField';
import {
  assignDeepWaterShellBiome,
  assignDryLandBiome,
  assignWaterIceDominatedBiome,
} from './surfaceModelBiomeAssign';

function interpolateIconClouds(
  width: number,
  height: number,
  pass1Step: number,
  cloudGrid: Float32Array
): void {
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
          const idx = yRow + x0 + dx;
          cloudGrid[idx] =
            cloudGrid[i00] * (1 - fx) * (1 - fy) +
            cloudGrid[i10] * fx * (1 - fy) +
            cloudGrid[i01] * (1 - fx) * fy +
            cloudGrid[i11] * fx * fy;
        }
      }
    }
  }
}

export function runSurfaceModelBiomesAndCloudsPass(
  ctx: SurfaceModelBuildContext,
  allElevations: number[]
): { weatherRegime: string; effectiveHasLiquid: boolean; meltwaterPatchCount: number } {
  const {
    width,
    height,
    activeBody,
    isGasGiant,
    isIceGiant,
    isSupercritical,
    isNoSurface,
    Tbase,
    isMoltenWorld,
    hasLiquid,
    coverageFrac,
    isIcyWorld,
    isDeepWaterOrIceShell,
    isWaterIceDominated,
    seed,
    iconFastMode,
    pass1Step,
    seaPalette,
    hasBiosphere,
    cloudOpacity,
    thermalRefElevKm,
    isTidallyLocked,
    obliquityProfile,
    hypsometry,
    temperatureGrid,
    moistureGrid,
    biomeGrid,
    craterGrid,
    fractureGrid,
    volcanoGrid,
    cloudGrid,
    seaLevelNormalized,
  } = ctx;

  const pBarAtmo = activeBody.pressureBar ?? 0;
  const baseScaleHeightKm = Math.max(
    2,
    (8.314 * Tbase) / (0.029 * Math.max(0.05, activeBody.gravityG) * 9.81 * 1000)
  );
  const thermalDiffFactor = 0.72 / (1.0 + 1.32 * Math.pow(Math.max(0, pBarAtmo), 0.78));
  const lockedThermalFactor = 1.0 / (1.0 + 0.36 * Math.pow(Math.max(0, pBarAtmo), 0.66));
  const waveAtmoScale = Math.max(0.12, Math.min(1.4, thermalDiffFactor / 0.31));
  const atmoLapseFactor = Math.min(1.0, Math.pow(Math.max(0, pBarAtmo) / 0.15, 0.45));

  const waterBrineFreezingK =
    seaPalette.solventKey === 'H2O' && hasLiquid && Tbase < 280 && Tbase >= 175
      ? Math.min(seaPalette.freezingPointK, Math.max(204, Math.round(Tbase - (Tbase < 252 ? 18 : 15))))
      : seaPalette.freezingPointK;
  const freezingPointK = isDeepWaterOrIceShell
    ? waterBrineFreezingK
    : isWaterIceDominated
    ? 250.0
    : hasLiquid
    ? waterBrineFreezingK
    : isIcyWorld
    ? 250.0
    : (activeBody.gases?.CO2 || 0) >= 0.25 && pBarAtmo >= 0.001 && pBarAtmo < 1.5
    ? 195.0
    : pBarAtmo >= 0.01 && ((activeBody.iceFrac ?? 0) > 0.01 || (activeBody.gases?.H2O || 0) > 0.0005)
    ? 273.15
    : 0;

  const warmMeltCandidates: { idx: number; score: number; rockBiome: number }[] = [];
  let meltwaterPatchCount = 0;

  const minInsolAnomaly = (obliquityProfile.minInsol - 1.0) * 1.05;
  const maxInsolAnomaly = (obliquityProfile.maxInsol - 1.0) * 1.05;
  const approxTminOnGlobe =
    Tbase * (1.0 + (isTidallyLocked ? -0.82 * lockedThermalFactor : minInsolAnomaly * thermalDiffFactor)) -
    4 * waveAtmoScale;
  const approxTmaxOnGlobe =
    Tbase * (1.0 + (isTidallyLocked ? 0.5 * lockedThermalFactor : maxInsolAnomaly * thermalDiffFactor)) +
    4 * waveAtmoScale;
  const hasIceBoundaryOnDeepWaterWorld =
    isDeepWaterOrIceShell && hasLiquid && approxTminOnGlobe <= freezingPointK;
  const hasPrecipitatedNH3Icebergs =
    isDeepWaterOrIceShell &&
    hasLiquid &&
    seaPalette.solventKey === 'NH3-H2O' &&
    coverageFrac > 0 &&
    coverageFrac < 0.96;

  const rotHours = Math.abs(activeBody.rotationHours || 24);
  const weatherRegime = resolveWeatherRegime(
    isNoSurface,
    isSupercritical,
    isIceGiant,
    pBarAtmo,
    isTidallyLocked,
    hasLiquid,
    rotHours,
    obliquityProfile
  );
  const subStormLat = ((seed % 11) - 5) * 0.75;
  const subStormLon = 7 + (seed % 9);
  const midCyclones = buildSynopticMidCyclones(seed, obliquityProfile);

  const fastClimate = iconFastMode
    ? buildIconFastClimateGrids(width, height, pass1Step, seed, waveAtmoScale)
    : null;
  const bodyClassLower = (ctx.isMoon ? ctx.moon?.moonClass || '' : ctx.planet.planetClass).toLowerCase();

  for (let y = 0; y < height; y++) {
    const lat = 90 - y;
    const absLat = Math.abs(lat);
    const latRad = (lat * Math.PI) / 180;
    const insolAtLat = sampleObliquityInsolation(obliquityProfile, absLat);
    const isAnchorRow = !iconFastMode || y % pass1Step === 0 || y === height - 1;

    for (let x = 0; x < width; x++) {
      const lon = x - 180;
      const idx = y * width + x;
      const hNorm = hypsometry[idx];
      const volcVal = volcanoGrid[idx];
      const isBelowSeaLevel =
        !isNoSurface &&
        (isDeepWaterOrIceShell ||
          (!isWaterIceDominated &&
            hasLiquid &&
            hNorm <= seaLevelNormalized &&
            (volcVal < 0.35 || coverageFrac >= 0.98)));

      const warpLat = fastClimate
        ? fastClimate.warpLat[idx]
        : (sphericalFbm(lat * 1.15, lon * 1.15, seed + 401, 4) - 0.5) * 32.0;
      const warpLon = fastClimate
        ? fastClimate.warpLon[idx]
        : (sphericalFbm(lat * 1.15 + 37, lon * 1.15 - 53, seed + 419, 4) - 0.5) * 44.0;
      const effLat = Math.max(-90, Math.min(90, lat + warpLat));
      const effAbsLat = Math.abs(effLat);
      const insolAtEffLat = sampleObliquityInsolation(obliquityProfile, effAbsLat);
      const blendedInsol = insolAtLat * 0.62 + insolAtEffLat * 0.38;

      const climateWave = fastClimate
        ? fastClimate.climateWave[idx]
        : ((sphericalFbm(lat * 1.25, lon * 1.25, seed + 313, 4) - 0.5) * 8.0 +
            (sphericalFbm(lat * 2.6, lon * 2.6, seed + 353, 3) - 0.5) * 3.0) *
          waveAtmoScale;

      let Tlocal = Tbase;
      let distFromSubstellar = 0.5;
      if (isTidallyLocked) {
        const wLatRad = ((lat + warpLat * 0.42) * Math.PI) / 180;
        const wLonRad = ((lon + warpLon * 0.42) * Math.PI) / 180;
        const cosPsi = Math.max(
          -1,
          Math.min(
            1,
            Math.cos(latRad) * Math.cos((lon * Math.PI) / 180) * 0.74 +
              Math.cos(wLatRad) * Math.cos(wLonRad) * 0.26
          )
        );
        distFromSubstellar = Math.acos(cosPsi) / Math.PI;
        const lockedAnomaly =
          distFromSubstellar <= 0.5
            ? 0.5 * Math.pow(1.0 - distFromSubstellar * 2.0, 0.82) - 0.16 * (distFromSubstellar * 2.0)
            : -0.16 - 0.66 * Math.pow((distFromSubstellar - 0.5) * 2.0, 0.85);
        Tlocal = Tbase * (1.0 + lockedAnomaly * lockedThermalFactor) + climateWave;
      } else {
        Tlocal = Tbase * (1.0 + (blendedInsol - 1.0) * 1.05 * thermalDiffFactor) + climateWave;
      }
      const Tclimate = Tlocal;

      let altitudeKm = 0;
      if (!isBelowSeaLevel && !isNoSurface) {
        const altitudeRatio = Math.max(
          -0.08,
          (hNorm - seaLevelNormalized) / Math.max(0.01, 1 - seaLevelNormalized)
        );
        altitudeKm = altitudeRatio * thermalRefElevKm;
        const baseLapse = 5.4 * activeBody.gravityG * atmoLapseFactor;
        const lapse = isMoltenWorld || Tclimate >= 800 ? Math.max(baseLapse, 6.2) : baseLapse;
        Tlocal -= altitudeKm * lapse;
      }
      if (volcVal > 1.1) Tlocal = Math.max(Tlocal, 1150);
      Tlocal = Math.max(15, Tlocal);
      temperatureGrid[idx] = Tlocal;

      const altRatio = isBelowSeaLevel
        ? 0
        : Math.max(0, (hNorm - seaLevelNormalized) / Math.max(0.001, 1 - seaLevelNormalized));

      const moistNoise = fastClimate
        ? fastClimate.moistNoise[idx]
        : sphericalFbm(lat * 1.05 + warpLat * 0.38, lon * 1.05 + warpLon * 0.38, seed + 509, 4) * 0.74 +
          sphericalFbm(lat * 2.35, lon * 2.35, seed + 547, 3) * 0.26;

      let circulationMoistTerm = 0;
      if (isTidallyLocked) {
        const substellarConv = Math.exp(-Math.pow(distFromSubstellar / 0.34, 2)) * 0.42;
        const eastJetPlume =
          lon > -15 && lon < 105
            ? Math.exp(-Math.pow(effAbsLat / 22.0, 2)) *
              Math.exp(-Math.pow((lon - 38) / 54.0, 2)) *
              0.24
            : 0;
        const nightSubsidenceDry =
          distFromSubstellar > 0.48 ? Math.min(0.46, (distFromSubstellar - 0.48) * 0.92) : 0;
        circulationMoistTerm = substellarConv + eastJetPlume - nightSubsidenceDry;
      } else {
        circulationMoistTerm = computeObliquityCirculationMoisture(effAbsLat, rotHours, obliquityProfile);
      }
      const coastalBoost = hasLiquid ? Math.max(0, (0.22 - altRatio) * 0.82) : 0;
      const continentalDry = Math.max(0, (altRatio - 0.18) * 0.45);
      const rawMoist =
        !hasLiquid &&
        !isDeepWaterOrIceShell &&
        !(isWaterIceDominated && Tlocal >= 273.0 && pBarAtmo >= 0.0061)
          ? moistNoise * 0.32
          : (moistNoise - 0.5) * 1.42 + 0.52 + circulationMoistTerm + coastalBoost - continentalDry;
      const localMoisture = isBelowSeaLevel ? 1.0 : Math.max(0.02, Math.min(0.98, rawMoist));
      moistureGrid[idx] = localMoisture;

      const topoVar = (moistNoise - 0.5) * 0.1;
      const localPressureBar = pBarAtmo * Math.exp(-altitudeKm / baseScaleHeightKm);
      const localBoilingPointK = computeLocalBoilingPointK(seaPalette, localPressureBar);

      let localMeltFrac = 0;
      if (!isNoSurface && (isMoltenWorld || seaPalette.solventKey === 'Silicate Magma' || Tclimate >= 800)) {
        if (Tclimate >= 800) {
          localMeltFrac = Math.min(1.0, Math.max(0.01, 0.01 + ((Tclimate - 800) / 700) * 0.99));
          if (isMoltenWorld || seaPalette.solventKey === 'Silicate Magma') {
            localMeltFrac = Math.max(localMeltFrac * 0.65 + coverageFrac * 0.35, coverageFrac * 0.85);
          }
        } else if ((isMoltenWorld || seaPalette.solventKey === 'Silicate Magma') && Tclimate >= 765) {
          localMeltFrac = coverageFrac * ((Tclimate - 765) / 35);
        }
      }
      const localMagmaLevel =
        localMeltFrac > 0 && allElevations.length > 0
          ? allElevations[
              Math.min(allElevations.length - 1, Math.floor((allElevations.length - 1) * localMeltFrac))
            ]
          : -1;
      const isMoltenLavaPool =
        !isNoSurface &&
        localMeltFrac > 0 &&
        hNorm <= localMagmaLevel &&
        (volcVal < 0.35 || localMeltFrac >= 0.98);

      const isBelowFreezing = freezingPointK > 0 && Tlocal <= freezingPointK;
      const isAboveBoiling =
        !isNoSurface &&
        !isMoltenWorld &&
        !isMoltenLavaPool &&
        Tclimate < 800 &&
        (hasLiquid || pBarAtmo >= 0.005) &&
        Tlocal > localBoilingPointK;

      if (isSupercritical) biomeGrid[idx] = 19;
      else if (isGasGiant) biomeGrid[idx] = 20;
      else if (volcVal > 1.1) biomeGrid[idx] = 15;
      else if (isMoltenLavaPool) {
        fractureGrid[idx] = 0;
        craterGrid[idx] = 0;
        const magmaDepthRatio = (localMagmaLevel - hNorm) / Math.max(0.001, localMagmaLevel);
        biomeGrid[idx] = magmaDepthRatio > 0.6 ? 24 : magmaDepthRatio > 0.25 ? 25 : 26;
      } else if (volcVal > 0.38) biomeGrid[idx] = 22;
      else if (isMoltenWorld || seaPalette.solventKey === 'Silicate Magma' || Tclimate >= 800) {
        const magmaAltRatio =
          localMagmaLevel > 0
            ? Math.max(0, (hNorm - localMagmaLevel) / Math.max(0.001, 1 - localMagmaLevel))
            : altRatio;
        if (magmaAltRatio > 0.72 + topoVar) biomeGrid[idx] = 12;
        else if (magmaAltRatio > 0.42 + topoVar) biomeGrid[idx] = 11;
        else if (craterGrid[idx] > 0.35 && pBarAtmo < 0.3) biomeGrid[idx] = 16;
        else biomeGrid[idx] = 14;
      } else if (isDeepWaterOrIceShell) {
        const { meltwaterIncrement } = assignDeepWaterShellBiome(ctx, {
          idx,
          lat,
          lon,
          warpLat,
          warpLon,
          hNorm,
          Tlocal,
          localMoisture,
          moistNoise,
          circulationMoistTerm,
          topoVar,
          freezingPointK,
          pBarAtmo,
          approxTminOnGlobe,
          approxTmaxOnGlobe,
          hasIceBoundaryOnDeepWaterWorld,
          hasPrecipitatedNH3Icebergs,
        });
        meltwaterPatchCount += meltwaterIncrement;
      } else if (isWaterIceDominated) {
        meltwaterPatchCount += assignWaterIceDominatedBiome(ctx, {
          idx,
          lat,
          lon,
          warpLat,
          warpLon,
          hNorm,
          altRatio,
          Tlocal,
          moistNoise,
          topoVar,
          pBarAtmo,
          localPressureBar,
          isAboveBoiling,
          warmMeltCandidates,
        });
      } else if (isBelowFreezing) {
        if (fractureGrid[idx] > 0.28 && (isIcyWorld || isBelowSeaLevel)) biomeGrid[idx] = 21;
        else if (isIcyWorld && Tlocal < 95 && !hasLiquid) biomeGrid[idx] = 18;
        else if (!isBelowSeaLevel && altRatio > 0.72 + topoVar) biomeGrid[idx] = 13;
        else biomeGrid[idx] = 8;
      } else if (isAboveBoiling && !(coverageFrac >= 0.95 && isBelowSeaLevel)) {
        biomeGrid[idx] = 10;
      } else if (isBelowSeaLevel) {
        const waterDepthRatio = (seaLevelNormalized - hNorm) / Math.max(0.001, seaLevelNormalized);
        const algalBloom = hasBiosphere
          ? iconFastMode
            ? moistNoise
            : sphericalFbm(lat * 2.5 + warpLat * 0.4, lon * 2.5 + warpLon * 0.4, seed + 1483, 4)
          : 0;
        if (waterDepthRatio > 0.6) biomeGrid[idx] = 0;
        else if (hasBiosphere && (waterDepthRatio <= 0.34 || (waterDepthRatio <= 0.56 && algalBloom > 0.47))) {
          biomeGrid[idx] = 23;
        } else if (waterDepthRatio > 0.25) biomeGrid[idx] = 1;
        else biomeGrid[idx] = 2;
      } else {
        assignDryLandBiome(ctx, {
          idx,
          Tlocal,
          altRatio,
          topoVar,
          localMoisture,
          pBar: pBarAtmo,
          freezingPointK,
          bodyClassLower,
        });
      }

      if (!isNoSurface && cloudOpacity > 0 && isAnchorRow && (!iconFastMode || x % pass1Step === 0)) {
        cloudGrid[idx] = evaluateCellCloudCover(ctx, {
          lat,
          lon,
          absLat,
          effAbsLat,
          latRad,
          warpLat,
          warpLon,
          distFromSubstellar,
          localMoisture: moistureGrid[idx],
          isLiquidOceanCell: (biomeGrid[idx] <= 2 || biomeGrid[idx] === 23) && !isMoltenLavaPool,
          rotHours,
          subStormLat,
          subStormLon,
          midCyclones,
        });
      }
    }
  }

  if (iconFastMode && !isNoSurface && cloudOpacity > 0) {
    interpolateIconClouds(width, height, pass1Step, cloudGrid);
  }

  if (isWaterIceDominated && warmMeltCandidates.length >= 4) {
    warmMeltCandidates.sort((a, b) => b.score - a.score);
    const minPatches = Math.max(3, Math.floor(warmMeltCandidates.length * 0.16));
    const maxPatches = Math.max(minPatches + 2, Math.floor(warmMeltCandidates.length * 0.3));

    if (meltwaterPatchCount < minPatches) {
      const targetPatches = Math.max(3, Math.floor(warmMeltCandidates.length * 0.2));
      const deepCutoff = Math.max(1, Math.floor(targetPatches * 0.25));
      for (let i = 0; i < targetPatches && i < warmMeltCandidates.length; i++) {
        const cand = warmMeltCandidates[i];
        if (biomeGrid[cand.idx] > 2 && biomeGrid[cand.idx] !== 23) meltwaterPatchCount++;
        biomeGrid[cand.idx] = i < deepCutoff ? 1 : hasBiosphere ? 23 : 2;
      }
    } else if (meltwaterPatchCount > maxPatches) {
      for (let i = maxPatches; i < warmMeltCandidates.length; i++) {
        const cand = warmMeltCandidates[i];
        if (biomeGrid[cand.idx] <= 2 || biomeGrid[cand.idx] === 23) {
          biomeGrid[cand.idx] = cand.rockBiome;
          meltwaterPatchCount--;
        }
      }
    }
  }

  return {
    weatherRegime,
    effectiveHasLiquid: hasLiquid || meltwaterPatchCount > 0,
    meltwaterPatchCount,
  };
}
