/**
 * Zook Astro — Sector Generated Data Contracts & Default Config
 *
 * Pure data layer: zero DOM, zero Canvas, zero Three.js, zero React, zero generation logic.
 */

import type { PlanetaryNebulaData, RealisticStarSystemResult } from './starSystemData';
import type { SectorEmpire } from './empireData';
import type { RealisticStarNode, SpectralCategory } from '../../types/astrophysics';

export interface SectorHexSystem {
  age: number;
  mass: number;
  metallicity: number;
  id: string;
  x: number;
  y: number;
  z?: number;
  influenceRadius: number;
  parsecX: number;
  parsecY: number;
  name: string;
  col: number;
  row: number;
  coord: string;
  primaryClass: string;
  primaryMass: number;
  primaryStar?: RealisticStarNode;
  spectralCat: SpectralCategory;
  colorHex: string;
  glowColor: string;
  teff: number;
  lumLsun: number;
  isRemnant: boolean;
  remnantType: string | null;
  nStars: number;
  archName: string;
  companionStars: RealisticStarNode[];
  planetCount: number;
  beltCount: number;
  candidateHabitable: boolean;
  habitableWorldCount?: number;
  habitableTypes?: string[];
  biosphereDisplay?: string;
  isNonMs?: boolean;
  isGiantSystem?: boolean;
  planetaryNebula?: PlanetaryNebulaData | null;
  sysResult?: RealisticStarSystemResult | null;
}

export interface SectorHexCell {
  col: number;
  row: number;
  coord: string;
  system: SectorHexSystem | null;
}

export interface SectorHexConfig {
  seed: number;
  name: string;
  coord?: string;
  columns: number;
  rows: number;
  density: number;
  meanAge: number;
  ageSigma: number;
  ageRange?: number;
  ageDistribution?: 'normal' | 'uniform';
  metallicityMean: number;
  metallicitySigma: number;
  hasNebula?: boolean;
  galaxyColorHex?: string;
  galaxyOpacity?: number;
}

export interface SectorHyperlane {
  id: string;
  sourceId: string;
  targetId: string;
  sourceCoord: string;
  targetCoord: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  lengthPx: number;
  lengthLy: number;
  isEdgeLane?: boolean;
  isWormhole?: boolean;
}

export interface SectorNebulaBlob {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rotation: number;
  coreColor: string;
  midColor: string;
  opacity: number;
}

export interface SectorNebulaDustLane {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx: number;
  cy: number;
  strokeWidth: number;
  opacity: number;
}

export interface SectorNebula {
  name: string;
  type: string;
  description: string;
  blobs: SectorNebulaBlob[];
  dustLanes: SectorNebulaDustLane[];
}

export interface SectorHexGridData {
  config: SectorHexConfig;
  sectorWidth: number;
  sectorHeight: number;
  parsecWidth: number;
  parsecHeight: number;
  cells: SectorHexCell[];
  systems: SectorHexSystem[];
  hyperlanes: SectorHyperlane[];
  integratedColorHex: string;
  hasNebula: boolean;
  nebula: SectorNebula | null;
  hexRadius: number;
  hexCenterX: number;
  hexCenterY: number;
  hexPoints: string;
  hexInnerPoints: string;
  hexVertices: { x: number; y: number }[];
  stats: {
    totalHexes: number;
    occupiedHexes: number;
    occupancyPct: number;
    totalStars: number;
    hyperlaneCount: number;
    obCount: number;
    afCount: number;
    gCount: number;
    kmCount: number;
    remnantCount: number;
    multipleSystemCount: number;
    heavyMassCount: number;
    giantCount: number;
    habitableCount: number;
    nonMsCount: number;
  };
  autoEmpires?: SectorEmpire[];
  isFastSkeleton?: boolean;
}

export const DEFAULT_SECTOR_CONFIG: SectorHexConfig = {
  seed: 4289,
  name: 'Orion Cygnus Spur',
  columns: 10,
  rows: 10,
  density: 0.38,
  meanAge: 4.8,
  ageSigma: 2.2,
  ageRange: 7.5,
  metallicityMean: 0.04,
  metallicitySigma: 0.22,
  hasNebula: false,
};
