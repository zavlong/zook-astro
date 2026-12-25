/**
 * Neighbor-aware spatial terrain & biome transition evaluator for Goldberg tiles.
 */

import type { GoldbergPlanetaryTile } from './goldbergTileGrid';

export function isOceanBiomeId(id: number): boolean {
  return id <= 2 || id === 17 || id === 23;
}

export function formatCombinedTileBiomeName(
  bId1: number,
  name1: string,
  bId2: number | null,
  name2: string | null
): string {
  if (bId2 === null || !name2 || name2 === name1) {
    return name1;
  }
  const ocean1 = isOceanBiomeId(bId1);
  const ocean2 = isOceanBiomeId(bId2);
  if (ocean1 !== ocean2) {
    const landName = ocean1 ? name2 : name1;
    return `${landName} + Coast`;
  }
  return `${name1} + ${name2}`;
}

export function isIceBiomeId(id: number): boolean {
  return id === 8 || id === 13 || id === 18 || id === 21;
}

export function isVolcanicBiomeId(id: number): boolean {
  return id === 14 || id === 15 || id === 22 || id === 24 || id === 25 || id === 26;
}

export function isHighlandBiomeId(id: number): boolean {
  return id === 11 || id === 12 || id === 13;
}

function characteristicBiomeTraits(id: number): { elev: number; moist: number; temp: number } {
  if (id === 0) return { elev: -0.35, moist: 1.0, temp: 0.5 };
  if (id === 1) return { elev: -0.22, moist: 1.0, temp: 0.5 };
  if (id === 2 || id === 17 || id === 23) return { elev: -0.08, moist: 1.0, temp: 0.58 };
  if (id === 3) return { elev: 0.04, moist: 0.85, temp: 0.66 };
  if (id === 4) return { elev: 0.1, moist: 0.48, temp: 0.58 };
  if (id === 5) return { elev: 0.11, moist: 0.72, temp: 0.58 };
  if (id === 6) return { elev: 0.14, moist: 0.58, temp: 0.38 };
  if (id === 7) return { elev: 0.1, moist: 0.4, temp: 0.28 };
  if (id === 8 || id === 21) return { elev: 0.15, moist: 0.4, temp: 0.15 };
  if (id === 9) return { elev: 0.14, moist: 0.22, temp: 0.68 };
  if (id === 10) return { elev: 0.14, moist: 0.08, temp: 0.82 };
  if (id === 11) return { elev: 0.28, moist: 0.2, temp: 0.6 };
  if (id === 12) return { elev: 0.4, moist: 0.35, temp: 0.35 };
  if (id === 13) return { elev: 0.44, moist: 0.45, temp: 0.12 };
  if (id === 14 || id === 16) return { elev: 0.15, moist: 0.08, temp: 0.5 };
  if (id === 15 || id === 22 || id === 24 || id === 25 || id === 26)
    return { elev: id === 24 ? -0.35 : id === 25 ? -0.22 : id === 26 ? -0.08 : 0.28, moist: 0.0, temp: 0.95 };
  if (id === 18) return { elev: 0.08, moist: 0.3, temp: 0.05 };
  return { elev: 0.12, moist: 0.4, temp: 0.5 };
}

export function biomeSimilarityScore(bA: number, bB: number, activePairIsCoast = false): number {
  if (bA === bB) return 1.0;
  if (isOceanBiomeId(bA) && isOceanBiomeId(bB)) return 0.9;
  if (isIceBiomeId(bA) && isIceBiomeId(bB)) return 0.86;
  if (isVolcanicBiomeId(bA) && isVolcanicBiomeId(bB)) return 0.88;
  if (isHighlandBiomeId(bA) && isHighlandBiomeId(bB)) return 0.84;
  if ((bA === 9 || bA === 10) && (bB === 9 || bB === 10)) return 0.82;
  if (bA >= 3 && bA <= 6 && bB >= 3 && bB <= 6) return 0.74;
  if (activePairIsCoast && !isOceanBiomeId(bA) && !isOceanBiomeId(bB)) return 0.8;

  const tA = characteristicBiomeTraits(bA);
  const tB = characteristicBiomeTraits(bB);
  const dElev = Math.abs(tA.elev - tB.elev);
  const dMoist = Math.abs(tA.moist - tB.moist);
  const dTemp = Math.abs(tA.temp - tB.temp);
  return Math.max(0, 0.55 - (dElev * 0.7 + dMoist * 0.35 + dTemp * 0.35));
}

