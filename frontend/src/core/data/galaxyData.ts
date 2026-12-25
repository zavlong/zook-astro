/**
 * Zook Astro — Galaxy Data Contracts, Defaults & Cached Grid Hydration Helpers
 *
 * Pure data & lightweight client-side cache hydration / quantizer helpers.
 * Galaxy procedural generation runs on Go (`POST /api/galaxies/generate`).
 */

import { PRNG, seedFromId } from '../generation/prng';

export type GalaxyMorphology =
  | 'spiral'
  | 'barred-spiral'
  | 'elliptical'
  | 'lenticular'
  | 'ring'
  | 'irregular'
  | 'empty';

export interface GalaxyConfig {
  seed: number;
  name: string;
  morphology: GalaxyMorphology;
  columns: number;
  rows: number;
  radiusKpc: number;
  coreRadiusFraction: number;
  armCount: number;
  armWinding: number;
  armWidth: number;
  armStrength: number;
  overallDensityScale: number;
}

export interface GalaxyGiantStar {
  id: string;
  relX: number;
  relY: number;
  mass: number;
  spectralType: string;
  spectralCat: 'ob' | 'af' | 'g' | 'km' | 'remnant';
  colorHex: string;
  glowColor: string;
  size: number;
}

export interface GalaxySectorHex {
  col: number;
  row: number;
  coord: string;
  name: string;
  seed: number;
  seedString: string;
  rNorm: number;
  rKpc: number;
  thetaRad: number;
  density: number;
  meanAge: number;
  ageRange: number;
  ageDistribution: 'normal' | 'uniform';
  ageMin: number;
  ageMax: number;
  metallicityMean: number;
  colorHex: string;
  opacity: number;
  region: string;
  estimatedStars50x50: number;
  giantStars: GalaxyGiantStar[];
  hasNebula: boolean;
  nebulaName?: string;
}

export interface GalaxyGridData {
  config: GalaxyConfig;
  sectors: GalaxySectorHex[];
  stats: {
    totalSectors: number;
    activeSectors: number;
    avgDensity: number;
    avgAge: number;
    avgMetallicity: number;
    totalEstimatedStars: number;
    nebulaCount: number;
  };
}

export const DEFAULT_GALAXY_CONFIG: GalaxyConfig = {
  seed: 4289,
  name: 'Orion-Perseus Galaxy',
  morphology: 'spiral',
  columns: 50,
  rows: 50,
  radiusKpc: 35,
  coreRadiusFraction: 0.16,
  armCount: 4,
  armWinding: 1.5,
  armWidth: 1.0,
  armStrength: 1.0,
  overallDensityScale: 1.0,
};

export function getSectorOpacityByDensity(density: number): number {
  if (density <= 0.015) return 0.02;
  const scaled = Math.min(1.0, density / 0.85);
  const opacity = 0.03 + 0.93 * Math.pow(scaled, 1.25);
  return +Math.min(0.98, Math.max(0.02, opacity)).toFixed(3);
}

/**
 * Generates giant star markers (mass 10-50 M_sun) inside a hex for client-side
 * image quantizer / cached sector preview rendering.
 */
