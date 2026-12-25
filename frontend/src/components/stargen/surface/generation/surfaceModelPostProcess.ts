/**
 * Post-processing passes for planetary surface synthesis:
 * 2-pass cellular majority-vote biome smoothing, 3-pass Gaussian RGB feathering,
 * and sky companion angular diameter computation.
 */

import type { PlanetarySurfaceModel } from '../data/surfaceModelData';
import { isLavaOceanBiomeId, isWaterOceanBiomeId } from '../data/surfaceModelData';
import { resolveSolidBiomeColorHex } from './surfaceMapLayerColors';
import { sphericalFbm } from './surfaceMathUtils';
import type { SurfaceModelBuildContext } from './surfaceModelContext';

export function runBiomeSmoothingAndColorFeathering(ctx: SurfaceModelBuildContext): void {
  const {
    width,
    height,
    iconFastMode,
    isNoSurface,
    seed,
    hypsometry,
    temperatureGrid,
    biomeGrid,
    volcanoGrid,
    blendedLandRgb,
    floraPalette,
    compositionPalette,
  } = ctx;

  // 2-Pass Cellular Majority-Vote Smoothing Filter over land biomes
  if (!isNoSurface && !iconFastMode) {
    const tempBiomes = new Uint8Array(width * height);
    const counts = new Uint8Array(25);
    for (let pass = 0; pass < 2; pass++) {
      tempBiomes.set(biomeGrid);
      for (let y = 0; y < height; y++) {
        const yUp = Math.max(0, y - 1);
        const yDown = Math.min(height - 1, y + 1);
        for (let x = 0; x < width; x++) {
          const idx = y * width + x;
          const bCenter = tempBiomes[idx];
          if (
            bCenter <= 2 ||
            bCenter === 23 ||
            bCenter === 15 ||
            bCenter === 21 ||
            bCenter === 22 ||
            volcanoGrid[idx] > 0.35
          ) {
            continue;
          }
          counts.fill(0);
          let sameCount = 0;
          let bestBiome = bCenter;
          let bestCount = 0;
          for (let ny = yUp; ny <= yDown; ny++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = (x + dx + width) % width;
              const nb = tempBiomes[ny * width + nx];
              if (isWaterOceanBiomeId(nb) || isLavaOceanBiomeId(nb) || nb === 21 || nb === 22) continue;
              const weight = dx === 0 && ny === y ? 2 : 1;
              counts[nb] += weight;
              if (nb === bCenter && !(dx === 0 && ny === y)) sameCount++;
              if (counts[nb] > bestCount) {
                bestCount = counts[nb];
                bestBiome = nb;
              }
            }
          }
          if (sameCount < 3 && bestBiome !== bCenter) {
            biomeGrid[idx] = bestBiome;
          }
        }
      }
    }
  }

  // Smoothly blended land surface RGB via spherical Gaussian feathering
  const rawRgb = new Float32Array(width * height * 3);
  const pingRgb = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const lat = 90 - y;
    for (let x = 0; x < width; x++) {
      const lon = x - 180;
      const i = y * width + x;
      const bId = biomeGrid[i];
      const Tlocal = temperatureGrid[i];
      const h = hypsometry[i];
      if (bId === 15 && volcanoGrid[i] <= 1.1) {
        const meltHeat = Math.max(0, Math.min(1, (Tlocal - 800) / 420 + (1 - h) * 0.25));
        if (meltHeat < 0.45) {
          const t = meltHeat / 0.45;
          rawRgb[i * 3] = 215 + (248 - 215) * t;
          rawRgb[i * 3 + 1] = 78 + (138 - 78) * t;
          rawRgb[i * 3 + 2] = 8 + (14 - 8) * t;
        } else {
          const t = (meltHeat - 0.45) / 0.55;
          rawRgb[i * 3] = 248 + (255 - 248) * t;
          rawRgb[i * 3 + 1] = 138 + (214 - 138) * t;
          rawRgb[i * 3 + 2] = 14 + (46 - 14) * t;
        }
      } else {
        const hex = resolveSolidBiomeColorHex(bId, floraPalette, compositionPalette);
        const baseR = parseInt(hex.slice(1, 3), 16);
        const baseG = parseInt(hex.slice(3, 5), 16);
        const baseB = parseInt(hex.slice(5, 7), 16);
        if (iconFastMode) {
          rawRgb[i * 3] = baseR;
          rawRgb[i * 3 + 1] = baseG;
          rawRgb[i * 3 + 2] = baseB;
        } else {
          const regTint = sphericalFbm(lat * 2.1, lon * 2.1, seed + 947, 3) - 0.5;
          const fineTint = sphericalFbm(lat * 5.2, lon * 5.2, seed + 1319, 2) - 0.5;
          const isIceBiome = bId === 8 || bId === 13 || bId === 18 || bId === 21;
          const varMult = isIceBiome ? 0.55 : 1.0;
          const lScale = 1.0 + (regTint * 0.085 + fineTint * 0.045) * varMult;
          const warmShift = (regTint * 5.5 - fineTint * 3.0) * varMult;
          rawRgb[i * 3] = Math.max(0, Math.min(255, baseR * lScale + warmShift));
          rawRgb[i * 3 + 1] = Math.max(0, Math.min(255, baseG * lScale + warmShift * 0.2));
          rawRgb[i * 3 + 2] = Math.max(0, Math.min(255, baseB * lScale - warmShift * 0.75));
        }
      }
    }
  }

  const blurPasses = iconFastMode ? 1 : 3;
  for (let pass = 0; pass < blurPasses; pass++) {
    const src = pass % 2 === 0 ? rawRgb : pingRgb;
    const dst = pass % 2 === 0 ? pingRgb : rawRgb;
    for (let y = 0; y < height; y++) {
      const yUp = Math.max(0, y - 1);
      const yDown = Math.min(height - 1, y + 1);
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const bCenter = biomeGrid[idx];
        const isLiquidCenter =
          !isNoSurface && (isWaterOceanBiomeId(bCenter) || isLavaOceanBiomeId(bCenter));
        if (isLiquidCenter || volcanoGrid[idx] > 1.1) {
          dst[idx * 3] = src[idx * 3];
          dst[idx * 3 + 1] = src[idx * 3 + 1];
          dst[idx * 3 + 2] = src[idx * 3 + 2];
          continue;
        }
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let sumW = 0;
        for (let ny = yUp; ny <= yDown; ny++) {
          const dy = ny - y;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = (x + dx + width) % width;
            const nIdx = ny * width + nx;
            const nBiome = biomeGrid[nIdx];
            const isLiquidNeighbor =
              !isNoSurface && (nBiome <= 2 || nBiome === 23 || isLavaOceanBiomeId(nBiome));
            if (isLiquidNeighbor || volcanoGrid[nIdx] > 1.1) continue;
            const w = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
            sumR += src[nIdx * 3] * w;
            sumG += src[nIdx * 3 + 1] * w;
            sumB += src[nIdx * 3 + 2] * w;
            sumW += w;
          }
        }
        if (sumW > 0) {
          dst[idx * 3] = sumR / sumW;
          dst[idx * 3 + 1] = sumG / sumW;
          dst[idx * 3 + 2] = sumB / sumW;
        } else {
          dst[idx * 3] = src[idx * 3];
          dst[idx * 3 + 1] = src[idx * 3 + 1];
          dst[idx * 3 + 2] = src[idx * 3 + 2];
        }
      }
    }
  }

  for (let i = 0; i < width * height * 3; i++) {
    blendedLandRgb[i] = Math.max(0, Math.min(255, Math.round(pingRgb[i])));
  }
}

