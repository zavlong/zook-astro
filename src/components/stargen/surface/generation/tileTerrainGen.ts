/**
 * Zook Astro — Pure GPU-Ready 3D Tile Terrain Generator
 *
 * Pure generation module (zero React, zero Three.js, zero DOM dependencies).
 * Synthesizes Goldberg hex/pentagon heightfield buffers, 384x384 RGBA GPU
 * DataTextures (albedo+shadow, bump+specular+emissive), volumetric cloud decks,
 * and lightweight instanced tree descriptors.
 */

import {
  PlanetarySurfaceModel,
  resolveSolidBiomeColorHex,
  resolveGasGiantStormColors,
} from '../surfaceGenMath';
import {
  GoldbergPlanetaryTile,
  createNeighborAwareTileEvaluator,
} from '../goldbergTileGrid';
import {
  FLAG_WATER,
  FLAG_LAVA,
  FLAG_ICE_SPEC,
  hexToRgb,
  hash2,
  isotropicNoise2D,
  fbm2D,
  ridgedFbm2D,
} from '../terrainNoise';
import { evaluateDetailedBiomeTexel } from '../detailedBiomeTextures';
import type { PlanetaryEcosystemSummary } from '../../../../core/xenobiology/floraGen';
import type {
  TileCloudPuff,
  TileNeighborInfo,
  TileTerrainMeshData,
  TileTreeInstance,
} from '../data/tileTerrainData';

