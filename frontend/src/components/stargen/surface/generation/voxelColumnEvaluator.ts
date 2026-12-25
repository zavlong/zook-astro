/**
 * Zook Astro — Pure Worker-Safe Voxel World Column & Landform Evaluator
 */

import { PlanetarySurfaceModel, isLavaOceanBiomeId } from '../data/surfaceModelData';
import { PixelBiomePlanetContext, samplePixelBiomeAtLatLon } from '../pixelBiomeBackup';
import { fbm2D, ridgedFbm2D, hash2 } from '../terrainNoise';

export function hash3i(x: number, y: number, z: number, seed: number): number {
  let h =
    Math.imul(x, 374761393) +
    Math.imul(y, 668265263) +
    Math.imul(z, 2147483647) +
    Math.imul(seed, 1274126177);
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export function sampleGridBilinear(grid: Float32Array, latDeg: number, lonDeg: number): number {
  const normLon = (((lonDeg + 180) % 360) + 360) % 360;
  const normLat = Math.max(0, Math.min(179.99, 90 - latDeg));
  const x0 = Math.floor(normLon) % 360;
  const x1 = (x0 + 1) % 360;
  const y0 = Math.floor(normLat);
  const y1 = Math.min(179, y0 + 1);
  const fx = normLon - Math.floor(normLon);
  const fy = normLat - y0;

  const h00 = grid[y0 * 360 + x0] ?? 0;
  const h10 = grid[y0 * 360 + x1] ?? 0;
  const h01 = grid[y1 * 360 + x0] ?? 0;
  const h11 = grid[y1 * 360 + x1] ?? 0;

  return h00 + (h10 - h00) * fx + (h01 - h00 + (h11 - h10 - h01 + h00) * fx) * fy;
}

export function hexToRgb01(hex: string): [number, number, number] {
  const clean = (hex || '#808080').replace('#', '');
  const n = parseInt(clean, 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  const u = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}

export interface WorldLandforms {
  craters: Array<{ lon: number; lat: number; radDeg: number; depth: number; hasCentralPeak: boolean }>;
  volcanoes: Array<{ lon: number; lat: number; radDeg: number; height: number }>;
  fissures: Array<{ lon: number; lat: number; cosA: number; sinA: number; halfLenDeg: number }>;
}

export function gatherWorldSpaceLandforms(
  surfaceModel: PlanetarySurfaceModel,
  minLat: number,
  maxLat: number,
  minLon: number,
  maxLon: number,
  effCraterIntensity: number,
  hasVolcanoes: boolean,
  hasFissures: boolean
): WorldLandforms {
  const seed = surfaceModel.seed;
  const craters: WorldLandforms['craters'] = [];
  const volcanoes: WorldLandforms['volcanoes'] = [];
  const fissures: WorldLandforms['fissures'] = [];

  if (effCraterIntensity > 0.04) {
    const heroCell = 0.9;
    const lat0 = Math.floor((minLat - 0.6) / heroCell);
    const lat1 = Math.ceil((maxLat + 0.6) / heroCell);
    const lon0 = Math.floor((minLon - 0.6) / heroCell);
    const lon1 = Math.ceil((maxLon + 0.6) / heroCell);

    for (let cy = lat0; cy <= lat1; cy++) {
      for (let cx = lon0; cx <= lon1; cx++) {
        const wLon = cx * heroCell + hash2(cx, cy, seed + 11) * heroCell;
        const wLat = cy * heroCell + hash2(cx, cy, seed + 23) * heroCell;
        if (wLat < -86 || wLat > 86) continue;
        if (hash2(cx, cy, seed + 37) < effCraterIntensity * 0.85) {
          const radDeg = 0.14 + hash2(cx, cy, seed + 41) * 0.22;
          craters.push({
            lon: wLon,
            lat: wLat,
            radDeg,
            depth: 0.16 + hash2(cx, cy, seed + 53) * 0.14,
            hasCentralPeak: radDeg > 0.24,
          });
        }
      }
    }

    const secCell = 0.35;
    const sLat0 = Math.floor((minLat - 0.3) / secCell);
    const sLat1 = Math.ceil((maxLat + 0.3) / secCell);
    const sLon0 = Math.floor((minLon - 0.3) / secCell);
    const sLon1 = Math.ceil((maxLon + 0.3) / secCell);
    for (let cy = sLat0; cy <= sLat1; cy++) {
      for (let cx = sLon0; cx <= sLon1; cx++) {
        if (hash2(cx, cy, seed + 101) < effCraterIntensity * 0.55) {
          const wLon = cx * secCell + hash2(cx, cy, seed + 107) * secCell;
          const wLat = cy * secCell + hash2(cx, cy, seed + 113) * secCell;
          if (wLat < -88 || wLat > 88) continue;
          craters.push({
            lon: wLon,
            lat: wLat,
            radDeg: 0.045 + hash2(cx, cy, seed + 127) * 0.075,
            depth: 0.08 + hash2(cx, cy, seed + 131) * 0.08,
            hasCentralPeak: false,
          });
        }
      }
    }
  }

  if (hasVolcanoes) {
    const vCell = 1.1;
    const lat0 = Math.floor((minLat - 0.6) / vCell);
    const lat1 = Math.ceil((maxLat + 0.6) / vCell);
    const lon0 = Math.floor((minLon - 0.6) / vCell);
    const lon1 = Math.ceil((maxLon + 0.6) / vCell);
    for (let cy = lat0; cy <= lat1; cy++) {
      for (let cx = lon0; cx <= lon1; cx++) {
        if (hash2(cx, cy, seed + 211) < 0.72) {
          volcanoes.push({
            lon: cx * vCell + hash2(cx, cy, seed + 223) * vCell,
            lat: cy * vCell + hash2(cx, cy, seed + 227) * vCell,
            radDeg: 0.18 + hash2(cx, cy, seed + 233) * 0.2,
            height: 0.28 + hash2(cx, cy, seed + 241) * 0.18,
          });
        }
      }
    }
  }

  if (hasFissures) {
    const fCell = 1.2;
    const lat0 = Math.floor((minLat - 0.8) / fCell);
    const lat1 = Math.ceil((maxLat + 0.8) / fCell);
    const lon0 = Math.floor((minLon - 0.8) / fCell);
    const lon1 = Math.ceil((maxLon + 0.8) / fCell);
    for (let cy = lat0; cy <= lat1; cy++) {
      for (let cx = lon0; cx <= lon1; cx++) {
        if (hash2(cx, cy, seed + 307) < 0.65) {
          const ang = hash2(cx, cy, seed + 317) * Math.PI;
          fissures.push({
            lon: cx * fCell + hash2(cx, cy, seed + 311) * fCell,
            lat: cy * fCell + hash2(cx, cy, seed + 313) * fCell,
            cosA: Math.cos(ang),
            sinA: Math.sin(ang),
            halfLenDeg: 0.45 + hash2(cx, cy, seed + 331) * 0.45,
          });
        }
      }
    }
  }

  return { craters, volcanoes, fissures };
}

function evalBiomeHeightContribution(
  bId: number,
  isOcean: boolean,
  macroH: number,
  baseFbm: number,
  ridge: number,
  fine: number,
  lon: number,
  seaLevelNormalized: number,
  oceanDepthScale = 1.0
): number {
  let h = macroH * 0.62 + baseFbm * 0.24 + fine * 0.08;
  if (bId === 12 || bId === 13) {
    h += ridge * 0.34 + 0.12;
  } else if (bId === 11) {
    const stepped = Math.round((baseFbm * 0.7 + macroH * 0.3) * 5) / 5;
    h = h * 0.45 + stepped * 0.55 + 0.07;
  } else if (bId === 10) {
    h += Math.sin(lon * 2.6 + baseFbm * 5.0) * 0.045;
  } else if (isOcean || isLavaOceanBiomeId(bId)) {
    const trenchDepth =
      bId === 0 || bId === 24 ? 0.52 : bId === 1 || bId === 25 ? 0.34 : bId === 23 ? 0.14 : 0.12;
    const abyssalFloor = seaLevelNormalized - (trenchDepth * oceanDepthScale + (1 - macroH) * 0.18 * oceanDepthScale);
    h = Math.min(h, Math.max(0.02, abyssalFloor));
  }
  return h;
}

export function evaluateWorldColumn(
  lat: number,
  lon: number,
  surfaceModel: PlanetarySurfaceModel,
  pixelBuffer: { width: number; height: number; pixels: Uint8ClampedArray },
  planetCtx: PixelBiomePlanetContext,
  landforms: WorldLandforms,
  lodLevel = 0,
  oceanDepthScale = 1.0
) {
  const seed = surfaceModel.seed;
  const macroH = sampleGridBilinear(surfaceModel.hypsometry, lat, lon);

  const warpLon = (fbm2D(lon * 2.2 + 17, lat * 2.2 + 31, seed + 601, 3) - 0.5) * 0.45;
  const warpLat = (fbm2D(lon * 2.2 + 53, lat * 2.2 + 71, seed + 619, 3) - 0.5) * 0.45;
  const wLon = lon + warpLon;
  const wLat = Math.max(-89.9, Math.min(89.9, lat + warpLat));

  const decoded = samplePixelBiomeAtLatLon(wLat, wLon, pixelBuffer, planetCtx, true);

  const baseFbm = fbm2D(lon * 3.8, lat * 3.8, seed, 5);
  const ridge = ridgedFbm2D(lon * 4.5, lat * 4.5, seed + 79, 4);
  const fine = fbm2D(lon * 16.0, lat * 16.0, seed + 151, 3) - 0.5;
  const lodMicro =
    lodLevel >= 1
      ? (fbm2D(lon * 44.0, lat * 44.0, seed + 353, 3) - 0.5) * (lodLevel === 2 ? 0.09 : 0.05) +
        (lodLevel === 2 ? (ridgedFbm2D(lon * 62.0, lat * 62.0, seed + 419, 2) - 0.5) * 0.06 : 0)
      : 0;

  const normLon = (((wLon + 180) % 360) + 360) % 360;
  const normLat = Math.max(0, Math.min(179.99, 90 - wLat));
  const ix0 = Math.floor(normLon) % 360;
  const iy0 = Math.floor(normLat);
  const fxRaw = normLon - Math.floor(normLon);
  const fyRaw = normLat - iy0;
  const fx = fxRaw * fxRaw * (3 - 2 * fxRaw);
  const fy = fyRaw * fyRaw * (3 - 2 * fyRaw);

  const lon0 = ix0 - 180 + 0.5;
  const lon1 = ((ix0 + 1) % 360) - 180 + 0.5;
  const lat0 = 90 - (iy0 + 0.5);
  const lat1 = 90 - (Math.min(179, iy0 + 1) + 0.5);

  const s00 = samplePixelBiomeAtLatLon(lat0, lon0, pixelBuffer, planetCtx, true);
  const s10 = samplePixelBiomeAtLatLon(lat0, lon1, pixelBuffer, planetCtx, true);
  const s01 = samplePixelBiomeAtLatLon(lat1, lon0, pixelBuffer, planetCtx, true);
  const s11 = samplePixelBiomeAtLatLon(lat1, lon1, pixelBuffer, planetCtx, true);

  const h00 = evalBiomeHeightContribution(s00.biomeId, s00.isOcean, macroH, baseFbm, ridge, fine, lon, surfaceModel.seaLevelNormalized, oceanDepthScale);
  const h10 = evalBiomeHeightContribution(s10.biomeId, s10.isOcean, macroH, baseFbm, ridge, fine, lon, surfaceModel.seaLevelNormalized, oceanDepthScale);
  const h01 = evalBiomeHeightContribution(s01.biomeId, s01.isOcean, macroH, baseFbm, ridge, fine, lon, surfaceModel.seaLevelNormalized, oceanDepthScale);
  const h11 = evalBiomeHeightContribution(s11.biomeId, s11.isOcean, macroH, baseFbm, ridge, fine, lon, surfaceModel.seaLevelNormalized, oceanDepthScale);

  const hTop = h00 + (h10 - h00) * fx;
  const hBot = h01 + (h11 - h01) * fx;
  let hNorm = hTop + (hBot - hTop) * fy + lodMicro;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;
  const blendedRgb: [number, number, number] = [
    Math.round(s00.pixelRgb[0] * w00 + s10.pixelRgb[0] * w10 + s01.pixelRgb[0] * w01 + s11.pixelRgb[0] * w11),
    Math.round(s00.pixelRgb[1] * w00 + s10.pixelRgb[1] * w10 + s01.pixelRgb[1] * w01 + s11.pixelRgb[1] * w11),
    Math.round(s00.pixelRgb[2] * w00 + s10.pixelRgb[2] * w10 + s01.pixelRgb[2] * w01 + s11.pixelRgb[2] * w11),
  ];

  let craterRimTint = 0;
  let craterBowlTint = 0;
  if (!decoded.isOcean) {
    for (let c = 0; c < landforms.craters.length; c++) {
      const cr = landforms.craters[c];
      const d = Math.hypot(lon - cr.lon, lat - cr.lat);
      if (d < cr.radDeg * 1.5) {
        const u = d / cr.radDeg;
        if (u < 0.82) {
          const bowl = 1.0 - (u / 0.82) * (u / 0.82);
          hNorm -= cr.depth * 1.15 * bowl;
          craterBowlTint = Math.max(craterBowlTint, bowl);
          if (cr.hasCentralPeak && u < 0.28) {
            const pk = 1.0 - (u / 0.28) * (u / 0.28);
            hNorm += cr.depth * 0.62 * pk;
            craterRimTint = Math.max(craterRimTint, pk * 0.65);
          }
        } else if (u < 1.48) {
          const rim = Math.sin(((u - 0.82) / 0.66) * Math.PI);
          hNorm += cr.depth * 0.44 * rim;
          craterRimTint = Math.max(craterRimTint, rim);
        }
      }
    }
  }

  let lavaWeight = 0;
  for (let v = 0; v < landforms.volcanoes.length; v++) {
    const vc = landforms.volcanoes[v];
    const dv = Math.hypot(lon - vc.lon, lat - vc.lat);
    if (dv < vc.radDeg * 1.55) {
      const uv = dv / vc.radDeg;
      if (uv < 0.2) {
        const pit = 1.0 - (uv / 0.2) * (uv / 0.2);
        hNorm += vc.height * 0.72 - pit * (vc.height * 0.36);
        if (uv < 0.16) lavaWeight = Math.max(lavaWeight, Math.min(1, (0.16 - uv) / 0.04));
      } else {
        const cone = Math.pow(Math.max(0, 1.0 - (uv - 0.2) / 1.35), 1.65);
        hNorm += vc.height * cone;
        const ang = Math.atan2(lat - vc.lat, lon - vc.lon);
        const ch = Math.sin(ang * 4 + dv * 2.2 + baseFbm * 5);
        if (ch > 0.74 && uv < 1.15) {
          lavaWeight = Math.max(lavaWeight, (ch - 0.74) / 0.26);
        }
      }
    }
  }

  let fissureWeight = 0;
  for (let f = 0; f < landforms.fissures.length; f++) {
    const fs = landforms.fissures[f];
    const dx = lon - fs.lon;
    const dz = lat - fs.lat;
    const along = Math.abs(dx * fs.sinA - dz * fs.cosA);
    if (along > fs.halfLenDeg) continue;
    const perp = Math.abs(dx * fs.cosA + dz * fs.sinA + (fbm2D(lon * 5.5, lat * 5.5, seed + 211, 3) - 0.5) * 0.22);
    if (perp < 0.085) {
      const endTaper = 1 - along / fs.halfLenDeg;
      const cleft = (1.0 - perp / 0.085) * endTaper;
      hNorm -= cleft * 0.22;
      if (perp < 0.042) {
        fissureWeight = Math.max(fissureWeight, Math.min(1, (0.042 - perp) / 0.018) * endTaper);
      }
    }
  }

  const hUnclipped = hNorm > 1.25 ? 1.25 + (hNorm - 1.25) * 0.45 : hNorm;
  return {
    hClamped: Math.max(0.02, Math.min(1.65, hUnclipped)),
    decoded: { ...decoded, pixelRgb: blendedRgb },
    craterRimTint,
    craterBowlTint,
    lavaWeight,
    fissureWeight,
  };
}
