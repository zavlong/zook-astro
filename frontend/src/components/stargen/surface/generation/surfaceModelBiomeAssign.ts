/**
 * Per-cell biome classification helpers for Pass 2 (deep water/ice shells,
 * water-ice worlds with melt patches, and standard continental/dry land).
 */

import { sphericalFbm } from './surfaceMathUtils';
import type { SurfaceModelBuildContext } from './surfaceModelContext';

export function assignDeepWaterShellBiome(
  ctx: SurfaceModelBuildContext,
  p: {
    idx: number;
    lat: number;
    lon: number;
    warpLat: number;
    warpLon: number;
    hNorm: number;
    Tlocal: number;
    localMoisture: number;
    moistNoise: number;
    circulationMoistTerm: number;
    topoVar: number;
    freezingPointK: number;
    pBarAtmo: number;
    approxTminOnGlobe: number;
    approxTmaxOnGlobe: number;
    hasIceBoundaryOnDeepWaterWorld: boolean;
    hasPrecipitatedNH3Icebergs: boolean;
  }
): { meltwaterIncrement: number } {
  const {
    hasLiquid,
    hasBiosphere,
    seaLevelNormalized,
    rawBaseElevGrid,
    fractureGrid,
    craterGrid,
    hypsometry,
    moistureGrid,
    biomeGrid,
    iconFastMode,
    seed,
  } = ctx;
  const {
    idx,
    lat,
    lon,
    warpLat,
    warpLon,
    Tlocal,
    moistNoise,
    circulationMoistTerm,
    topoVar,
    freezingPointK,
    pBarAtmo,
    approxTminOnGlobe,
    approxTmaxOnGlobe,
    hasIceBoundaryOnDeepWaterWorld,
    hasPrecipitatedNH3Icebergs,
  } = p;

  let hNorm = p.hNorm;
  const bathyNorm = rawBaseElevGrid[idx];
  const canHaveLiquidHere = hasLiquid && pBarAtmo >= 0.0061 && Tlocal > freezingPointK;
  const coolingSupersat = hasPrecipitatedNH3Icebergs
    ? Math.max(-0.06, Math.min(0.14, (218.0 - Tlocal) / 360.0))
    : 0;
  const icebergScore = bathyNorm + coolingSupersat;
  const isFloatingNH3Iceberg =
    canHaveLiquidHere && hasPrecipitatedNH3Icebergs && icebergScore > seaLevelNormalized;

  if (!canHaveLiquidHere || isFloatingNH3Iceberg) {
    if (isFloatingNH3Iceberg) {
      const bergMargin = Math.max(0.001, icebergScore - seaLevelNormalized);
      const bergSpan = Math.max(0.06, 1.0 - seaLevelNormalized);
      const bergProgress = Math.min(1.0, Math.pow(bergMargin / bergSpan, 0.65));
      const crackTaper = Math.min(1.0, Math.max(0.0, bergMargin / 0.07));
      fractureGrid[idx] *= crackTaper;
      craterGrid[idx] *= 0.25;
      const crackVal = fractureGrid[idx];

      const iceAltRatio = Math.max(
        0.02,
        Math.min(0.96, 0.06 + 0.88 * bergProgress - Math.min(0.26, crackVal * 0.24))
      );
      hNorm = Math.min(0.99, 0.5 + 0.5 * iceAltRatio);
      hypsometry[idx] = hNorm;

      const bergCoastalBoost = Math.max(0, (0.24 - iceAltRatio) * 0.78);
      const bergInteriorDry = Math.max(0, (iceAltRatio - 0.2) * 0.42);
      const rawBergMoist =
        (moistNoise - 0.5) * 1.38 +
        0.5 +
        circulationMoistTerm +
        bergCoastalBoost -
        bergInteriorDry;
      const localMoisture = Math.max(0.04, Math.min(0.96, rawBergMoist));
      moistureGrid[idx] = localMoisture;

      if (crackVal > 0.28) biomeGrid[idx] = 21;
      else if (iceAltRatio > 0.72 + topoVar * 0.5) biomeGrid[idx] = 13;
      else if (
        hasBiosphere &&
        iceAltRatio <= 0.54 + topoVar * 0.5 &&
        Tlocal >= freezingPointK + 3
      ) {
        if (Tlocal < freezingPointK + 14) {
          biomeGrid[idx] = localMoisture >= 0.24 ? 6 : 18;
        } else if (localMoisture < 0.2) biomeGrid[idx] = 18;
        else if (iceAltRatio < 0.14 && localMoisture > 0.62) biomeGrid[idx] = 3;
        else if (localMoisture >= 0.44) biomeGrid[idx] = 5;
        else biomeGrid[idx] = 4;
      } else if (iceAltRatio < 0.26 + topoVar * 0.5) {
        biomeGrid[idx] = 18;
      } else {
        biomeGrid[idx] = 8;
      }
    } else if (hasLiquid) {
      const crackTaper = hasIceBoundaryOnDeepWaterWorld
        ? Math.min(1.0, Math.max(0.0, (freezingPointK - Tlocal) / 5.5))
        : 1.0;
      fractureGrid[idx] *= crackTaper;
      const crackVal = fractureGrid[idx];

      const freezeSpan = Math.max(8.0, freezingPointK - approxTminOnGlobe);
      const freezeProgress = hasIceBoundaryOnDeepWaterWorld
        ? Math.min(1.0, Math.pow(Math.max(0.02, (freezingPointK - Tlocal) / freezeSpan), 0.62))
        : 1.0;
      const iceAltRatio = Math.max(
        0.01,
        Math.min(
          0.98,
          (0.04 + 0.96 * freezeProgress) * (0.22 + 0.78 * bathyNorm) -
            Math.min(0.28, crackVal * 0.26)
        )
      );
      hNorm = Math.min(0.99, 0.5 + 0.5 * iceAltRatio);
      hypsometry[idx] = hNorm;
      moistureGrid[idx] = Math.min(0.92, p.localMoisture * 0.7);

      if (crackVal > 0.28) biomeGrid[idx] = 21;
      else if (iceAltRatio < 0.25 + topoVar * 0.5) biomeGrid[idx] = 18;
      else if (iceAltRatio > 0.76 + topoVar * 0.5) biomeGrid[idx] = 13;
      else biomeGrid[idx] = 8;
    } else {
      const crackVal = fractureGrid[idx];
      if (crackVal > 0.28) biomeGrid[idx] = 21;
      else if (Tlocal < 95 || hNorm < 0.28 + topoVar * 0.5) biomeGrid[idx] = 18;
      else if (hNorm > 0.74 + topoVar * 0.5) biomeGrid[idx] = 13;
      else biomeGrid[idx] = 8;
    }
    return { meltwaterIncrement: 0 };
  }

  fractureGrid[idx] = 0;
  craterGrid[idx] = 0;

  const meltSpan = Math.max(6.0, (approxTmaxOnGlobe - freezingPointK) * 0.68);
  const coastalShoaling = hasIceBoundaryOnDeepWaterWorld
    ? Math.min(1.0, Math.pow(Math.max(0.02, (Tlocal - freezingPointK) / meltSpan), 0.72))
    : 1.0;
  const seafloorDepth = hasPrecipitatedNH3Icebergs
    ? Math.pow(
        Math.max(0.02, (seaLevelNormalized - icebergScore) / Math.max(0.06, seaLevelNormalized)),
        0.72
      )
    : 1.0 - bathyNorm;
  const waterDepthRatio = Math.max(
    0.02,
    Math.min(
      0.98,
      coastalShoaling * (hasPrecipitatedNH3Icebergs ? seafloorDepth : 0.14 + 0.86 * seafloorDepth)
    )
  );
  hypsometry[idx] = Math.max(0.01, 0.5 * (1.0 - waterDepthRatio));

  const algalBloom = hasBiosphere
    ? iconFastMode
      ? moistNoise
      : sphericalFbm(lat * 2.5 + warpLat * 0.4, lon * 2.5 + warpLon * 0.4, seed + 1483, 4)
    : 0;
  if (waterDepthRatio > 0.62) biomeGrid[idx] = 0;
  else if (hasBiosphere && (waterDepthRatio <= 0.36 || (waterDepthRatio <= 0.58 && algalBloom > 0.45))) {
    biomeGrid[idx] = 23;
  } else if (waterDepthRatio > 0.24) biomeGrid[idx] = 1;
  else biomeGrid[idx] = 2;

  return { meltwaterIncrement: 1 };
}