export interface NeighborTileDirectionEntry {
  tile: GoldbergPlanetaryTile;
  dirX: number;
  dirZ: number;
}

export interface TileBorderTerrainContext {
  biomeMix: number;
  localMacroH: number;
  borderReliefBoost: number;
}

export function createNeighborAwareTileEvaluator(
  activeTile: GoldbergPlanetaryTile,
  neighborEntries: NeighborTileDirectionEntry[],
  seaLevelNormalized: number,
  isNoSurface: boolean
): {
  evalBorderContext: (px: number, pz: number, baseFbm: number, ridge: number) => TileBorderTerrainContext;
  pickPreferredFeatureSpot: (
    targetIsSecondary: boolean,
    fallbackAngle: number,
    fallbackDist: number
  ) => { x: number; z: number };
  preferredFissureStrike: { cosA: number; sinA: number };
} {
  const bId1 = activeTile.biomeId;
  const bId2 = activeTile.secondaryBiomeId;
  const hasSecondary = bId2 !== null && bId2 !== bId1 && !isNoSurface;
  const secWeight = Math.max(0.2, Math.min(0.5, activeTile.secondaryBiomeWeight || 0.35));
  const baseMacroH = activeTile.meanHNorm - seaLevelNormalized;

  const nCount = neighborEntries.length;
  const dirX = new Float64Array(nCount);
  const dirZ = new Float64Array(nCount);
  const nbBias = new Float64Array(nCount);
  const nbMacroH = new Float64Array(nCount);
  const nbRelief = new Float64Array(nCount);

  const isCoastPair = hasSecondary && bId2 !== null && isOceanBiomeId(bId1) !== isOceanBiomeId(bId2);
  const traits1 = characteristicBiomeTraits(bId1);
  const traits2 = bId2 !== null ? characteristicBiomeTraits(bId2) : traits1;
  const dCharElev = traits2.elev - traits1.elev;
  const dCharMoist = traits2.moist - traits1.moist;
  const dCharTemp = traits2.temp - traits1.temp;

  let minBias = 1e9;
  let maxBias = -1e9;
  let sumBias = 0;
  let secVecX = Math.cos(activeTile.transitionAngleRad || 0);
  let secVecZ = Math.sin(activeTile.transitionAngleRad || 0);
  let priVecX = -secVecX;
  let priVecZ = -secVecZ;
  let sumSecVecX = 0, sumSecVecZ = 0, sumPriVecX = 0, sumPriVecZ = 0;
  let fracVecX = 0.75, fracVecZ = -0.45;

  for (let s = 0; s < nCount; s++) {
    const entry = neighborEntries[s];
    const nb = entry.tile;
    const len = Math.hypot(entry.dirX, entry.dirZ) || 1;
    const ux = entry.dirX / len;
    const uz = entry.dirZ / len;
    dirX[s] = ux;
    dirZ[s] = uz;

    const nbH = nb.meanHNorm - seaLevelNormalized;
    nbMacroH[s] = nbH;
    nbRelief[s] = isHighlandBiomeId(nb.biomeId) ? 0.08 : isVolcanicBiomeId(nb.biomeId) ? 0.05 : isOceanBiomeId(nb.biomeId) ? -0.05 : 0;

    if (nb.fractureIntensity > 0.18) {
      fracVecX += -uz * nb.fractureIntensity;
      fracVecZ += ux * nb.fractureIntensity;
    }

    if (hasSecondary && bId2 !== null) {
      const nbSecW = nb.secondaryBiomeId !== null ? Math.min(0.45, nb.secondaryBiomeWeight || 0.3) : 0;
      const sim1Primary = biomeSimilarityScore(nb.biomeId, bId1, isCoastPair);
      const sim2Primary = biomeSimilarityScore(nb.biomeId, bId2, isCoastPair);
      const sim1Sec = nb.secondaryBiomeId !== null ? biomeSimilarityScore(nb.secondaryBiomeId, bId1, isCoastPair) : sim1Primary;
      const sim2Sec = nb.secondaryBiomeId !== null ? biomeSimilarityScore(nb.secondaryBiomeId, bId2, isCoastPair) : sim2Primary;

      let sim1 = sim1Primary * (1 - nbSecW) + sim1Sec * nbSecW;
      let sim2 = sim2Primary * (1 - nbSecW) + sim2Sec * nbSecW;

      if (Math.abs(dCharElev) >= 0.08) {
        const elevBonus = Math.max(-0.35, Math.min(0.35, (nb.meanHNorm - activeTile.meanHNorm) * Math.sign(dCharElev) * 2.2));
        sim2 += elevBonus; sim1 -= elevBonus;
      }
      if (Math.abs(dCharMoist) >= 0.12) {
        const moistBonus = Math.max(-0.25, Math.min(0.25, (nb.moisture - activeTile.moisture) * Math.sign(dCharMoist) * 0.9));
        sim2 += moistBonus; sim1 -= moistBonus;
      }
      if (Math.abs(dCharTemp) >= 0.12) {
        const tempBonus = Math.max(-0.25, Math.min(0.25, ((nb.temperatureK - activeTile.temperatureK) / 40) * Math.sign(dCharTemp) * 0.45));
        sim2 += tempBonus; sim1 -= tempBonus;
      }

      const bias = Math.max(-1, Math.min(1, (sim2 - sim1) * 1.4));
      nbBias[s] = bias;
      if (bias < minBias) minBias = bias;
      if (bias > maxBias) maxBias = bias;
      sumBias += bias;

      if (bias > 0) { sumSecVecX += ux * bias; sumSecVecZ += uz * bias; }
      else if (bias < 0) { sumPriVecX += ux * -bias; sumPriVecZ += uz * -bias; }
    } else {
      nbBias[s] = -1;
      minBias = -1;
      maxBias = -1;
    }
  }

  if (Math.hypot(sumSecVecX, sumSecVecZ) > 0.05) {
    const l = Math.hypot(sumSecVecX, sumSecVecZ);
    secVecX = sumSecVecX / l; secVecZ = sumSecVecZ / l;
  }
  if (Math.hypot(sumPriVecX, sumPriVecZ) > 0.05) {
    const l = Math.hypot(sumPriVecX, sumPriVecZ);
    priVecX = sumPriVecX / l; priVecZ = sumPriVecZ / l;
  } else {
    priVecX = -secVecX; priVecZ = -secVecZ;
  }

  const fLen = Math.hypot(fracVecX, fracVecZ) || 1;
  const preferredFissureStrike = { cosA: fracVecX / fLen, sinA: fracVecZ / fLen };
  const meanBias = nCount > 0 ? sumBias / nCount : 0;
  const biasSpan = Math.max(0, maxBias - minBias);

  const evalRawSpatialScore = (px: number, pz: number): number => {
    if (!hasSecondary || nCount === 0) return -1;
    const r = Math.hypot(px, pz);
    if (minBias > 0.22 && biasSpan < 0.35) {
      return (r - 0.56) * 1.4 + (px * secVecX + pz * secVecZ) * 0.22;
    }
    if (maxBias < -0.22 && biasSpan < 0.35) {
      return (0.54 - r) * 1.4 + (px * secVecX + pz * secVecZ) * 0.22;
    }
    if (biasSpan > 0.1) {
      let wSum = 0, weightedBias = 0, maxEdgeDot = -2;
      for (let s = 0; s < nCount; s++) {
        const proj = px * dirX[s] + pz * dirZ[s];
        const w = Math.exp(proj * 3.6);
        wSum += w;
        weightedBias += w * ((nbBias[s] - minBias) / biasSpan);
        if (nbBias[s] > 0.08 && proj > maxEdgeDot) maxEdgeDot = proj;
      }
      const angularScore = wSum > 0 ? weightedBias / wSum : 0.5;
      const radialStrength = 0.38 + 0.82 * Math.min(1.15, r);
      const rimPull = meanBias * 0.28 * (r - 0.52);
      const edgeProximity = maxEdgeDot > -1 ? maxEdgeDot * 0.22 : 0;
      return (angularScore - 0.5) * radialStrength * 1.85 + rimPull + edgeProximity;
    }
    return px * secVecX + pz * secVecZ;
  };

  let calibratedThreshold = 0;
  let calibratedSpan = 0.52;
  if (hasSecondary) {
    const samples: number[] = [];
    for (let gz = -5; gz <= 5; gz++) {
      const sz = gz * 0.17;
      for (let gx = -5; gx <= 5; gx++) {
        const sx = gx * 0.17;
        if (sx * sx + sz * sz <= 0.95) samples.push(evalRawSpatialScore(sx, sz));
      }
    }
    samples.sort((a, b) => a - b);
    if (samples.length > 4) {
      const qIdx = Math.max(0, Math.min(samples.length - 1, Math.round((1.0 - secWeight) * (samples.length - 1))));
      const qLow = samples[Math.max(0, Math.floor(samples.length * 0.18))];
      const qHigh = samples[Math.min(samples.length - 1, Math.ceil(samples.length * 0.82))];
      calibratedThreshold = samples[qIdx];
      calibratedSpan = Math.max(0.28, (qHigh - qLow) * 0.85);
    }
  }

  const evalBorderContext = (px: number, pz: number, baseFbm: number, ridge: number): TileBorderTerrainContext => {
    let biomeMix = 0;
    if (hasSecondary) {
      const rawScore = evalRawSpatialScore(px, pz);
      const patchNoise = ((baseFbm - 0.5) * 0.62 + (ridge - 0.5) * 0.30) * calibratedSpan;
      const u = (rawScore + patchNoise - calibratedThreshold) / calibratedSpan + 0.5;
      const t = Math.max(0, Math.min(1, u));
      biomeMix = t * t * (3.0 - 2.0 * t);
    }

    let localMacroH = baseMacroH;
    let borderReliefBoost = 0;
    if (nCount > 0 && !isNoSurface) {
      let wSum = 0, hSum = 0, relSum = 0;
      for (let s = 0; s < nCount; s++) {
        const proj = px * dirX[s] + pz * dirZ[s];
        const w = Math.exp(proj * 3.2);
        wSum += w;
        hSum += w * nbMacroH[s];
        relSum += w * nbRelief[s];
      }
      if (wSum > 0) {
        const r = Math.min(1.0, Math.hypot(px, pz));
        const edgeWeight = r * r * 0.48;
        localMacroH = baseMacroH * (1.0 - edgeWeight) + (hSum / wSum) * edgeWeight;
        borderReliefBoost = (relSum / wSum) * (0.35 + 0.65 * r);
      }
    }

    return { biomeMix, localMacroH, borderReliefBoost };
  };

  const pickPreferredFeatureSpot = (targetIsSecondary: boolean, fallbackAngle: number, fallbackDist: number) => {
    if (!hasSecondary) {
      return { x: Math.cos(fallbackAngle) * fallbackDist, z: Math.sin(fallbackAngle) * fallbackDist };
    }
    const vx = targetIsSecondary ? secVecX : priVecX;
    const vz = targetIsSecondary ? secVecZ : priVecZ;
    const baseAng = Math.atan2(vz, vx);
    const jitter = (fallbackAngle / (Math.PI * 2) - 0.5) * 1.9;
    const finalAng = baseAng + jitter;
    const dist = Math.max(0.22, Math.min(0.76, fallbackDist * 0.85 + 0.14));
    return { x: Math.cos(finalAng) * dist, z: Math.sin(finalAng) * dist };
  };

  return { evalBorderContext, pickPreferredFeatureSpot, preferredFissureStrike };
}