export function compassLabelFromAzimuth(azDeg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((azDeg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

// Module-level LRU cache for GPU-ready tile terrain data
const MAX_CACHE = 12;
const tileDataCache = new Map<string, TileTerrainMeshData>();

export function clearTileTerrainCache(): void {
  tileDataCache.clear();
}

function pointInPolygon(px: number, pz: number, corners: [number, number][]): boolean {
  let inside = false;
  const n = corners.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = corners[i][0];
    const zi = corners[i][1];
    const xj = corners[j][0];
    const zj = corners[j][1];
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function hasLargeLandPlants(
  surfaceModel: PlanetarySurfaceModel,
  ecosystem?: PlanetaryEcosystemSummary
): boolean {
  if (surfaceModel.isNoSurface || surfaceModel.isGasGiant || surfaceModel.isIceGiant || surfaceModel.isMoltenWorld) {
    return false;
  }
  if (!surfaceModel.floraPalette.hasAnyLife) return false;
  if (ecosystem && ecosystem.speciesList && ecosystem.speciesList.length > 0) {
    const hasTall = ecosystem.speciesList.some((sp) => {
      const cls = `${sp.formCategory || ''} ${sp.growthForm || ''} ${sp.commonName || ''}`.toLowerCase();
      return (
        cls.includes('tree') ||
        cls.includes('forest') ||
        cls.includes('spire') ||
        cls.includes('canopy') ||
        cls.includes('arbor') ||
        cls.includes('frond') ||
        cls.includes('wood') ||
        cls.includes('tall')
      );
    });
    if (hasTall) return true;
  }
  return true;
}

function generateTileTreeInstances(params: {
  tile: GoldbergPlanetaryTile;
  surfaceModel: PlanetarySurfaceModel;
  ecosystem?: PlanetaryEcosystemSummary;
  tileSeed: number;
  corners: [number, number][];
  sampleHeight: (px: number, pz: number) => { hLocal: number; oceanWeight: number; lavaWeight: number; fissureWeight: number };
}): TileTreeInstance[] {
  const { tile, surfaceModel, ecosystem, tileSeed, corners, sampleHeight } = params;
  if (!hasLargeLandPlants(surfaceModel, ecosystem)) return [];

  const b1 = tile.biomeId;
  const b2 = tile.secondaryBiomeId;
  const densityForBiome = (id: number | null): number => {
    if (id === null) return 0;
    if (id === 4 || id === 5) return 1.0; // Tropical / Temperate forest
    if (id === 6) return 0.82; // Boreal / Taiga
    if (id === 19 || id === 20) return 0.52; // Wetland / Marsh / Coastal mangrove
    if (id === 7) return 0.28; // Savanna / Plains / Woodland
    return 0;
  };
  const baseDensity = Math.max(densityForBiome(b1), densityForBiome(b2) * 0.75);
  if (baseDensity <= 0.05) return [];

  const speciesList = (ecosystem?.speciesList || []).filter((sp) => Boolean(sp.pigmentColorHex));
  const barkHex = surfaceModel.compositionPalette.basaltHex || '#4a3b2e';
  const baseBark = hexToRgb(barkHex);
  const barkRgbBase: [number, number, number] = [
    Math.min(1, (baseBark[0] * 0.55 + 88 * 0.45) / 255),
    Math.min(1, (baseBark[1] * 0.55 + 66 * 0.45) / 255),
    Math.min(1, (baseBark[2] * 0.55 + 48 * 0.45) / 255),
  ];

  const defaultFoliageHex =
    b1 === 6
      ? surfaceModel.floraPalette.taigaHex
      : b1 === 19 || b1 === 20
      ? surfaceModel.floraPalette.marshHex
      : surfaceModel.floraPalette.woodlandHex;
  const defaultFoliage = hexToRgb(defaultFoliageHex || '#3d7a42');

  const maxTrees = Math.min(200, Math.round(52 + baseDensity * 148));
  const trees: TileTreeInstance[] = [];
  const attempts = maxTrees * 4;
  const scaledCorners = corners.map(([x, z]): [number, number] => [x * 0.89, z * 0.89]);

  for (let i = 0; i < attempts && trees.length < maxTrees; i++) {
    const px = (hash2(i, 71, tileSeed + 2203) * 2 - 1) * 0.92;
    const pz = (hash2(i, 89, tileSeed + 2207) * 2 - 1) * 0.92;
    if (!pointInPolygon(px, pz, scaledCorners)) continue;

    // Clump naturally via low-frequency fbm
    const grove = fbm2D(px * 4.5, pz * 4.5, tileSeed + 2311, 3);
    if (grove < 0.36 - baseDensity * 0.14) continue;

    const s = sampleHeight(px, pz);
    if (s.oceanWeight >= 0.42 || s.hLocal <= 0.025 || s.hLocal >= 0.28) continue;
    if (s.lavaWeight > 0.12 || s.fissureWeight > 0.18) continue;

    const eps = 0.02;
    const hx = sampleHeight(px + eps, pz).hLocal - sampleHeight(px - eps, pz).hLocal;
    const hz = sampleHeight(px, pz + eps).hLocal - sampleHeight(px, pz - eps).hLocal;
    const slope = Math.hypot(hx, hz) / (2 * eps);
    if (slope > 0.95) continue;

    const dist = Math.hypot(px, pz);
    const edgeTaper = dist > 0.82 ? Math.max(0, 1 - (dist - 0.82) / 0.18) : 1;
    const smoothTaper = edgeTaper * edgeTaper * edgeTaper * (edgeTaper * (edgeTaper * 6 - 15) + 10);

    const stylePick = hash2(i, 103, tileSeed + 2411);
    let style: 0 | 1 | 2 = 0;
    if (b1 === 6 || (b2 === 6 && stylePick < 0.5)) style = 1;
    else if (b1 === 19 || b1 === 20 || (b1 === 7 && stylePick < 0.65)) style = 2;
    else if (stylePick < 0.30) style = 1;
    else if (stylePick < 0.48) style = 2;

    const sizeJitter = 0.72 + hash2(i, 127, tileSeed + 2503) * 0.62;
    const height = (style === 1 ? 0.125 : 0.105) * sizeJitter;
    const radius = (style === 1 ? 0.036 : style === 2 ? 0.048 : 0.042) * sizeJitter;

    let fRgb = defaultFoliage;
    if (speciesList.length > 0 && hash2(i, 149, tileSeed + 2609) < 0.55) {
      const sp = speciesList[Math.floor(hash2(i, 151, tileSeed + 2617) * speciesList.length)];
      if (sp?.pigmentColorHex) fRgb = hexToRgb(sp.pigmentColorHex);
    }
    const cJit = 0.86 + hash2(i, 163, tileSeed + 2711) * 0.28;

    trees.push({
      x: px,
      y: s.hLocal * smoothTaper,
      z: pz,
      height,
      radius,
      style,
      yaw: hash2(i, 179, tileSeed + 2801) * Math.PI * 2,
      barkRgb: [
        Math.max(0, Math.min(1, barkRgbBase[0] * (0.85 + 0.3 * hash2(i, 191, tileSeed + 2819)))),
        Math.max(0, Math.min(1, barkRgbBase[1] * (0.85 + 0.3 * hash2(i, 193, tileSeed + 2833)))),
        Math.max(0, Math.min(1, barkRgbBase[2] * (0.85 + 0.3 * hash2(i, 197, tileSeed + 2843)))),
      ],
      foliageRgb: [
        Math.max(0, Math.min(1, (fRgb[0] / 255) * cJit)),
        Math.max(0, Math.min(1, (fRgb[1] / 255) * cJit)),
        Math.max(0, Math.min(1, (fRgb[2] / 255) * cJit)),
      ],
    });
  }
  return trees;
}

export function generateTileTerrainData(params: {
  surfaceModel: PlanetarySurfaceModel;
  activeTile: GoldbergPlanetaryTile;
  neighborTiles: TileNeighborInfo[];
  pBarAtmo: number;
  hasAtmosphere: boolean;
  textureVersion: number;
  ecosystem?: PlanetaryEcosystemSummary;
}): TileTerrainMeshData {
  const { surfaceModel, activeTile, neighborTiles, pBarAtmo, hasAtmosphere, textureVersion, ecosystem } = params;

  const cacheKey = `${surfaceModel.seed}_${activeTile.tileId}_${activeTile.biomeId}_${activeTile.secondaryBiomeId}_${activeTile.craterIntensity}_${surfaceModel.hasLiquid}_${pBarAtmo}_${textureVersion}_${ecosystem?.speciesList?.length ?? 0}`;
  const cached = tileDataCache.get(cacheKey);
  if (cached) return cached;

  const sides = activeTile.isPentagon ? 5 : 6;
  const rings = 48;
  const tileSeed = (surfaceModel.seed * 1664525 + activeTile.tileId * 1013904223) & 0x7fffffff;

  const corners: [number, number][] = [];
  for (let s = 0; s < sides; s++) {
    const ang = (s * 2 * Math.PI) / sides - Math.PI / 2;
    corners.push([Math.cos(ang), Math.sin(ang)]);
  }

  const bId1 = activeTile.biomeId;
  const bId2 = activeTile.secondaryBiomeId;
  const hasSecondaryBiome = bId2 !== null && bId2 !== bId1 && !surfaceModel.isNoSurface;

  const neighborEntries = neighborTiles.slice(0, sides).map((nb, s) => {
    const cA = corners[s];
    const cB = corners[(s + 1) % sides];
    return {
      tile: nb.tile,
      dirX: (cA[0] + cB[0]) * 0.5,
      dirZ: (cA[1] + cB[1]) * 0.5,
    };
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
  const hasAlgalSeaBiome =
    !surfaceModel.isNoSurface &&
    surfaceModel.floraPalette.hasAnyLife &&
    (bId1 === 23 || bId2 === 23);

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
      const dist = (0.14 + hash2(h, 12, tileSeed) * 0.46) * (h === 0 ? 0.75 : 1.0);
      const rad = (h === 0 ? 0.19 : 0.13) + hash2(h, 13, tileSeed) * (0.09 * Math.min(1, effCraterIntensity + 0.3));
      const spot = craterBiasSector
        ? pickPreferredFeatureSpot(craterPrefersSecondary, angle, dist)
        : { x: Math.cos(angle) * dist, z: Math.sin(angle) * dist };
      craters.push({
        cx: spot.x,
        cz: spot.z,
        rad,
        depth: rad * (0.44 + hash2(h, 14, tileSeed) * 0.22),
        hasCentralPeak: rad > 0.155,
      });
    }
    const secondaryCount = Math.min(26, Math.max(4, Math.round(effCraterIntensity * 26)));
    for (let c = 0; c < secondaryCount; c++) {
      const angle = hash2(c, 1, tileSeed) * Math.PI * 2;
      const dist = Math.sqrt(hash2(c, 2, tileSeed)) * 0.88;
      const rad = 0.045 + Math.pow(hash2(c, 3, tileSeed), 1.35) * 0.145;
      craters.push({
        cx: Math.cos(angle) * dist,
        cz: Math.sin(angle) * dist,
        rad,
        depth: rad * (0.38 + hash2(c, 4, tileSeed) * 0.24),
        hasCentralPeak: rad > 0.13,
      });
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
      const vDist = v === 0 ? 0.18 : 0.35 + hash2(v, 19, tileSeed) * 0.45;
      const vAng = hash2(v, 23, tileSeed) * Math.PI * 2;
      const spot =
        volcIsSecondaryOnly || volcIsPrimaryOnly
          ? pickPreferredFeatureSpot(volcIsSecondaryOnly, vAng, vDist)
          : { x: Math.cos(vAng) * vDist, z: Math.sin(vAng) * vDist };
      volcanicCones.push({
        vx: spot.x,
        vz: spot.z,
        rad: v === 0 ? 0.34 : 0.18 + hash2(v, 29, tileSeed) * 0.12,
        height: v === 0 ? 0.38 : 0.22 + hash2(v, 31, tileSeed) * 0.12,
      });
    }
  }

  const baseHex1 = activeTile.biomeColor || resolveSolidBiomeColorHex(bId1, surfaceModel.floraPalette, surfaceModel.compositionPalette);
  const baseRgb1 = hexToRgb(baseHex1);
  const baseHex2 = bId2 !== null ? activeTile.secondaryBiomeColor || resolveSolidBiomeColorHex(bId2, surfaceModel.floraPalette, surfaceModel.compositionPalette) : baseHex1;
  const baseRgb2 = hexToRgb(baseHex2);

  const highRgb = hexToRgb(surfaceModel.compositionPalette.mountainHex);
  const peakRgb = hexToRgb(surfaceModel.compositionPalette.peakHex);
  const basaltRgb = hexToRgb(surfaceModel.compositionPalette.basaltHex);
  const alluvialRgb = hexToRgb(surfaceModel.compositionPalette.alluvialHex);
  const iceRgb = hexToRgb(surfaceModel.compositionPalette.iceHex);
  const plainsRgb = hexToRgb(surfaceModel.floraPalette.plainsHex);
  const forestRgb = hexToRgb(surfaceModel.floraPalette.woodlandHex);

  const effCloudCover = surfaceModel.isNoSurface ? 0.85 : Math.max(activeTile.cloudCover, surfaceModel.cloudOpacity * 0.55);

  const sampleCloudDensityAt = (px: number, pz: number): number => {
    if (!hasAtmosphere || surfaceModel.cloudOpacity <= 0.015 || effCloudCover <= 0.03) return 0;
    const warpX = fbm2D(px * 2.4 + 4.1, pz * 2.4 - 1.7, tileSeed + 701, 3) * 0.35;
    const warpZ = fbm2D(px * 2.4 - 2.9, pz * 2.4 + 3.3, tileSeed + 733, 3) * 0.35;
    const n = fbm2D((px + warpX) * 2.8, (pz + warpZ) * 2.8, tileSeed + 787, 4);
    const threshold = 0.62 - effCloudCover * 0.42;
    if (n <= threshold) return 0;
    return Math.min(1, (n - threshold) / (1 - threshold));
  };

  const evalSingleBiomeHeight = (bId: number, px: number, pz: number, wx: number, wz: number, baseFbm: number, ridge: number, fine: number, macroH: number): number => {
    if (isBiomeOcean(bId)) {
      const seamount = ridge > 0.72 ? (ridge - 0.72) * 0.25 : 0;
      return Math.min(-0.028, Math.min(-0.035, macroH * 0.48) + (baseFbm - 0.52) * 0.18 + seamount + fine * 0.018);
    }
    let h = Math.max(0.065, macroH * 0.52 + 0.065);
    if (bId === 12 || bId === 13) {
      h += ridge * 0.36 + baseFbm * 0.16 - 0.06 + fine * 0.045;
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

  const sampleHeightOnly = (px: number, pz: number) => {
    if (surfaceModel.isNoSurface) {
      const bandWave = Math.sin(pz * 14 + fbm2D(px * 4, pz * 4, tileSeed, 4) * 3.2);
      return { hLocal: bandWave * 0.045, craterRimTint: 0, craterBowlTint: 0, oceanWeight: 0, lavaWeight: 0, fissureWeight: 0, baseFbm: bandWave * 0.5 + 0.5, ridge: 0.5, biomeMix: 0 };
    }
    const warpX = (fbm2D(px * 2.6, pz * 2.6, tileSeed + 19, 3) - 0.5) * 0.22;
    const warpZ = (fbm2D(px * 2.6 + 7.1, pz * 2.6 + 3.4, tileSeed + 23, 3) - 0.5) * 0.22;
    const wx = px + warpX;
    const wz = pz + warpZ;
    const baseFbm = fbm2D(wx * 3.2, wz * 3.2, tileSeed, 5);
    const ridge = ridgedFbm2D(wx * 3.8, wz * 3.8, tileSeed + 79, 4);
    const fine = fbm2D(px * 11.5, pz * 11.5, tileSeed + 151, 3) - 0.5;
    const { biomeMix, localMacroH, borderReliefBoost } = evalBorderContext(px, pz, baseFbm, ridge);
    const h1 = evalSingleBiomeHeight(bId1, px, pz, wx, wz, baseFbm, ridge, fine, localMacroH);
    let hLocal = hasSecondaryBiome && bId2 !== null
      ? h1 * (1 - biomeMix) + evalSingleBiomeHeight(bId2, px, pz, wx, wz, baseFbm, ridge, fine, localMacroH) * biomeMix
      : h1;

    const oceanWeightAtPoint = (isBiomeOcean(bId1) ? 1 - biomeMix : 0) + (bId2 !== null && isBiomeOcean(bId2) ? biomeMix : 0);
    const oceanWeight = anyOceanBiome ? Math.max(0, Math.min(1, (oceanWeightAtPoint - 0.35) / 0.2)) : 0;
    if (oceanWeight < 0.5) hLocal = Math.max(0.025, hLocal + borderReliefBoost * (0.35 + 0.65 * ridge));

    let craterRimTint = 0;
    let craterBowlTint = 0;
    if (oceanWeight < 0.5) {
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
            if (uv < 0.16) lavaWeight = Math.max(lavaWeight, Math.min(1, (0.16 - uv) / 0.04));
          } else {
            hLocal += vc.height * Math.pow(Math.max(0, 1.0 - (uv - 0.20) / 1.35), 1.65);
            const flowChannel = Math.sin(Math.atan2(pz - vc.vz, px - vc.vx) * 4 + dv * 14 + baseFbm * 5);
            if (flowChannel > 0.72 && uv < 1.15) {
              lavaWeight = Math.max(lavaWeight, Math.min(1, (flowChannel - 0.72) / 0.12) * Math.min(1, (1.15 - uv) / 0.15));
            }
          }
        }
      }
    }

    let fissureWeight = 0;
    if (activeTile.fractureIntensity > 0.12 || bId1 === 21 || bId1 === 15 || bId2 === 21 || bId2 === 15) {
      const fissureCurve = Math.abs(
        px * preferredFissureStrike.cosA +
          pz * preferredFissureStrike.sinA +
          (fbm2D(px * 3.6, pz * 3.6, tileSeed + 211, 3) - 0.5) * 0.32
      );
      if (fissureCurve < 0.062) {
        hLocal -= (1.0 - fissureCurve / 0.062) * 0.13;
        if (fissureCurve < 0.032) fissureWeight = Math.min(1, (0.032 - fissureCurve) / 0.012);
      }
    }

    return { hLocal, craterRimTint, craterBowlTint, oceanWeight, lavaWeight, fissureWeight, baseFbm, ridge, biomeMix };
  };

  // Build hexagonal/pentagonal 3D mesh into typed GPU buffers
  const rawVerts: { x: number; y: number; z: number; nx: number; ny: number; nz: number }[] = [];
  const pushVertex = (px: number, pz: number, edgeFrac: number) => {
    const { hLocal, oceanWeight } = sampleHeightOnly(px, pz);
    const eps = 0.007;
    const hxPos = sampleHeightOnly(px + eps, pz).hLocal;
    const hxNeg = sampleHeightOnly(px - eps, pz).hLocal;
    const hzPos = sampleHeightOnly(px, pz + eps).hLocal;
    const hzNeg = sampleHeightOnly(px, pz - eps).hLocal;
    const hasSeaHere = oceanWeight >= 0.5 && hLocal < 0;
    const rawY = hasSeaHere ? 0 : hLocal;
    const edgeTaper = edgeFrac > 0.84 ? Math.max(0, 1.0 - (edgeFrac - 0.84) / 0.16) : 1.0;
    const smoothTaper = edgeTaper * edgeTaper * edgeTaper * (edgeTaper * (edgeTaper * 6 - 15) + 10);
    const nx = hasSeaHere ? 0 : (-(hxPos - hxNeg) / (2.0 * eps)) * smoothTaper;
    const nz = hasSeaHere ? 0 : (-(hzPos - hzNeg) / (2.0 * eps)) * smoothTaper;
    const inv = 1.0 / (Math.hypot(nx, 1.0, nz) || 1);
    rawVerts.push({ x: px, y: rawY * smoothTaper, z: pz, nx: nx * inv, ny: inv, nz: nz * inv });
  };

  pushVertex(0, 0, 0);
  const ringOffsets: number[] = [0];
  for (let r = 1; r <= rings; r++) {
    ringOffsets.push(rawVerts.length);
    const edgeFrac = r / rings;
    for (let s = 0; s < sides; s++) {
      const cA = corners[s];
      const cB = corners[(s + 1) % sides];
      for (let k = 0; k < r; k++) {
        const t = k / r;
        pushVertex((cA[0] * (1 - t) + cB[0] * t) * edgeFrac, (cA[1] * (1 - t) + cB[1] * t) * edgeFrac, edgeFrac);
      }
    }
  }

  const ringVertIdx = (r: number, s: number, k: number): number => {
    if (r === 0) return 0;
    const total = sides * r;
    return ringOffsets[r] + ((s * r + k + total) % total);
  };

  const triList: number[] = [];
  for (let r = 1; r <= rings; r++) {
    for (let s = 0; s < sides; s++) {
      for (let k = 0; k < r; k++) {
        const vInner = r === 1 ? 0 : ringVertIdx(r - 1, s, k);
        const vOuterA = ringVertIdx(r, s, k);
        const vOuterB = ringVertIdx(r, s, k + 1);
        // Right-handed outward +Y winding in Three.js XZ plane
        triList.push(vInner, vOuterB, vOuterA);
        if (k + 1 < r) {
          const vInnerNext = ringVertIdx(r - 1, s, k + 1);
          triList.push(vInner, vInnerNext, vOuterB);
        }
      }
    }
  }

  // Laplacian normal smoothing
  const vCount = rawVerts.length;
  const accNx = new Float32Array(vCount);
  const accNy = new Float32Array(vCount);
  const accNz = new Float32Array(vCount);
  for (let i = 0; i < vCount; i++) {
    accNx[i] = rawVerts[i].nx * 2;
    accNy[i] = rawVerts[i].ny * 2;
    accNz[i] = rawVerts[i].nz * 2;
  }
  for (let i = 0; i < triList.length; i += 3) {
    const a = triList[i];
    const b = triList[i + 1];
    const c = triList[i + 2];
    const avgX = (rawVerts[a].nx + rawVerts[b].nx + rawVerts[c].nx) / 3;
    const avgY = (rawVerts[a].ny + rawVerts[b].ny + rawVerts[c].ny) / 3;
    const avgZ = (rawVerts[a].nz + rawVerts[b].nz + rawVerts[c].nz) / 3;
    accNx[a] += avgX; accNy[a] += avgY; accNz[a] += avgZ;
    accNx[b] += avgX; accNy[b] += avgY; accNz[b] += avgZ;
    accNx[c] += avgX; accNy[c] += avgY; accNz[c] += avgZ;
  }

  const positions = new Float32Array(vCount * 3);
  const normals = new Float32Array(vCount * 3);
  const uvs = new Float32Array(vCount * 2);
  for (let i = 0; i < vCount; i++) {
    const v = rawVerts[i];
    positions[i * 3] = v.x;
    positions[i * 3 + 1] = v.y;
    positions[i * 3 + 2] = v.z;
    const inv = 1.0 / (Math.hypot(accNx[i], accNy[i], accNz[i]) || 1);
    normals[i * 3] = accNx[i] * inv;
    normals[i * 3 + 1] = accNy[i] * inv;
    normals[i * 3 + 2] = accNz[i] * inv;
    uvs[i * 2] = (v.x + 1) * 0.5;
    uvs[i * 2 + 1] = (v.z + 1) * 0.5;
  }
  const indices = new Uint32Array(triList);

  const pCount = sides * rings;
  const perimeterPositions = new Float32Array(pCount * 3);
  let pOff = 0;
  for (let s = 0; s < sides; s++) {
    for (let k = 0; k < rings; k++) {
      const v = rawVerts[ringVertIdx(rings, s, k)];
      perimeterPositions[pOff++] = v.x;
      perimeterPositions[pOff++] = surfaceModel.isNoSurface ? 0 : v.y;
      perimeterPositions[pOff++] = v.z;
    }
  }

  // Synthesize GPU-ready 384x384 RGBA DataTextures (hardware mipmaps + trilinear filtering!)
  const texRes = surfaceModel.isNoSurface ? 64 : 384;
  const albedoRgba = new Uint8Array(texRes * texRes * 4);
  const materialRgba = new Uint8Array(texRes * texRes * 4);

  if (!surfaceModel.isNoSurface) {
    const MACRO_N = 97;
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

    for (let mz = 0; mz < MACRO_N; mz++) {
      const pz = (mz / (MACRO_N - 1)) * 2.0 - 1.0;
      for (let mx = 0; mx < MACRO_N; mx++) {
        const px = (mx / (MACRO_N - 1)) * 2.0 - 1.0;
        const mIdx = mz * MACRO_N + mx;
        const sh = sampleHeightOnly(px, pz);
        macroHGrid[mIdx] = sh.hLocal;
        macroFbmGrid[mIdx] = sh.baseFbm;
        macroRidgeGrid[mIdx] = sh.ridge;
        macroRimGrid[mIdx] = sh.craterRimTint;
        macroBowlGrid[mIdx] = sh.craterBowlTint;
        macroShadowGrid[mIdx] = sampleCloudDensityAt(px + 0.08, pz - 0.06);
        macroMixGrid[mIdx] = sh.biomeMix;
        macroOceanGrid[mIdx] = sh.oceanWeight;
        macroLavaGrid[mIdx] = sh.lavaWeight;
        macroFissureGrid[mIdx] = sh.fissureWeight;
      }
    }

    const macroDhxGrid = new Float32Array(MACRO_N * MACRO_N);
    const macroDhzGrid = new Float32Array(MACRO_N * MACRO_N);
    const stepInv = (MACRO_N - 1) * 0.25;
    for (let mz = 0; mz < MACRO_N; mz++) {
      const mzPrev = Math.max(0, mz - 1);
      const mzNext = Math.min(MACRO_N - 1, mz + 1);
      for (let mx = 0; mx < MACRO_N; mx++) {
        const mxPrev = Math.max(0, mx - 1);
        const mxNext = Math.min(MACRO_N - 1, mx + 1);
        const mIdx = mz * MACRO_N + mx;
        macroDhxGrid[mIdx] = (macroHGrid[mz * MACRO_N + mxNext] - macroHGrid[mz * MACRO_N + mxPrev]) * stepInv;
        macroDhzGrid[mIdx] = (macroHGrid[mzNext * MACRO_N + mx] - macroHGrid[mzPrev * MACRO_N + mx]) * stepInv;
      }
    }

    const isVolcanicAny =
      bId1 === 15 || bId2 === 15 || bId1 === 24 || bId1 === 25 || bId1 === 26 ||
      bId2 === 24 || bId2 === 25 || bId2 === 26 || surfaceModel.isMoltenWorld;

    for (let tz = 0; tz < texRes; tz++) {
      const vNorm = tz / (texRes - 1);
      const pz = vNorm * 2.0 - 1.0;
      const mfz = vNorm * (MACRO_N - 1);
      const miz = Math.min(MACRO_N - 2, Math.floor(mfz));
      const fz = mfz - miz;
      const sfz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);

      for (let tx = 0; tx < texRes; tx++) {
        const uNorm = tx / (texRes - 1);
        const px = uNorm * 2.0 - 1.0;
        const mfx = uNorm * (MACRO_N - 1);
        const mix = Math.min(MACRO_N - 2, Math.floor(mfx));
        const fx = mfx - mix;
        const sfx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);

        const i00 = miz * MACRO_N + mix;
        const i10 = i00 + 1;
        const i01 = i00 + MACRO_N;
        const i11 = i01 + 1;
        const w00 = (1 - sfx) * (1 - sfz);
        const w10 = sfx * (1 - sfz);
        const w01 = (1 - sfx) * sfz;
        const w11 = sfx * sfz;

        const hLocal = macroHGrid[i00] * w00 + macroHGrid[i10] * w10 + macroHGrid[i01] * w01 + macroHGrid[i11] * w11;
        const baseFbm = macroFbmGrid[i00] * w00 + macroFbmGrid[i10] * w10 + macroFbmGrid[i01] * w01 + macroFbmGrid[i11] * w11;
        const ridge = macroRidgeGrid[i00] * w00 + macroRidgeGrid[i10] * w10 + macroRidgeGrid[i01] * w01 + macroRidgeGrid[i11] * w11;
        const craterRimTint = macroRimGrid[i00] * w00 + macroRimGrid[i10] * w10 + macroRimGrid[i01] * w01 + macroRimGrid[i11] * w11;
        const craterBowlTint = macroBowlGrid[i00] * w00 + macroBowlGrid[i10] * w10 + macroBowlGrid[i01] * w01 + macroBowlGrid[i11] * w11;
        const cShadow = macroShadowGrid[i00] * w00 + macroShadowGrid[i10] * w10 + macroShadowGrid[i01] * w01 + macroShadowGrid[i11] * w11;
        const biomeMix = macroMixGrid[i00] * w00 + macroMixGrid[i10] * w10 + macroMixGrid[i01] * w01 + macroMixGrid[i11] * w11;
        const dhx = macroDhxGrid[i00] * w00 + macroDhxGrid[i10] * w10 + macroDhxGrid[i01] * w01 + macroDhxGrid[i11] * w11;
        const dhz = macroDhzGrid[i00] * w00 + macroDhzGrid[i10] * w10 + macroDhzGrid[i01] * w01 + macroDhzGrid[i11] * w11;
        const slope = Math.hypot(dhx, dhz);
        const oceanWeight = macroOceanGrid[i00] * w00 + macroOceanGrid[i10] * w10 + macroOceanGrid[i01] * w01 + macroOceanGrid[i11] * w11;
        const lavaWeight = macroLavaGrid[i00] * w00 + macroLavaGrid[i10] * w10 + macroLavaGrid[i01] * w01 + macroLavaGrid[i11] * w11;
        const fissureWeight = macroFissureGrid[i00] * w00 + macroFissureGrid[i10] * w10 + macroFissureGrid[i01] * w01 + macroFissureGrid[i11] * w11;
        const isOceanPoint = oceanWeight >= 0.48;

        const fine1 = isotropicNoise2D(px * 24.0, pz * 24.0, tileSeed + 313);
        const fine2 = isotropicNoise2D(px * 52.0, pz * 52.0, tileSeed + 419);
        const fine3 = isotropicNoise2D(px * 96.0, pz * 96.0, tileSeed + 521);
        const grain = (fine3 - 0.5) * 0.34 + (fine2 - 0.5) * 0.24;
        const fineStepX = isotropicNoise2D((px + 0.008) * 24.0, pz * 24.0, tileSeed + 313);
        const fineStepZ = isotropicNoise2D(px * 24.0, (pz + 0.008) * 24.0, tileSeed + 313);
        let bumpX = -dhx * 1.15 + (fine1 - fineStepX) * 1.65;
        let bumpZ = -dhz * 1.15 + (fine1 - fineStepZ) * 1.65;

        let r = baseRgb1[0];
        let g = baseRgb1[1];
        let b = baseRgb1[2];
        let flags = 0;

        const hasSeaHere = isOceanPoint && hLocal < 0;
        const waterDepth = hasSeaHere ? Math.max(0, -hLocal) : 0;

        if (lavaWeight > 0.35 || (fissureWeight > 0.45 && isVolcanicAny)) {
          const crustCrack = isotropicNoise2D(px * 45, pz * 45, tileSeed + 601);
          if (crustCrack > 0.32) {
            const hot = Math.min(1, (crustCrack - 0.32) / 0.55);
            r = 255;
            g = Math.round(115 + 125 * hot);
            b = Math.round(15 + 95 * hot * hot);
            flags |= FLAG_LAVA;
          } else {
            r = Math.round(basaltRgb[0] * 0.55 + 45);
            g = Math.round(basaltRgb[1] * 0.45 + 15);
            b = Math.round(basaltRgb[2] * 0.45 + 10);
          }
        } else if (hasSeaHere) {
          flags |= FLAG_WATER;
          const pal = surfaceModel.seaPalette;
          const depthT = Math.min(1, waterDepth / 0.25);
          if (surfaceModel.isMoltenWorld || pal.solventKey === 'Silicate Magma') {
            const lavaWave = Math.sin(px * 52 + pz * 38 + fine1 * 5) * 0.5 + 0.5;
            r = Math.round(255 - depthT * 40);
            g = Math.round(145 + lavaWave * 55 - depthT * 70);
            b = Math.round(18 + lavaWave * 28);
            flags |= FLAG_LAVA;
          } else {
            const wPhase1 = px * 68.0 + pz * 38.0 + fine1 * 4.0;
            const wPhase2 = px * 42.0 - pz * 72.0 + fine2 * 3.4;
            bumpX = Math.cos(wPhase1) * 0.44 + Math.cos(wPhase2) * 0.28;
            bumpZ = Math.sin(wPhase1) * 0.44 - Math.sin(wPhase2) * 0.28;

            const sh = pal.shallowRgb;
            const dp = pal.deepRgb;
            const tr = pal.trenchRgb;
            if (depthT < 0.45) {
              const u = depthT / 0.45;
              r = Math.round(sh[0] + (dp[0] - sh[0]) * u);
              g = Math.round(sh[1] + (dp[1] - sh[1]) * u);
              b = Math.round(sh[2] + (dp[2] - sh[2]) * u);
            } else {
              const u = (depthT - 0.45) / 0.55;
              r = Math.round(dp[0] + (tr[0] - dp[0]) * u);
              g = Math.round(dp[1] + (tr[1] - dp[1]) * u);
              b = Math.round(dp[2] + (tr[2] - dp[2]) * u);
            }

            if (hasAlgalSeaBiome || (surfaceModel.floraPalette.hasAnyLife && depthT < 0.52)) {
              const bloomSwirl = Math.sin(px * 24.0 + pz * 19.0 + baseFbm * 7.5 + fine1 * 3.2) * 0.5 + 0.5;
              const kelpFronds = Math.max(0, fine2 * 0.7 + bloomSwirl * 0.5 - 0.36);
              const algalStrength = (hasAlgalSeaBiome ? 0.68 : 0.32) * Math.max(0.15, 1.0 - depthT * 0.85) * Math.min(1.0, kelpFronds * 1.55);
              r = Math.round(r * (1 - algalStrength) + (plainsRgb[0] * 0.65 + forestRgb[0] * 0.35) * algalStrength);
              g = Math.round(g * (1 - algalStrength) + (plainsRgb[1] * 0.68 + forestRgb[1] * 0.32) * algalStrength);
              b = Math.round(b * (1 - algalStrength) + (plainsRgb[2] * 0.55 + sh[2] * 0.45) * algalStrength);
            }

            if (waterDepth < 0.045) {
              const shoalT = (1.0 - waterDepth / 0.045) * 0.48;
              const caustic = Math.pow(Math.sin(wPhase1 * 0.8 + wPhase2 * 0.8) * 0.5 + 0.5, 2);
              r = Math.round(r * (1 - shoalT) + (alluvialRgb[0] + caustic * 38) * shoalT);
              g = Math.round(g * (1 - shoalT) + (alluvialRgb[1] + caustic * 42) * shoalT);
              b = Math.round(b * (1 - shoalT) + (alluvialRgb[2] + caustic * 35) * shoalT);
            }
            if (waterDepth < 0.018) {
              const surfLine = Math.sin(waterDepth * 650 + fine1 * 5.0) * 0.5 + 0.5;
              const isExotic = pal.solventKey === 'NH3-H2O' || pal.solventKey === 'CH4-C2H6';
              const foam = (1.0 - waterDepth / 0.018) * (0.35 + 0.55 * surfLine) * (isExotic ? 0.55 : 1.0);
              const fR = isExotic ? Math.round(sh[0] * 0.55 + alluvialRgb[0] * 0.45 + 32) : 242;
              const fG = isExotic ? Math.round(sh[1] * 0.55 + alluvialRgb[1] * 0.45 + 24) : 248;
              const fB = isExotic ? Math.round(sh[2] * 0.55 + alluvialRgb[2] * 0.45 + 18) : 255;
              r = Math.min(255, Math.round(r + (fR - r) * foam));
              g = Math.min(255, Math.round(g + (fG - g) * foam));
              b = Math.min(255, Math.round(b + (fB - b) * foam));
            }
          }
        } else {
          const s1 = evaluateDetailedBiomeTexel({
            biomeId: bId1,
            baseRgb: baseRgb1,
            px, pz, hLocal, slope, dhx, dhz, baseFbm, ridge,
            fine1, fine2, fine3: grain, grain,
            baseBumpX: bumpX, baseBumpZ: bumpZ, fissureWeight,
            tileSeed, surfaceModel, craterIntensity: effCraterIntensity, isFirstPerson: false,
          });
          if (hasSecondaryBiome && bId2 !== null && biomeMix > 0.03) {
            const s2 = evaluateDetailedBiomeTexel({
              biomeId: bId2,
              baseRgb: baseRgb2,
              px, pz, hLocal, slope, dhx, dhz, baseFbm, ridge,
              fine1, fine2, fine3: grain, grain,
              baseBumpX: bumpX, baseBumpZ: bumpZ, fissureWeight,
              tileSeed, surfaceModel, craterIntensity: effCraterIntensity, isFirstPerson: false,
            });
            const microMix = Math.max(0, Math.min(1, biomeMix + (fine1 - 0.5) * 0.28));
            r = Math.round(s1.r * (1 - microMix) + s2.r * microMix);
            g = Math.round(s1.g * (1 - microMix) + s2.g * microMix);
            b = Math.round(s1.b * (1 - microMix) + s2.b * microMix);
            bumpX = s1.bumpX * (1 - microMix) + s2.bumpX * microMix;
            bumpZ = s1.bumpZ * (1 - microMix) + s2.bumpZ * microMix;
            flags = microMix > 0.5 ? s2.flags : s1.flags;
          } else {
            r = s1.r; g = s1.g; b = s1.b; bumpX = s1.bumpX; bumpZ = s1.bumpZ; flags = s1.flags;
          }

          const snowThreshold = 0.26 + (fine1 - 0.5) * 0.06 + slope * 0.04;
          if (hLocal > snowThreshold) {
            const pkT = Math.min(1, (hLocal - snowThreshold) / 0.14);
            const targetPeak = activeTile.temperatureK < 308 && pBarAtmo >= 0.008 ? iceRgb : peakRgb;
            const snowGrain = grain * 14;
            r = Math.round(r * (1 - pkT) + (targetPeak[0] + snowGrain) * pkT);
            g = Math.round(g * (1 - pkT) + (targetPeak[1] + snowGrain) * pkT);
            b = Math.round(b * (1 - pkT) + (targetPeak[2] + snowGrain) * pkT);
            if (activeTile.temperatureK < 308) flags |= FLAG_ICE_SPEC;
          } else if (hLocal < 0.034 && isOceanPoint && surfaceModel.hasLiquid && !activeTile.isIce) {
            const cT = Math.max(0, Math.min(1, (0.034 - hLocal) / 0.034)) * 0.72;
            const sandGrain = grain * 18 + (fine2 - 0.5) * 14;
            r = Math.round(r * (1 - cT) + (alluvialRgb[0] + sandGrain) * cT);
            g = Math.round(g * (1 - cT) + (alluvialRgb[1] + sandGrain * 0.95) * cT);
            b = Math.round(b * (1 - cT) + (alluvialRgb[2] + sandGrain * 0.85) * cT);
          }

          if (craterBowlTint > 0.03) {
            const bowlShade = Math.min(0.68, craterBowlTint * (0.48 + (1 - fine1) * 0.22));
            r = Math.round(r * (1 - bowlShade) + (basaltRgb[0] * 0.62 + r * 0.2) * bowlShade);
            g = Math.round(g * (1 - bowlShade) + (basaltRgb[1] * 0.62 + g * 0.2) * bowlShade);
            b = Math.round(b * (1 - bowlShade) + (basaltRgb[2] * 0.62 + b * 0.2) * bowlShade);
          }
          if (craterRimTint > 0.03) {
            const iceBoost = surfaceModel.compositionPalette.iceEjectaBoost;
            const rayPattern = 0.55 + 0.45 * Math.sin(px * 34.0 + pz * 34.0 + fine1 * 5.2);
            if (iceBoost > 0) {
              const ej = Math.min(0.85, craterRimTint * (0.38 + iceBoost * 0.45) * rayPattern);
              r = Math.min(255, Math.round(r + (238 - r) * ej));
              g = Math.min(255, Math.round(g + (246 - g) * ej));
              b = Math.min(255, Math.round(b + (255 - b) * ej));
            } else {
              const ej = Math.min(0.75, craterRimTint * 0.58 * rayPattern);
              r = Math.min(255, Math.round(r + (peakRgb[0] * 0.65 + highRgb[0] * 0.35 + 34 - r) * ej));
              g = Math.min(255, Math.round(g + (peakRgb[1] * 0.65 + highRgb[1] * 0.35 + 32 - g) * ej));
              b = Math.min(255, Math.round(b + (peakRgb[2] * 0.65 + highRgb[2] * 0.35 + 28 - b) * ej));
            }
          }
        }

        // Taper bump slopes at tile edges so mirrored horizon plane has zero seam lines
        const edgeX = Math.abs(px) > 0.88 ? Math.max(0, 1.0 - (Math.abs(px) - 0.88) / 0.12) : 1.0;
        const edgeZ = Math.abs(pz) > 0.88 ? Math.max(0, 1.0 - (Math.abs(pz) - 0.88) / 0.12) : 1.0;
        bumpX *= edgeX * edgeX * (3 - 2 * edgeX);
        bumpZ *= edgeZ * edgeZ * (3 - 2 * edgeZ);

        const o = (tz * texRes + tx) * 4;
        albedoRgba[o] = clampByte(r);
        albedoRgba[o + 1] = clampByte(g);
        albedoRgba[o + 2] = clampByte(b);
        albedoRgba[o + 3] = clampByte(cShadow * 255);

        materialRgba[o] = clampByte(bumpX * 64 + 128);
        materialRgba[o + 1] = clampByte(bumpZ * 64 + 128);
        materialRgba[o + 2] = flags & FLAG_WATER ? 255 : flags & FLAG_ICE_SPEC ? 145 : 0;
        materialRgba[o + 3] = flags & FLAG_LAVA ? 255 : 0;
      }
    }
  }

  // Build 3D volumetric cloud decks (gas giant 3-deck storm puffs or terrestrial clouds)
  const cloudPuffs: TileCloudPuff[] = [];
  if (surfaceModel.isNoSurface) {
    const pal = surfaceModel.atmospherePalette;
    const stormColors = resolveGasGiantStormColors(pal, surfaceModel.isSupercritical, surfaceModel.isIceGiant);
    const tileRgb = hexToRgb(activeTile.biomeColor || surfaceModel.skyHorizonHex);
    const nbColors = neighborEntries.map((ne) => ({ dirX: ne.dirX, dirZ: ne.dirZ, rgb: hexToRgb(ne.tile.biomeColor || activeTile.biomeColor) }));
    const decks = [
      { yBase: -0.30, gridN: 9, span: 1.55, deckType: 0 },
      { yBase: -0.02, gridN: 12, span: 1.45, deckType: 1 },
      { yBase: 0.24, gridN: 11, span: 1.38, deckType: 2 },
    ];
    const globalStormInt = activeTile.fractureIntensity || 0;
    const globalStormCode = activeTile.craterIntensity || 0;
    const isMajorStormTile = globalStormInt > 0.16;
    const hasGreatOval = isMajorStormTile || hash2(activeTile.tileId, 17, tileSeed) > 0.45;
    const ovalX = (hash2(activeTile.tileId, 31, tileSeed) - 0.5) * (isMajorStormTile ? 0.36 : 0.65);
    const ovalZ = (hash2(activeTile.tileId, 47, tileSeed) - 0.5) * (isMajorStormTile ? 0.30 : 0.55);
    const ovalRadius = isMajorStormTile ? 0.62 + globalStormInt * 0.38 : 0.40;
    const spinDir = activeTile.centerLat >= 0 ? -1 : 1;

    for (let dIdx = 0; dIdx < decks.length; dIdx++) {
      const deck = decks[dIdx];
      const gN = deck.gridN;
      for (let gx = -gN; gx <= gN; gx++) {
        for (let gz = -gN; gz <= gN; gz++) {
          const cx = (gx / gN) * deck.span + (hash2(gx + 50, gz + 50, tileSeed + 901 + dIdx * 131) - 0.5) * 0.13;
          const cz = (gz / gN) * deck.span + (hash2(gx + 80, gz + 80, tileSeed + 947 + dIdx * 173) - 0.5) * 0.11;
          if (Math.hypot(cx * 0.82, cz) > deck.span * 1.05) continue;

          const warpX = fbm2D(cx * 2.1 + dIdx * 1.7, cz * 2.1 - dIdx * 1.3, tileSeed + 307 + dIdx * 59, 3) - 0.5;
          const warpZ = fbm2D(cx * 2.1 - 3.4, cz * 2.1 + 2.8, tileSeed + 409 + dIdx * 83, 3) - 0.5;
          const dxOval = (cx - ovalX) * 0.76;
          const dzOval = (cz - ovalZ) * 1.18;
          const rNorm = (hasGreatOval ? Math.hypot(dxOval, dzOval) : 99) / ovalRadius;
          const inOval = rNorm < 1.25;
          const spiralArms = inOval ? Math.sin(Math.atan2(dzOval, dxOval) * 2.0 + spinDir * rNorm * 8.5 + warpX * 3.2) * 0.5 + 0.5 : 0;
          const collarWeight = inOval ? Math.exp(-Math.pow((rNorm - 0.78) / 0.22, 2)) : 0;
          const coreWeight = rNorm < 0.92 ? Math.pow(1.0 - rNorm / 0.92, 1.35) : 0;
          const ovalWeight = inOval ? Math.min(1.0, coreWeight * (0.68 + 0.32 * spiralArms) + collarWeight * 0.65) * (isMajorStormTile ? 1.0 : 0.68) : 0;
          const deflectZ = inOval ? (dzOval >= 0 ? 1 : -1) * Math.exp(-rNorm * rNorm * 0.9) * 0.22 : 0;
          const bandWave = Math.sin((cz + deflectZ + warpZ * 0.28) * 7.5 + Math.sin(cx * 2.6 + warpX * 2.4) * 0.85) * 0.5 + 0.5;
          const eddy = fbm2D((cx + warpX * 0.35) * 3.4, (cz + warpZ * 0.35) * 3.4, tileSeed + 523 + dIdx * 97, 4);
          const densRaw = eddy * 0.58 + bandWave * 0.36 + ovalWeight * 0.56;
          const threshold = deck.deckType === 2 ? 0.44 : deck.deckType === 1 ? 0.33 : 0.29;
          if (densRaw <= threshold) continue;
          const dens = Math.min(1, (densRaw - threshold) / (1 - threshold));

          let locR = tileRgb[0], locG = tileRgb[1], locB = tileRgb[2];
          for (const nb of nbColors) {
            const proj = cx * nb.dirX + cz * nb.dirZ;
            if (proj > 0.25) {
              const nw = Math.min(0.45, ((proj - 0.25) / 1.1) * 0.42);
              locR = locR * (1 - nw) + nb.rgb[0] * nw;
              locG = locG * (1 - nw) + nb.rgb[1] * nw;
              locB = locB * (1 - nw) + nb.rgb[2] * nw;
            }
          }

          let pR = pal.cloudRgb[0], pG = pal.cloudRgb[1], pB = pal.cloudRgb[2];
          if (deck.deckType === 0) {
            const tMix = 0.35 + 0.45 * bandWave;
            pR = pal.bandDarkRgb[0] * (1 - tMix) + pal.atmoRgb[0] * tMix;
            pG = pal.bandDarkRgb[1] * (1 - tMix) + pal.atmoRgb[1] * tMix;
            pB = pal.bandDarkRgb[2] * (1 - tMix) + pal.atmoRgb[2] * tMix;
          } else if (deck.deckType === 1) {
            if (bandWave < 0.5) {
              const u = bandWave * 2;
              pR = pal.bandDarkRgb[0] * (1 - u) + locR * u;
              pG = pal.bandDarkRgb[1] * (1 - u) + locG * u;
              pB = pal.bandDarkRgb[2] * (1 - u) + locB * u;
            } else {
              const u = (bandWave - 0.5) * 2;
              pR = locR * (1 - u) + pal.bandLightRgb[0] * u;
              pG = locG * (1 - u) + pal.bandLightRgb[1] * u;
              pB = locB * (1 - u) + pal.bandLightRgb[2] * u;
            }
          } else {
            const u = 0.4 + 0.6 * bandWave;
            pR = pal.bandLightRgb[0] * (1 - u) + pal.cloudRgb[0] * u;
            pG = pal.bandLightRgb[1] * (1 - u) + pal.cloudRgb[1] * u;
            pB = pal.bandLightRgb[2] * (1 - u) + pal.cloudRgb[2] * u;
          }

          if (ovalWeight > 0.04) {
            let sR = stormColors.coreRgb[0], sG = stormColors.coreRgb[1], sB = stormColors.coreRgb[2];
            if (globalStormCode >= 0.30 && globalStormCode < 0.50) {
              const scMix = 0.35 + 0.65 * spiralArms;
              sR = sR * (1 - scMix) + stormColors.supercellRgb[0] * scMix;
              sG = sG * (1 - scMix) + stormColors.supercellRgb[1] * scMix;
              sB = sB * (1 - scMix) + stormColors.supercellRgb[2] * scMix;
            } else {
              const cMix = Math.min(1, collarWeight * 0.72 + (1 - coreWeight) * 0.35 * spiralArms);
              sR = sR * (1 - cMix) + stormColors.collarRgb[0] * cMix;
              sG = sG * (1 - cMix) + stormColors.collarRgb[1] * cMix;
              sB = sB * (1 - cMix) + stormColors.collarRgb[2] * cMix;
            }
            const blendStorm = Math.min(0.92, ovalWeight * (isMajorStormTile ? 0.92 : 0.76));
            pR = pR * (1 - blendStorm) + sR * blendStorm;
            pG = pG * (1 - blendStorm) + sG * blendStorm;
            pB = pB * (1 - blendStorm) + sB * blendStorm;
          }

          const alt = deck.yBase + (hash2(gx, gz, tileSeed + 991 + dIdx * 43) - 0.5) * 0.07 + bandWave * 0.04 + ovalWeight * (deck.deckType === 2 ? 0.13 : 0.07);
          cloudPuffs.push({
            x: cx, y: alt, z: cz,
            rx: (0.14 + dens * 0.13) * (deck.deckType === 1 ? 1.35 : 1.18),
            ry: 0.055 + dens * (deck.deckType === 2 ? 0.068 : 0.052),
            density: Math.min(0.92, 0.38 + dens * 0.52),
            isStormAnvil: ovalWeight > 0.22 || dens > 0.72,
            hasLightning: deck.deckType >= 1 && ovalWeight > 0.32 && hash2(gx * 3, gz * 3, tileSeed + 1409 + dIdx * 71) > 0.68,
            r: clampByte(pR), g: clampByte(pG), b: clampByte(pB),
            baseR: clampByte(pR * 0.58 + pal.bandDarkRgb[0] * 0.22),
            baseG: clampByte(pG * 0.58 + pal.bandDarkRgb[1] * 0.22),
            baseB: clampByte(pB * 0.62 + pal.bandDarkRgb[2] * 0.22),
          });
        }
      }
    }
  } else if (surfaceModel.cloudOpacity > 0.015 && effCloudCover > 0.04) {
    const pal = surfaceModel.atmospherePalette;
    const gridN = 11;
    for (let gx = -gridN; gx <= gridN; gx++) {
      for (let gz = -gridN; gz <= gridN; gz++) {
        const cx = (gx / gridN) * 0.95 + (hash2(gx + 50, gz + 50, tileSeed + 901) - 0.5) * 0.09;
        const cz = (gz / gridN) * 0.95 + (hash2(gx + 80, gz + 80, tileSeed + 947) - 0.5) * 0.09;
        if (Math.hypot(cx, cz) > 1.0) continue;
        const dens = sampleCloudDensityAt(cx, cz);
        if (dens > 0.16) {
          const isStormAnvil = dens > 0.68 && activeTile.cloudCover > 0.55;
          cloudPuffs.push({
            x: cx,
            y: 0.34 + (hash2(gx, gz, tileSeed + 991) - 0.5) * 0.04 + (isStormAnvil ? 0.04 : 0),
            z: cz,
            rx: 0.11 + dens * 0.09,
            ry: 0.048 + dens * (isStormAnvil ? 0.048 : 0.032),
            density: Math.min(0.86, dens * (0.5 + surfaceModel.cloudOpacity * 0.58)),
            isStormAnvil,
            r: pal.cloudRgb[0], g: pal.cloudRgb[1], b: pal.cloudRgb[2],
            baseR: clampByte(pal.cloudRgb[0] * 0.68),
            baseG: clampByte(pal.cloudRgb[1] * 0.70),
            baseB: clampByte(pal.cloudRgb[2] * 0.76),
          });
        }
      }
    }
  }

  const trees = generateTileTreeInstances({
    tile: activeTile,
    surfaceModel,
    ecosystem,
    tileSeed,
    corners,
    sampleHeight: sampleHeightOnly,
  });

  const result: TileTerrainMeshData = {
    sides,
    corners,
    tileSeed,
    effCloudCover,
    positions,
    normals,
    uvs,
    indices,
    perimeterPositions,
    texRes,
    albedoRgba,
    materialRgba,
    trees,
    cloudPuffs,
  };

  if (tileDataCache.size >= MAX_CACHE) {
    const oldest = tileDataCache.keys().next().value;
    if (oldest) tileDataCache.delete(oldest);
  }
  tileDataCache.set(cacheKey, result);
  return result;
}
