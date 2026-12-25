/**
 * Macro-scale 385x385 terrain height, slope, crater, volcano & fissure grid builder
 * for First-Person Surface Explorer.
 */

import { PlanetarySurfaceModel } from '../surfaceGenMath';
import {
  GoldbergPlanetaryTile,
  createNeighborAwareTileEvaluator,
} from '../goldbergTileGrid';
import { fbm2D, hash2, ridgedFbm2D } from '../terrainNoise';
import type { FirstPersonNeighborEntry } from './firstPersonTerrainTypes';

export interface FirstPersonMacroGridResult {
  MACRO_N: number;
  tileSeed: number;
  bId1: number;
  bId2: number | null;
  hasSecondaryBiome: boolean;
  hasAlgalSeaBiome: boolean;
  effCraterIntensity: number;
  effCloudCover: number;
  macroHGrid: Float32Array;
  macroFbmGrid: Float32Array;
  macroRidgeGrid: Float32Array;
  macroRimGrid: Float32Array;
  macroBowlGrid: Float32Array;
  macroShadowGrid: Float32Array;
  macroMixGrid: Float32Array;
  macroOceanGrid: Float32Array;
  macroLavaGrid: Float32Array;
  macroFissureGrid: Float32Array;
  macroDhxGrid: Float32Array;
  macroDhzGrid: Float32Array;
}