export function assignWaterIceDominatedBiome(
  ctx: SurfaceModelBuildContext,
  p: {
    idx: number;
    lat: number;
    lon: number;
    warpLat: number;
    warpLon: number;
    hNorm: number;
    altRatio: number;
    Tlocal: number;
    moistNoise: number;
    topoVar: number;
    pBarAtmo: number;
    localPressureBar: number;
    isAboveBoiling: boolean;
    warmMeltCandidates: { idx: number; score: number; rockBiome: number }[];
  }
): number {
  const { hasLiquid, hasBiosphere, fractureGrid, craterGrid, biomeGrid, iconFastMode, seed } = ctx;
  const {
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
  } = p;

  if (Tlocal <= 250.0) {
    if (fractureGrid[idx] > 0.28) biomeGrid[idx] = 21;
    else if (Tlocal < 95 && !hasLiquid) biomeGrid[idx] = 18;
    else if (altRatio > 0.72 + topoVar) biomeGrid[idx] = 13;
    else if (altRatio < 0.26 + topoVar) biomeGrid[idx] = 18;
    else biomeGrid[idx] = 8;
    return 0;
  }
  if (isAboveBoiling) {
    biomeGrid[idx] = 10;
    return 0;
  }

  let rockBiome = 7;
  if (altRatio > 0.66 + topoVar) rockBiome = 12;
  else if (altRatio > 0.38 + topoVar) rockBiome = 11;
  else if (craterGrid[idx] > 0.28 && pBarAtmo < 0.5) rockBiome = 16;
  else if (altRatio < 0.22 + topoVar && craterGrid[idx] < 0.22) rockBiome = 14;
  else if (Tlocal >= 268) rockBiome = 9;

  const hasSufficientAtmosphere = pBarAtmo >= 0.0061 && localPressureBar >= 0.0061;
  if (Tlocal >= 273.0 && hasSufficientAtmosphere) {
    const pondField = iconFastMode
      ? moistNoise
      : sphericalFbm(lat * 3.2 + warpLat * 0.25, lon * 3.2 + warpLon * 0.25, seed + 677, 3) * 0.64 +
        moistNoise * 0.36;
    const basinFavor =
      Math.max(0, 0.62 - hNorm) * 0.42 + (craterGrid[idx] > 0.15 && hNorm < 0.52 ? 0.14 : 0);
    const meltFavor = Math.min(0.1, (Tlocal - 273.0) * 0.0045);
    const waterPatchScore = pondField + basinFavor + meltFavor;

    warmMeltCandidates.push({ idx, score: waterPatchScore, rockBiome });

    if (waterPatchScore > 0.67 && altRatio < 0.58) {
      biomeGrid[idx] = waterPatchScore > 0.75 ? 1 : hasBiosphere ? 23 : 2;
      return 1;
    }
  }
  biomeGrid[idx] = rockBiome;
  return 0;
}