export function generateGalaxyGiantStars(
  density: number,
  _meanAge: number,
  seed: number | string,
  hexRadius = 26
): GalaxyGiantStar[] {
  const densityPct = Math.round(density * 100);
  const count = Math.floor(densityPct / 10);
  if (count <= 0) return [];

  const rng = new PRNG(seedFromId(`GIANT-${seed}-${count}`));
  const stars: GalaxyGiantStar[] = [];
  const maxW = (Math.sqrt(3) / 2) * hexRadius * 0.8;
  const maxH = hexRadius * 0.8;

  for (let i = 0; i < count; i++) {
    const mass = +(10.0 + rng.next() * 40.0).toFixed(1);
    let relX = 0;
    let relY = 0;
    for (let attempt = 0; attempt < 30; attempt++) {
      const rx = (rng.next() * 2 - 1) * maxW;
      const ry = (rng.next() * 2 - 1) * maxH;
      if (Math.abs(ry) <= hexRadius * 0.8 - Math.abs(rx) / Math.sqrt(3)) {
        relX = +rx.toFixed(1);
        relY = +ry.toFixed(1);
        break;
      }
    }

    const roll = rng.next();
    let spectralType: string;
    let spectralCat: 'ob' | 'af' | 'g' | 'km' | 'remnant';
    let colorHex: string;
    let glowColor: string;
    let size: number;

    if (roll < 0.55) {
      if (mass >= 28) {
        spectralType = `O${Math.floor(rng.next() * 6 + 3)}Ia`;
        spectralCat = 'ob';
        colorHex = '#93c5fd';
        glowColor = '#38bdf8';
        size = 1.6;
      } else {
        spectralType = `B${Math.floor(rng.next() * 8)}Ib`;
        spectralCat = 'ob';
        colorHex = '#bae6fd';
        glowColor = '#60a5fa';
        size = 1.4;
      }
    } else if (roll < 0.78) {
      const subRoll = rng.next();
      if (subRoll < 0.55) {
        spectralType = `M${Math.floor(rng.next() * 4)}Ia Red Supergiant`;
        spectralCat = 'km';
        colorHex = '#f87171';
        glowColor = '#ef4444';
        size = 1.8;
      } else if (subRoll < 0.8) {
        spectralType = 'LBV Hypergiant';
        spectralCat = 'ob';
        colorHex = '#22d3ee';
        glowColor = '#06b6d4';
        size = 1.9;
      } else {
        spectralType = 'F8Ia Yellow Supergiant';
        spectralCat = 'af';
        colorHex = '#fde047';
        glowColor = '#eab308';
        size = 1.5;
      }
    } else {
      const remRoll = rng.next();
      if (remRoll < 0.4) {
        spectralType = 'Wolf-Rayet (WR)';
        spectralCat = 'ob';
        colorHex = '#a78bfa';
        glowColor = '#818cf8';
        size = 1.3;
      } else if (remRoll < 0.75) {
        spectralType = 'Pulsar / Neutron Star';
        spectralCat = 'remnant';
        colorHex = '#67e8f9';
        glowColor = '#06b6d4';
        size = 1.1;
      } else {
        spectralType = 'Stellar Black Hole';
        spectralCat = 'remnant';
        colorHex = '#c084fc';
        glowColor = '#9333ea';
        size = 1.2;
      }
    }

    stars.push({
      id: `GS-${seed}-${i + 1}`,
      relX,
      relY,
      mass,
      spectralType,
      spectralCat,
      colorHex,
      glowColor,
      size,
    });
  }

  return stars;
}