export function buildFirstPersonMacroGrid(params: {
  surfaceModel: PlanetarySurfaceModel;
  activeTile: GoldbergPlanetaryTile;
  neighborTiles: FirstPersonNeighborEntry[];
  pBarAtmo: number;
  hasAtmosphere: boolean;
}): FirstPersonMacroGridResult {
  const { surfaceModel, activeTile, neighborTiles, pBarAtmo, hasAtmosphere } = params;
  const tileSeed = (surfaceModel.seed * 1664525 + activeTile.tileId * 1013904223) & 0x7fffffff;

  const bId1 = activeTile.biomeId;
  const bId2 = activeTile.secondaryBiomeId;
  const hasSecondaryBiome = bId2 !== null && bId2 !== bId1 && !surfaceModel.isNoSurface;

  const neighborEntries = neighborTiles.map((nb) => {
    const azRad = (nb.azimuthDeg * Math.PI) / 180;
    return { tile: nb.tile, dirX: Math.sin(azRad), dirZ: Math.cos(azRad) };
  });

  const { evalBorderContext, pickPreferredFeatureSpot, preferredFissureStrike } =
    createNeighborAwareTileEvaluator(
      activeTile,
      neighborEntries,
      surfaceModel.seaLevelNormalized,
      surfaceModel.isNoSurface
    );

  const isBiomeOcean = (id: number) => !surfaceModel.isNoSurface && (id <= 2 || id === 17 || id === 23);
  const anyOceanBiome = isBiomeOcean(bId1) || (bId2 !== null && isBiomeOcean(bId2));
  const isPureOceanTile = isBiomeOcean(bId1) && (bId2 === null || isBiomeOcean(bId2));
  const hasAlgalSeaBiome = bId1 === 23 || bId2 === 23;

  const atmoCraterFloor = pBarAtmo < 0.02 ? 0.72 : pBarAtmo < 0.25 ? 0.48 : pBarAtmo < 0.85 ? 0.26 : 0;
  const effCraterIntensity =
    !surfaceModel.isNoSurface && !isPureOceanTile && !surfaceModel.isMoltenWorld
      ? Math.max(
          activeTile.craterIntensity,
          bId1 === 16 || bId2 === 16 ? 0.88 : 0,
          bId1 === 14 || bId2 === 14 ? 0.38 : 0,
          atmoCraterFloor
        )
      : 0;

  const craters: { cx: number; cz: number; rad: number; depth: number; hasCentralPeak: boolean }[] = [];
  if (effCraterIntensity > 0.02) {
    const heroCount = effCraterIntensity > 0.55 ? 3 : effCraterIntensity > 0.22 ? 2 : 1;
    const craterPrefersSecondary =
      hasSecondaryBiome && bId2 !== null && (bId2 === 16 || (isBiomeOcean(bId1) && !isBiomeOcean(bId2)));
    const craterBiasSector =
      hasSecondaryBiome && bId2 !== null && (isBiomeOcean(bId1) !== isBiomeOcean(bId2) || bId1 === 16 || bId2 === 16);
    for (let h = 0; h < heroCount; h++) {
      const angle = hash2(h, 11, tileSeed) * Math.PI * 2;
      const dist = (0.18 + hash2(h, 12, tileSeed) * 0.46) * (h === 0 ? 0.8 : 1.0);
      const rad = (h === 0 ? 0.19 : 0.13) + hash2(h, 13, tileSeed) * (0.09 * Math.min(1, effCraterIntensity + 0.3));
      const spot = craterBiasSector
        ? pickPreferredFeatureSpot(craterPrefersSecondary, angle, dist)
        : { x: Math.cos(angle) * dist, z: Math.sin(angle) * dist };
      craters.push({ cx: spot.x, cz: spot.z, rad, depth: rad * (0.44 + hash2(h, 14, tileSeed) * 0.22), hasCentralPeak: rad > 0.155 });
    }
    const secondaryCount = Math.min(26, Math.max(4, Math.round(effCraterIntensity * 26)));
    for (let c = 0; c < secondaryCount; c++) {
      const angle = hash2(c, 1, tileSeed) * Math.PI * 2;
      const dist = Math.sqrt(hash2(c, 2, tileSeed)) * 0.85;
      const rad = 0.05 + Math.pow(hash2(c, 3, tileSeed), 1.35) * 0.145;
      craters.push({ cx: Math.cos(angle) * dist, cz: Math.sin(angle) * dist, rad, depth: rad * (0.38 + hash2(c, 4, tileSeed) * 0.24), hasCentralPeak: rad > 0.13 });
    }
  }

  const volcanicCones: { vx: number; vz: number; rad: number; height: number }[] = [];
  const hasVolcanoes =
    !surfaceModel.isNoSurface &&
    (bId1 === 15 || bId1 === 22 || bId2 === 15 || bId2 === 22 || activeTile.volcanoIntensity > 0.22 || surfaceModel.isMoltenWorld);
  if (hasVolcanoes) {
    const vCount = bId1 === 15 || bId2 === 15 ? 3 : 2;
    const volcIsSecondaryOnly = hasSecondaryBiome && bId2 !== null && (bId2 === 15 || bId2 === 22) && bId1 !== 15 && bId1 !== 22;
    const volcIsPrimaryOnly = hasSecondaryBiome && bId2 !== null && (bId1 === 15 || bId1 === 22) && bId2 !== 15 && bId2 !== 22;
    for (let v = 0; v < vCount; v++) {
      const vDist = v === 0 ? 0.28 : 0.42 + hash2(v, 19, tileSeed) * 0.35;
      const vAng = hash2(v, 23, tileSeed) * Math.PI * 2;
      const spot =
        volcIsSecondaryOnly || volcIsPrimaryOnly
          ? pickPreferredFeatureSpot(volcIsSecondaryOnly, vAng, vDist)
          : { x: Math.cos(vAng) * vDist, z: Math.sin(vAng) * vDist };
      volcanicCones.push({
        vx: spot.x,
        vz: spot.z,
        rad: v === 0 ? 0.34 : 0.2 + hash2(v, 29, tileSeed) * 0.12,
        height: v === 0 ? 0.42 : 0.25 + hash2(v, 31, tileSeed) * 0.12,
      });
    }
  }

  const effCloudCover = surfaceModel.isNoSurface ? 0.85 : Math.max(activeTile.cloudCover, surfaceModel.cloudOpacity * 0.55);

  const sampleCloudDensityAt = (px: number, pz: number): number => {
    if (!hasAtmosphere || surfaceModel.cloudOpacity <= 0.015 || effCloudCover <= 0.03) return 0;
    const warpX = fbm2D(px * 2.4 + 4.1, pz * 2.4 - 1.7, tileSeed + 701, 3) * 0.35;
    const warpZ = fbm2D(px * 2.4 - 2.9, pz * 2.4 + 3.3, tileSeed + 733, 3) * 0.35;
    const n = fbm2D((px + warpX) * 2.8, (pz + warpZ) * 2.8, tileSeed + 787, 4);
    const threshold = 0.62 - effCloudCover * 0.42;
    return n <= threshold ? 0 : Math.min(1, (n - threshold) / (1 - threshold));
  };

  const evalSingleBiomeHeight = (
    bId: number, px: number, pz: number, wx: number, wz: number, baseFbm: number, ridge: number, fine: number, macroH: number
  ): number => {
    if (isBiomeOcean(bId)) {
      const seamount = ridge > 0.72 ? (ridge - 0.72) * 0.25 : 0;
      return Math.min(-0.028, Math.min(-0.035, macroH * 0.48) + (baseFbm - 0.52) * 0.18 + seamount + fine * 0.018);
    }
    let h = Math.max(0.065, macroH * 0.52 + 0.065);
    if (bId === 12 || bId === 13) {
      h += ridge * 0.38 + baseFbm * 0.16 - 0.06 + fine * 0.045;
    } else if (bId === 11) {
      const raw = baseFbm * 1.18 + fine * 0.08;
      const steps = 5;
      const stepped = (Math.floor(raw * steps) + Math.pow((raw * steps) % 1, 3.5)) / steps;
      const gorge = Math.abs(wx * 0.85 - wz * 0.52 + Math.sin(wz * 4.5) * 0.14);
      const gorgeCarve = gorge < 0.13 ? (1.0 - Math.pow(gorge / 0.13, 2)) * 0.16 : 0;
      h += (stepped - 0.24) * 0.32 - gorgeCarve;
    } else if (bId === 10) {
      const dunePhase = px * 22.0 + pz * 9.0 + Math.sin(pz * 7.5 + baseFbm * 4.0) * 2.6;
      const duneWave = Math.pow(Math.sin(dunePhase) * 0.5 + 0.5, 1.65);
      const yardang = ridge > 0.72 ? (ridge - 0.72) * 0.45 : 0;
      h += (baseFbm - 0.42) * 0.14 + duneWave * 0.065 + yardang;
    } else if (bId === 18) {
      h = 0.055 + (ridge - 0.4) * 0.065 + Math.sin(px * 26 + baseFbm * 5) * 0.012;
    } else if (bId === 8 || bId === 21) {
      h += (baseFbm - 0.42) * 0.16 + ridge * 0.09 + Math.sin(px * 20 - pz * 12 + baseFbm * 4) * 0.015;
    } else {
      h += (baseFbm - 0.42) * 0.20 + (ridge - 0.42) * 0.10 + fine * 0.026;
    }
    return Math.max(0.032, h);
  };

  const sampleMacroTerrain = (px: number, pz: number) => {
    if (surfaceModel.isNoSurface) {
      const bandWave = Math.sin(pz * 14 + fbm2D(px * 4, pz * 4, tileSeed, 4) * 3.2);
      return { hLocal: bandWave * 0.045, craterRimTint: 0, craterBowlTint: 0, oceanWeight: 0, lavaWeight: 0, fissureWeight: 0, baseFbm: bandWave * 0.5 + 0.5, ridge: 0.5, biomeMix: 0 };
    }
    const warpX = (fbm2D(px * 2.6, pz * 2.6, tileSeed + 19, 3) - 0.5) * 0.22;
    const warpZ = (fbm2D(px * 2.6 + 7.1, pz * 2.6 + 3.4, tileSeed + 23, 3) - 0.5) * 0.22;
    const wx = px + warpX, wz = pz + warpZ;
    const baseFbm = fbm2D(wx * 3.2, wz * 3.2, tileSeed, 5);
    const ridge = ridgedFbm2D(wx * 3.8, wz * 3.8, tileSeed + 79, 4);
    const fine = fbm2D(px * 11.5, pz * 11.5, tileSeed + 151, 3) - 0.5;

    const { biomeMix, localMacroH, borderReliefBoost } = evalBorderContext(px, pz, baseFbm, ridge);
    const h1 = evalSingleBiomeHeight(bId1, px, pz, wx, wz, baseFbm, ridge, fine, localMacroH);
    let hLocal = h1;
    if (hasSecondaryBiome && bId2 !== null) {
      const h2 = evalSingleBiomeHeight(bId2, px, pz, wx, wz, baseFbm, ridge, fine, localMacroH);
      hLocal = h1 * (1 - biomeMix) + h2 * biomeMix;
    }

    const oceanWeightAtPoint = (isBiomeOcean(bId1) ? 1 - biomeMix : 0) + (bId2 !== null && isBiomeOcean(bId2) ? biomeMix : 0);
    const oceanWeight = !surfaceModel.isNoSurface && anyOceanBiome ? oceanWeightAtPoint : 0;
    const isOceanPoint = oceanWeight >= 0.45;
    if (!isOceanPoint) hLocal = Math.max(0.025, hLocal + borderReliefBoost * (0.35 + 0.65 * ridge));

    let craterRimTint = 0, craterBowlTint = 0;
    if (!isOceanPoint) {
      for (let c = 0; c < craters.length; c++) {
        const cr = craters[c];
        const d = Math.hypot(px - cr.cx, pz - cr.cz);
        if (d < cr.rad * 1.55) {
          const u = d / cr.rad;
          if (u < 0.82) {
            const bowl = 1.0 - (u / 0.82) * (u / 0.82);
            hLocal -= cr.depth * 1.25 * bowl;
            craterBowlTint = Math.max(craterBowlTint, bowl);
            if (cr.hasCentralPeak && u < 0.28) {
              const pk = 1.0 - (u / 0.28) * (u / 0.28);
              hLocal += cr.depth * 0.58 * pk;
              craterRimTint = Math.max(craterRimTint, pk * 0.65);
            }
          } else if (u < 1.48) {
            const rim = Math.sin(((u - 0.82) / 0.66) * Math.PI);
            hLocal += cr.depth * 0.44 * rim;
            craterRimTint = Math.max(craterRimTint, rim);
          }
        }
      }
    }

    let lavaWeight = 0;
    if (hasVolcanoes) {
      for (let v = 0; v < volcanicCones.length; v++) {
        const vc = volcanicCones[v];
        const dv = Math.hypot(px - vc.vx, pz - vc.vz);
        if (dv < vc.rad * 1.55) {
          const uv = dv / vc.rad;
          if (uv < 0.20) {
            const pit = 1.0 - (uv / 0.20) * (uv / 0.20);
            hLocal += vc.height * 0.72 - pit * (vc.height * 0.36);
            if (uv < 0.16) lavaWeight = Math.max(lavaWeight, Math.min(1, (0.16 - uv) / 0.05));
          } else {
            const cone = Math.pow(Math.max(0, 1.0 - (uv - 0.20) / 1.35), 1.65);
            hLocal += vc.height * cone;
            const lavaAng = Math.atan2(pz - vc.vz, px - vc.vx);
            const flowChannel = Math.sin(lavaAng * 4 + dv * 14 + baseFbm * 5);
            if (flowChannel > 0.70 && uv < 1.15) lavaWeight = Math.max(lavaWeight, Math.min(1, (flowChannel - 0.70) / 0.15));
          }
        }
      }
    }

    let fissureWeight = 0;
    if (activeTile.fractureIntensity > 0.12 || bId1 === 21 || bId1 === 15 || bId2 === 21 || bId2 === 15) {
      const fissureCurve = Math.abs(
        px * preferredFissureStrike.cosA + pz * preferredFissureStrike.sinA + (fbm2D(px * 3.6, pz * 3.6, tileSeed + 211, 3) - 0.5) * 0.32
      );
      if (fissureCurve < 0.062) {
        hLocal -= (1.0 - fissureCurve / 0.062) * 0.13;
        if (fissureCurve < 0.032) fissureWeight = Math.min(1, (0.032 - fissureCurve) / 0.014);
      }
    }

    return { hLocal, craterRimTint, craterBowlTint, oceanWeight, lavaWeight, fissureWeight, baseFbm, ridge, biomeMix };
  };

  const MACRO_N = 385;
  const macroHGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroFbmGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroRidgeGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroRimGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroBowlGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroShadowGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroMixGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroOceanGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroLavaGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroFissureGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroDhxGrid = new Float32Array(MACRO_N * MACRO_N);
  const macroDhzGrid = new Float32Array(MACRO_N * MACRO_N);

  for (let mz = 0; mz < MACRO_N; mz++) {
    const pz = (mz / (MACRO_N - 1)) * 2.0 - 1.0;
    for (let mx = 0; mx < MACRO_N; mx++) {
      const px = (mx / (MACRO_N - 1)) * 2.0 - 1.0;
      const mIdx = mz * MACRO_N + mx;
      const sh = sampleMacroTerrain(px, pz);
      macroHGrid[mIdx] = sh.hLocal;
      macroFbmGrid[mIdx] = sh.baseFbm;
      macroRidgeGrid[mIdx] = sh.ridge;
      macroRimGrid[mIdx] = sh.craterRimTint;
      macroBowlGrid[mIdx] = sh.craterBowlTint;
      macroShadowGrid[mIdx] = sampleCloudDensityAt(px, pz);
      macroMixGrid[mIdx] = sh.biomeMix;
      macroOceanGrid[mIdx] = sh.oceanWeight;
      macroLavaGrid[mIdx] = sh.lavaWeight;
      macroFissureGrid[mIdx] = sh.fissureWeight;
    }
  }

  const stepScale = (MACRO_N - 1) * 0.25;
  for (let mz = 0; mz < MACRO_N; mz++) {
    const mzPrev = Math.max(0, mz - 1), mzNext = Math.min(MACRO_N - 1, mz + 1);
    for (let mx = 0; mx < MACRO_N; mx++) {
      const mxPrev = Math.max(0, mx - 1), mxNext = Math.min(MACRO_N - 1, mx + 1);
      const mIdx = mz * MACRO_N + mx;
      macroDhxGrid[mIdx] = (macroHGrid[mz * MACRO_N + mxNext] - macroHGrid[mz * MACRO_N + mxPrev]) * stepScale;
      macroDhzGrid[mIdx] = (macroHGrid[mzNext * MACRO_N + mx] - macroHGrid[mzPrev * MACRO_N + mx]) * stepScale;
    }
  }

  return {
    MACRO_N, tileSeed, bId1, bId2, hasSecondaryBiome, hasAlgalSeaBiome, effCraterIntensity, effCloudCover,
    macroHGrid, macroFbmGrid, macroRidgeGrid, macroRimGrid, macroBowlGrid, macroShadowGrid,
    macroMixGrid, macroOceanGrid, macroLavaGrid, macroFissureGrid, macroDhxGrid, macroDhzGrid,
  };
}