export function assignDryLandBiome(
  ctx: SurfaceModelBuildContext,
  p: {
    idx: number;
    Tlocal: number;
    altRatio: number;
    topoVar: number;
    localMoisture: number;
    pBar: number;
    freezingPointK: number;
    bodyClassLower: string;
  }
): void {
  const { Tbase, seaPalette, hasBiosphere, hasLiquid, craterGrid, biomeGrid } = ctx;
  const { idx, Tlocal, altRatio, topoVar, localMoisture, pBar, freezingPointK, bodyClassLower } = p;

  if (pBar < 0.005) {
    if (Tlocal > 650 || bodyClassLower.includes('volcanic') || bodyClassLower.includes('io')) {
      biomeGrid[idx] = altRatio > 0.68 + topoVar ? 13 : altRatio > 0.36 + topoVar ? 11 : 4;
    } else if (Tlocal < 100) biomeGrid[idx] = 18;
    else if (altRatio > 0.74 + topoVar) biomeGrid[idx] = 13;
    else if (altRatio < 0.28 + topoVar && craterGrid[idx] < 0.25) biomeGrid[idx] = 5;
    else biomeGrid[idx] = 16;
  } else if (freezingPointK > 0 && Tlocal < freezingPointK + (hasBiosphere ? 8 : 14) && Tbase < 380) {
    if (craterGrid[idx] > 0.35 && pBar < 0.3) biomeGrid[idx] = 16;
    else if (altRatio > 0.48 + topoVar) biomeGrid[idx] = 11;
    else if (hasBiosphere && localMoisture >= 0.28) biomeGrid[idx] = 6;
    else biomeGrid[idx] = 7;
  } else if (Tlocal > 370 || Tbase > 420) {
    if (altRatio > 0.76 + topoVar) biomeGrid[idx] = 13;
    else if (altRatio > 0.52 + topoVar) biomeGrid[idx] = 12;
    else if (altRatio > 0.32 + topoVar) biomeGrid[idx] = 11;
    else biomeGrid[idx] = 10;
  } else {
    const isAqueousOrAmmonia =
      seaPalette.solventKey === 'H2O' ||
      seaPalette.solventKey === 'H2O + CO2' ||
      seaPalette.solventKey === 'NH3-H2O';
    const plateauCutoff = (hasBiosphere ? 0.46 : 0.36) + topoVar;
    const mountainCutoff = (hasBiosphere ? 0.62 : 0.54) + topoVar;

    if (altRatio > mountainCutoff) biomeGrid[idx] = 12;
    else if (altRatio > plateauCutoff) biomeGrid[idx] = 11;
    else if (!isAqueousOrAmmonia && !hasBiosphere) biomeGrid[idx] = localMoisture < 0.46 ? 10 : 9;
    else if (freezingPointK > 0 && Tlocal < freezingPointK + 22) {
      biomeGrid[idx] = localMoisture < (hasBiosphere ? 0.22 : 0.3) ? 9 : 6;
    } else if (hasBiosphere) {
      if (localMoisture < 0.18) biomeGrid[idx] = 10;
      else if (localMoisture < 0.25) biomeGrid[idx] = 9;
      else if (altRatio < 0.06 && localMoisture > 0.68) biomeGrid[idx] = 3;
      else if (localMoisture >= 0.46) biomeGrid[idx] = 5;
      else biomeGrid[idx] = 4;
    } else if (localMoisture < 0.27) biomeGrid[idx] = 10;
    else if (localMoisture < 0.41) biomeGrid[idx] = 9;
    else if (hasLiquid) biomeGrid[idx] = 4;
    else biomeGrid[idx] = 9;
  }
}
