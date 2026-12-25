/**
 * 3D Hexagonal/Pentagonal Goldberg Tile Height & Mesh Geometry Builder.
 */

import { PlanetarySurfaceModel } from '../surfaceGenMath';
import {
  GoldbergPlanetaryTile,
  createNeighborAwareTileEvaluator,
  type NeighborTileDirectionEntry,
} from '../goldbergTileGrid';
import { fbm2D, hash2, ridgedFbm2D } from '../terrainNoise';
import type { LocalTri, LocalVertex } from '../tileTerrainRasterizer';
import type { TileNeighborEntry } from './tileTerrainTypes';

export interface TileHeightSample {
  hLocal: number;
  craterRimTint: number;
  craterBowlTint: number;
  oceanWeight: number;
  lavaWeight: number;
  fissureWeight: number;
  baseFbm: number;
  ridge: number;
  biomeMix: number;
}

export interface TileGeometryContext {
  sides: number;
  rings: number;
  tileSeed: number;
  corners: [number, number][];
  neighborEntries: NeighborTileDirectionEntry[];
  bId1: number;
  bId2: number | null;
  hasSecondaryBiome: boolean;
  isPureOceanTile: boolean;
  hasAlgalSeaBiome: boolean;
  effCraterIntensity: number;
  effCloudCover: number;
  vertices: LocalVertex[];
  triangles: LocalTri[];
  perimeterIndices: { vIdx: number; wedgeIdx: number }[];
  sampleHeightOnly: (px: number, pz: number) => TileHeightSample;
  sampleCloudDensityAt: (px: number, pz: number) => number;
}