export function applyCachedSectorToGalaxyHex(
  hex: GalaxySectorHex,
  cachedGrid: any,
  hexRadius = 26
): GalaxySectorHex {
  if (!cachedGrid || !cachedGrid.config) return hex;

  const hasExplicitSystems = Array.isArray(cachedGrid.systems);
  const systems = hasExplicitSystems ? cachedGrid.systems : [];
  const cfg = cachedGrid.config;
  const seed = Number(cfg.seed) || hex.seed;

  if ((!hasExplicitSystems || systems.length === 0) && (cfg.density ?? 0) <= 0.001) {
    return {
      ...hex,
      name: cfg.name || `Sector ${hex.coord} (Empty)`,
      seed,
      density: 0,
      estimatedStars50x50: 0,
      colorHex: '#0f172a',
      opacity: 0.04,
      region: 'Empty Sector Slot',
      giantStars: [],
      hasNebula: false,
      nebulaName: undefined,
    };
  }

  const totalCells = Math.max(1, (cfg.columns || 50) * (cfg.rows || 50));
  const derivedDensity =
    hasExplicitSystems && systems.length > 0
      ? +(systems.length / (totalCells * 0.5)).toFixed(2)
      : +(cfg.density || 0.05).toFixed(2);
  const density = Math.max(0.02, Math.min(3.5, derivedDensity));
  const meanAge = +(cfg.meanAge ?? hex.meanAge).toFixed(2);
  const ageRange = +(cfg.ageRange ?? hex.ageRange).toFixed(2);
  const ageDistribution: 'normal' | 'uniform' = cfg.ageDistribution ?? hex.ageDistribution;
  const ageMin = +Math.max(0.1, meanAge - ageRange / 2).toFixed(1);
  const ageMax = +Math.min(13.5, meanAge + ageRange / 2).toFixed(1);
  const metallicityMean = +(cfg.metallicityMean ?? hex.metallicityMean).toFixed(2);
  const colorHex = cachedGrid.integratedColorHex || hex.colorHex || '#60a5fa';
  const opacity = getSectorOpacityByDensity(density);
  const hasNebula = Boolean(cachedGrid.hasNebula ?? cfg.hasNebula);
  const nebulaName =
    cachedGrid.nebula?.name || hex.nebulaName || (hasNebula ? 'Ionized Starburst Cloud' : undefined);

  const secCenterX = cachedGrid.hexCenterX || 1200;
  const secCenterY = cachedGrid.hexCenterY || 1200;
  const secRadius = Math.max(100, cachedGrid.hexRadius || 1120);
  const scale = (hexRadius * 0.8) / secRadius;

  const giantSystems = hasExplicitSystems
    ? systems.filter((s: any) => s && (s.isGiantSystem || (s.mass >= 10 && s.mass < 500000)))
    : [];
  const giantStars: GalaxyGiantStar[] =
    giantSystems.length > 0
      ? giantSystems.slice(0, 25).map((s: any, idx: number) => ({
          id: s.id || `GIANT-${seed}-${idx}`,
          relX: +((s.x - secCenterX) * scale).toFixed(1),
          relY: +((s.y - secCenterY) * scale).toFixed(1),
          mass: s.mass || 15,
          spectralType: s.primaryClass || 'B0V',
          spectralCat: s.spectralCat || 'ob',
          colorHex: s.colorHex || '#60a5fa',
          glowColor: s.glowColor || s.colorHex || '#38bdf8',
          size: +(1.6 + Math.min(1.6, ((s.mass || 15) - 10) / 28)).toFixed(2),
        }))
      : generateGalaxyGiantStars(density, meanAge, seed, hexRadius);

  const region =
    hex.region === 'Uncharted Empty Void' || hex.region === 'Empty Sector Slot'
      ? density > 0.4
        ? 'Populated Sector'
        : 'Galactic Disk'
      : hex.region;

  const estimatedStars50x50 = hasExplicitSystems
    ? systems.length
    : density <= 1.0
    ? Math.round(2500 * density)
    : Math.round(2500 * (1.0 + (density - 1.0) * 1.4));

  return {
    ...hex,
    name: cfg.name || `Sector ${hex.coord} (${region.split(' ')[0]})`,
    seed,
    density,
    meanAge,
    ageRange,
    ageDistribution,
    ageMin,
    ageMax,
    metallicityMean,
    colorHex,
    opacity,
    region,
    estimatedStars50x50,
    giantStars,
    hasNebula,
    nebulaName,
  };
}

export function applyCachedSectorsToGalaxyGrid(
  baseData: GalaxyGridData,
  getCachedByCoord: (coord: string, seed?: number) => any | null
): GalaxyGridData {
  let hasAnyOverlay = false;
  let activeCount = 0;
  let totalDensity = 0;
  let totalAge = 0;
  let totalFeh = 0;
  let totalEstimatedStars = 0;
  let nebulaCount = 0;

  const updatedSectors = baseData.sectors.map((sec) => {
    const cached = getCachedByCoord(sec.coord, sec.seed);
    const finalSec = cached ? applyCachedSectorToGalaxyHex(sec, cached, 26) : sec;
    if (cached) hasAnyOverlay = true;

    if (finalSec.density >= 0.05 || finalSec.estimatedStars50x50 > 0) {
      activeCount++;
      totalDensity += finalSec.density;
      totalAge += finalSec.meanAge;
      totalFeh += finalSec.metallicityMean;
      totalEstimatedStars += finalSec.estimatedStars50x50;
    }
    if (finalSec.hasNebula) {
      nebulaCount++;
    }
    return finalSec;
  });

  if (!hasAnyOverlay) return baseData;

  const avgDensity = activeCount > 0 ? +(totalDensity / activeCount).toFixed(2) : 0;
  const avgAge = activeCount > 0 ? +(totalAge / activeCount).toFixed(2) : 0;
  const avgMetallicity = activeCount > 0 ? +(totalFeh / activeCount).toFixed(2) : 0;

  return {
    config: baseData.config,
    sectors: updatedSectors,
    stats: {
      totalSectors: baseData.stats.totalSectors,
      activeSectors: activeCount,
      avgDensity,
      avgAge,
      avgMetallicity,
      totalEstimatedStars,
      nebulaCount,
    },
  };
}
