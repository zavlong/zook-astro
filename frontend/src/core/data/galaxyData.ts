/**
 * Zook Astro — Galaxy Generated Data Contracts & Default Config
 *
 * Pure data layer: zero DOM, zero Canvas, zero Three.js, zero React, zero generation logic.
 */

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
  columns: number; // 50
  rows: number; // 50
  radiusKpc: number; // 10 to 50 kpc
  coreRadiusFraction: number; // 0.10 to 0.30
  armCount: number; // 2, 3, 4, or 6
  armWinding: number; // Spiral pitch / tightness (0.5 to 5.0)
  armWidth: number; // Width of spiral arms (0.3 to 2.5, default 1.0)
  armStrength: number; // Density multiplier for spiral arms (0.2 to 3.0, default 1.0)
  overallDensityScale: number; // 0.5 to 3.0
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