export function buildTileTerrainGeometry(params: {
  surfaceModel: PlanetarySurfaceModel;
  activeTile: GoldbergPlanetaryTile;
  neighborTiles: TileNeighborEntry[];
  pBarAtmo: number;
  hasAtmosphere: boolean;
}): TileGeometryContext {
  const { surfaceModel, activeTile, neighborTiles, pBarAtmo, hasAtmosphere } = params;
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

  const neighborEntries: NeighborTileDirectionEntry[] = neighborTiles.slice(0, sides).map((nb, s) => {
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
    !surfaceModel.isNoSurface && surfaceModel.floraPalette.hasAnyLife && (bId1 === 23 || bId2 === 23);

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
      craters.push({ cx: spot.x, cz: spot.z, rad, depth: rad * (0.44 + hash2(h, 14, tileSeed) * 0.22), hasCentralPeak: rad > 0.155 });
    }
    const secondaryCount = Math.min(26, Math.max(4, Math.round(effCraterIntensity * 26)));
    for (let c = 0; c < secondaryCount; c++) {
      const angle = hash2(c, 1, tileSeed) * Math.PI * 2;
      const dist = Math.sqrt(hash2(c, 2, tileSeed)) * 0.88;
      const rad = 0.045 + Math.pow(hash2(c, 3, tileSeed), 1.35) * 0.145;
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

  const sampleHeightOnly = (px: number, pz: number): TileHeightSample => {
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
    let hLocal = h1;
    if (hasSecondaryBiome && bId2 !== null) {
      const h2 = evalSingleBiomeHeight(bId2, px, pz, wx, wz, baseFbm, ridge, fine, localMacroH);
      hLocal = h1 * (1 - biomeMix) + h2 * biomeMix;
    }

    const oceanWeightAtPoint = (isBiomeOcean(bId1) ? 1 - biomeMix : 0) + (bId2 !== null && isBiomeOcean(bId2) ? biomeMix : 0);
    const oceanWeight = !surfaceModel.isNoSurface && anyOceanBiome ? Math.max(0, Math.min(1, (oceanWeightAtPoint - 0.35) / 0.2)) : 0;
    if (oceanWeight < 0.5) hLocal = Math.max(0.025, hLocal + borderReliefBoost * (0.35 + 0.65 * ridge));

    let craterRimTint = 0, craterBowlTint = 0;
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
            const cone = Math.pow(Math.max(0, 1.0 - (uv - 0.20) / 1.35), 1.65);
            hLocal += vc.height * cone;
            const lavaAng = Math.atan2(pz - vc.vz, px - vc.vx);
            const flowChannel = Math.sin(lavaAng * 4 + dv * 14 + baseFbm * 5);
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
        px * preferredFissureStrike.cosA + pz * preferredFissureStrike.sinA + (fbm2D(px * 3.6, pz * 3.6, tileSeed + 211, 3) - 0.5) * 0.32
      );
      if (fissureCurve < 0.062) {
        hLocal -= (1.0 - fissureCurve / 0.062) * 0.13;
        if (fissureCurve < 0.032) fissureWeight = Math.min(1, (0.032 - fissureCurve) / 0.012);
      }
    }

    return { hLocal, craterRimTint, craterBowlTint, oceanWeight, lavaWeight, fissureWeight, baseFbm, ridge, biomeMix };
  };

  const vertices: LocalVertex[] = [];
  const buildVertex = (px: number, pz: number, edgeFrac: number): LocalVertex => {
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
    const finalY = rawY * smoothTaper;

    const nx = hasSeaHere ? 0 : (-(hxPos - hxNeg) / (2.0 * eps)) * smoothTaper;
    const ny = 1.0;
    const nz = hasSeaHere ? 0 : (-(hzPos - hzNeg) / (2.0 * eps)) * smoothTaper;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    return { x: px, z: pz, y: finalY, nx: nx / nLen, ny: ny / nLen, nz: nz / nLen };
  };

  vertices.push(buildVertex(0, 0, 0));
  const ringOffsets: number[] = [0];
  for (let r = 1; r <= rings; r++) {
    ringOffsets.push(vertices.length);
    const edgeFrac = r / rings;
    for (let s = 0; s < sides; s++) {
      const cA = corners[s];
      const cB = corners[(s + 1) % sides];
      for (let k = 0; k < r; k++) {
        const t = k / r;
        vertices.push(buildVertex((cA[0] * (1 - t) + cB[0] * t) * edgeFrac, (cA[1] * (1 - t) + cB[1] * t) * edgeFrac, edgeFrac));
      }
    }
  }

  const ringVertIdx = (r: number, s: number, k: number): number => {
    if (r === 0) return 0;
    const totalInRing = sides * r;
    return ringOffsets[r] + ((s * r + k + totalInRing) % totalInRing);
  };

  const triangles: LocalTri[] = [];
  for (let r = 1; r <= rings; r++) {
    for (let s = 0; s < sides; s++) {
      for (let k = 0; k < r; k++) {
        const vInner = r === 1 ? 0 : ringVertIdx(r - 1, s, k);
        const vOuterA = ringVertIdx(r, s, k);
        const vOuterB = ringVertIdx(r, s, k + 1);
        triangles.push({ v0: vInner, v1: vOuterA, v2: vOuterB });
        if (k + 1 < r) {
          triangles.push({ v0: vInner, v1: vOuterB, v2: ringVertIdx(r - 1, s, k + 1) });
        }
      }
    }
  }

  const vCount = vertices.length;
  const accNx = new Float32Array(vCount);
  const accNy = new Float32Array(vCount);
  const accNz = new Float32Array(vCount);
  for (let i = 0; i < vCount; i++) {
    accNx[i] = vertices[i].nx * 2.0; accNy[i] = vertices[i].ny * 2.0; accNz[i] = vertices[i].nz * 2.0;
  }
  for (let i = 0; i < triangles.length; i++) {
    const { v0, v1, v2 } = triangles[i];
    const n0 = vertices[v0], n1 = vertices[v1], n2 = vertices[v2];
    const avgX = (n0.nx + n1.nx + n2.nx) / 3.0;
    const avgY = (n0.ny + n1.ny + n2.ny) / 3.0;
    const avgZ = (n0.nz + n1.nz + n2.nz) / 3.0;
    accNx[v0] += avgX; accNy[v0] += avgY; accNz[v0] += avgZ;
    accNx[v1] += avgX; accNy[v1] += avgY; accNz[v1] += avgZ;
    accNx[v2] += avgX; accNy[v2] += avgY; accNz[v2] += avgZ;
  }
  for (let i = 0; i < vCount; i++) {
    const inv = 1.0 / (Math.hypot(accNx[i], accNy[i], accNz[i]) || 1);
    vertices[i].nx = accNx[i] * inv; vertices[i].ny = accNy[i] * inv; vertices[i].nz = accNz[i] * inv;
  }

  const perimeterIndices: { vIdx: number; wedgeIdx: number }[] = [];
  for (let s = 0; s < sides; s++) {
    for (let k = 0; k < rings; k++) {
      perimeterIndices.push({ vIdx: ringVertIdx(rings, s, k), wedgeIdx: s });
    }
  }

  return {
    sides, rings, tileSeed, corners, neighborEntries, bId1, bId2,
    hasSecondaryBiome, isPureOceanTile, hasAlgalSeaBiome, effCraterIntensity, effCloudCover,
    vertices, triangles, perimeterIndices, sampleHeightOnly, sampleCloudDensityAt,
  };
}