export function buildMoonsInSky(ctx: SurfaceModelBuildContext): PlanetarySurfaceModel['moonsInSky'] {
  const { planet, moon, isMoon } = ctx;
  const planetRadiusKm = (planet.radiusEarth || 1.0) * 6371;
  const resolvePlanetSkyColor = (): string => {
    const cls = (planet.planetClass || '').toLowerCase();
    if (cls.includes('gas giant')) return '#d8b484';
    if (cls.includes('ice giant')) return '#6fc3e8';
    if (cls.includes('lava') || cls.includes('molten')) return '#e86128';
    if ((planet.hydrosphere?.coveragePct ?? 0) > 45) return '#4b86c9';
    if (planet.iceFrac > 0.5) return '#d8ecfa';
    return '#b59c82';
  };

  const moonsInSky: PlanetarySurfaceModel['moonsInSky'] = [];
  if (!isMoon && planet.moons) {
    for (let mIdx = 0; mIdx < planet.moons.length; mIdx++) {
      const m = planet.moons[mIdx];
      const orbitKm = Math.max(m.radiusKm * 1.25, m.a_km || 384400);
      const angDiam = (2 * Math.atan(m.radiusKm / orbitKm) * 180) / Math.PI;
      const mAngle = (mIdx * (Math.PI * 0.65) + 0.3) % (Math.PI * 2);
      moonsInSky.push({
        name: m.name,
        angularDiameterDeg: Math.max(0.22, Math.min(32, +angDiam.toFixed(2))),
        visualColor: m.iceFrac > 0.5 ? '#d0e5f5' : '#9aa3b0',
        altitudeDeg: 16 + ((mIdx * 23) % 52),
        azimuthDeg: ((mAngle * 180) / Math.PI) % 360,
        phase: 0.25 + ((mIdx * 0.3) % 0.7),
      });
    }
  } else if (isMoon && moon) {
    const orbitKm = Math.max(planetRadiusKm * 1.5, moon.a_km || 384400);
    const parentAngDiam = (2 * Math.atan(planetRadiusKm / orbitKm) * 180) / Math.PI;
    moonsInSky.push({
      name: planet.planetClass || 'Parent Planet',
      angularDiameterDeg: Math.max(0.65, Math.min(52, +parentAngDiam.toFixed(2))),
      visualColor: resolvePlanetSkyColor(),
      altitudeDeg: 34,
      azimuthDeg: 215,
      phase: 0.65,
      isParentPlanet: true,
      hasRings: Boolean(planet.ringSystem),
      ringColorHex: '#d6c7b2',
    });

    const siblings = (planet.moons || []).filter((m) => m.name !== moon.name);
    for (let sIdx = 0; sIdx < siblings.length; sIdx++) {
      const sib = siblings[sIdx];
      const sepKm = Math.max(
        sib.radiusKm * 2,
        Math.abs((sib.a_km || 500000) - orbitKm) + planetRadiusKm * 2
      );
      const sibAngDiam = (2 * Math.atan(sib.radiusKm / sepKm) * 180) / Math.PI;
      moonsInSky.push({
        name: sib.name,
        angularDiameterDeg: Math.max(0.18, Math.min(18, +sibAngDiam.toFixed(2))),
        visualColor: sib.iceFrac > 0.5 ? '#d0e5f5' : '#9aa3b0',
        altitudeDeg: 18 + ((sIdx * 19) % 48),
        azimuthDeg: (48 + sIdx * 95) % 360,
        phase: 0.4 + ((sIdx * 0.25) % 0.5),
      });
    }
  }
  return moonsInSky;
}
