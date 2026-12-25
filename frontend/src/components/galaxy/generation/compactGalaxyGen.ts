/**
 * Zook Astro — Pure Compact / Game-Mode Galaxy Generator
 *
 * Pure generation layer: ZERO Three.js, ZERO React, ZERO DOM dependencies.
 * Treats every galaxy hex cell's `density` directly as the probability of
 * spawning an individual star system (4X-style playable galaxy), connecting
 * systems with procedural hyperlanes and pairing them with full 3D gas & dark
 * dust clouds.
 */

import type { GalaxyGridData } from '../../../core/data/galaxyData';
import type { SectorHexGridData, SectorHexSystem, SectorHyperlane } from '../../../core/data/sectorData';
import {
  deriveSectorSystemPropsFromSysResult,
  generateProceduralHyperlanes,
  recomputeSectorIntegratedColor,
  recomputeSectorStats,
} from '../../../core/generation/sectorHex';
import { runRealisticGenerator, type StarGenParams } from '../../../core/generation/realisticStarGen';
import {
  type Sector3DSceneData,
  type Sector3DSystemNode,
  WORMHOLE_ARCH_SEGMENTS,
  classifyStarVisual,
  sampleWormholeArchSegments,
} from '../../sector/generation/sector3DPointCloudGen';
import {
  GALAXY_3D_HEX_RADIUS,
  generateGalaxy3DPointCloud,
  sectorToWorldXZ,
  verticalScaleHeight,
} from './galaxy3DPointCloudGen';

export interface CompactGalaxyResult {
  gridData: SectorHexGridData;
  sceneData: Sector3DSceneData;
}

const COMPACT_SVG_HEX_RADIUS = 28;
const SQRT3 = Math.sqrt(3);
const COMPACT_SVG_HEX_WIDTH = SQRT3 * COMPACT_SVG_HEX_RADIUS;
const COMPACT_SVG_COL_SPACING = COMPACT_SVG_HEX_WIDTH;
const COMPACT_SVG_ROW_SPACING = 42;

const GREEK_PREFIX = [
  'Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta',
  'Iota', 'Kappa', 'Lambda', 'Mu', 'Nu', 'Xi', 'Omicron', 'Pi',
  'Rho', 'Sigma', 'Tau', 'Upsilon', 'Phi', 'Chi', 'Psi', 'Omega',
];

const STAR_ROOTS = [
  'Aethel', 'Boreal', 'Cygni', 'Dracon', 'Eridan', 'Fornax', 'Gliese', 'Helios',
  'Hyper', 'Indus', 'Juno', 'Kepler', 'Lyrae', 'Mira', 'Nadir', 'Orion',
  'Polar', 'Quasar', 'Rigel', 'Sirio', 'Tauri', 'Umbra', 'Vega', 'Wolf',
  'Xylar', 'Zeph', 'Altair', 'Caelum', 'Delph', 'Elys', 'Kael', 'Nyx',
  'Ophir', 'Pavo', 'Pyro', 'Rhea', 'Sola', 'Talos', 'Vela', 'Ymir',
];

const STAR_SUFFIXES = [
  'is', 'on', 'ar', 'us', 'ia', 'ex', 'or', 'en', 'an', 'ax', 'ix', 'um', 'ea', 'os',
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number): number {
  const u1 = Math.max(1e-6, rand());
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(u2 * Math.PI * 2);
}

function sampleCompactMass(rand: () => number, density: number): number {
  const u = rand();
  // Slightly higher chance of luminous O/B/giant stars in dense arms & core
  if (density > 0.45 && rand() < Math.min(0.18, (density - 0.35) * 0.16)) {
    return +(4.5 + Math.pow(rand(), 1.6) * 26.0).toFixed(3);
  }
  if (u < 0.06) return +(0.04 + rand() * 0.04).toFixed(3);
  if (u < 0.56) return +(0.08 + Math.pow(rand(), 1.4) * 0.42).toFixed(3);
  if (u < 0.80) return +(0.50 + rand() * 0.35).toFixed(3);
  if (u < 0.92) return +(0.85 + rand() * 0.45).toFixed(3);
  if (u < 0.975) return +(1.30 + rand() * 1.40).toFixed(3);
  return +(2.70 + Math.pow(rand(), 2.0) * 14.0).toFixed(3);
}

function generateCompactStarName(col: number, row: number, rand: () => number): string {
  const roll = rand();
  if (roll < 0.35) {
    const pre = GREEK_PREFIX[Math.floor(rand() * GREEK_PREFIX.length)];
    const root = STAR_ROOTS[Math.floor(rand() * STAR_ROOTS.length)];
    return `${pre} ${root}`;
  }
  if (roll < 0.78) {
    const root = STAR_ROOTS[Math.floor(rand() * STAR_ROOTS.length)];
    const suf = STAR_SUFFIXES[Math.floor(rand() * STAR_SUFFIXES.length)];
    return `${root}${suf}`;
  }
  const num = 100 + Math.floor(rand() * 899);
  return `ZK-${String(col).padStart(2, '0')}${String(row).padStart(2, '0')}-${num}`;
}

/**
 * Generates a playable 4X-style Compact Galaxy where `sector.density` directly
 * controls the probability of spawning an individual star system in that hex.
 */
export function generateCompactGalaxy(galaxyData: GalaxyGridData): CompactGalaxyResult {
  const { config, sectors } = galaxyData;
  const { columns, rows, morphology, coreRadiusFraction, radiusKpc } = config;

  const sectorWidth = (columns - 1) * COMPACT_SVG_COL_SPACING + COMPACT_SVG_HEX_WIDTH * 1.5 + 80;
  const sectorHeight = (rows - 1) * COMPACT_SVG_ROW_SPACING + 2 * COMPACT_SVG_HEX_RADIUS + 80;
  const parsecWidth = radiusKpc * 2000;
  const parsecHeight = radiusKpc * 2000;

  const systems: SectorHexSystem[] = [];
  const nodePositions3D: { x: number; y: number; z: number }[] = [];

  for (let i = 0; i < sectors.length; i++) {
    const s = sectors[i];
    if (morphology === 'empty' || s.density <= 0.005) continue;

    const rand = mulberry32((s.seed ^ 0x4f1bbcdc) >>> 0);
    const isCoreCell = s.col === 25 && s.row === 25;

    // Multi-star spawning from density: e.g. 1.5 -> 1 guaranteed + 50% chance of 2nd, 2.0 -> 2 guaranteed
    const wholeCount = Math.floor(s.density);
    const fracChance = s.density - wholeCount;
    let spawnCount = Math.min(8, wholeCount + (rand() < fracChance ? 1 : 0));
    if (isCoreCell && spawnCount < 1) spawnCount = 1;
    if (spawnCount <= 0) continue;

    // Match 2D SVG & 3D world center with GalaxyGenApp pointy-topped hex layout
    const xOffset = s.row % 2 === 1 ? COMPACT_SVG_HEX_WIDTH * 0.5 : 0;
    const svgCx = (s.col - 1) * COMPACT_SVG_COL_SPACING + COMPACT_SVG_HEX_RADIUS + xOffset + 40;
    const svgCy = (s.row - 1) * COMPACT_SVG_ROW_SPACING + COMPACT_SVG_HEX_RADIUS + 40;
    const worldCenter = sectorToWorldXZ(s.col, s.row, columns, rows);
    const sigY = verticalScaleHeight(s.rNorm, morphology, coreRadiusFraction);
    const baseAngle = rand() * Math.PI * 2;

    // Inherit age and metallicity directly from the corresponding galaxy sector
    const sectorAge = +Math.max(0.1, Math.min(12.8, s.meanAge)).toFixed(2);
    const sectorFeh = +Math.max(-1.8, Math.min(0.55, s.metallicityMean)).toFixed(2);

    for (let k = 0; k < spawnCount; k++) {
      const isCoreSMBH = isCoreCell && k === 0;
      let jAng = 0;
      let jMag = 0;
      if (!isCoreSMBH) {
        if (spawnCount === 1) {
          jAng = rand() * Math.PI * 2;
          jMag = Math.sqrt(rand()) * 0.42;
        } else {
          jAng = baseAngle + (k / spawnCount) * Math.PI * 2 + (rand() - 0.5) * 0.55;
          jMag = 0.36 + rand() * 0.42;
        }
      }

      const svgX = +(svgCx + Math.cos(jAng) * jMag * COMPACT_SVG_HEX_RADIUS).toFixed(1);
      const svgY = +(svgCy + Math.sin(jAng) * jMag * COMPACT_SVG_HEX_RADIUS).toFixed(1);

      const wx = worldCenter.x + Math.cos(jAng) * jMag * GALAXY_3D_HEX_RADIUS;
      const wz = worldCenter.z + Math.sin(jAng) * jMag * GALAXY_3D_HEX_RADIUS;
      const wy = isCoreSMBH ? 0 : gaussian(rand) * sigY;

      const mass = isCoreSMBH ? 1000000 : sampleCompactMass(rand, s.density);
      const id = isCoreSMBH
        ? 'COMPACT-2525-SMBH'
        : k === 0
        ? `CG-${config.seed}-${s.coord}`
        : `CG-${config.seed}-${s.coord}-${k + 1}`;
      const coord = k === 0 ? s.coord : `${s.coord}-${k + 1}`;
      const name = isCoreSMBH
        ? 'Sagittarius A* (Galactic SMBH)'
        : generateCompactStarName(s.col, s.row, rand);

      const params: StarGenParams = {
        sysMass: mass,
        age: sectorAge,
        feh: sectorFeh,
        id,
        name,
        forcedMult: 'auto',
      };
      const sysResult = runRealisticGenerator(params);
      const sys = deriveSectorSystemPropsFromSysResult(
        sysResult,
        s.col,
        s.row,
        svgX,
        svgY,
        {
          seed: config.seed,
          name: config.name,
          columns,
          rows,
          density: config.overallDensityScale,
          meanAge: s.meanAge,
          ageSigma: 2.0,
          metallicityMean: s.metallicityMean,
          metallicitySigma: 0.2,
          hasNebula: true,
        },
        sectorWidth,
        sectorHeight,
        parsecWidth,
        parsecHeight,
        id,
        name
      );
      if (k > 0) {
        sys.coord = coord;
      }
      // Store 3D vertical coordinate in the same units as SVG (x, y) for true 3D hyperlanes
      sys.z = isCoreSMBH ? 0 : +(wy * (COMPACT_SVG_HEX_RADIUS / GALAXY_3D_HEX_RADIUS)).toFixed(1);
      if (isCoreSMBH) {
        sys.influenceRadius = 36;
        sys.glowColor = '#a855f7';
      }

      systems.push(sys);
      nodePositions3D.push({ x: wx, y: wy, z: wz });
    }
  }

  // Empty hexVertices avoids artificial perimeter edge-stubs
  const hyperlanes = generateProceduralHyperlanes(systems, []);

  const gridConfig = {
    seed: config.seed,
    name: `${config.name} (Game Mode)`,
    columns,
    rows,
    density: config.overallDensityScale,
    meanAge: galaxyData.stats.avgAge,
    ageSigma: 2.0,
    metallicityMean: galaxyData.stats.avgMetallicity,
    metallicitySigma: 0.2,
    hasNebula: morphology !== 'empty',
  };

  const baseGrid: SectorHexGridData = {
    config: gridConfig,
    sectorWidth,
    sectorHeight,
    parsecWidth,
    parsecHeight,
    cells: [],
    systems,
    hyperlanes,
    integratedColorHex: recomputeSectorIntegratedColor(systems),
    hasNebula: morphology !== 'empty',
    nebula: null,
    hexRadius: Math.max(sectorWidth, sectorHeight) * 0.5,
    hexCenterX: sectorWidth * 0.5,
    hexCenterY: sectorHeight * 0.5,
    hexPoints: '',
    hexInnerPoints: '',
    hexVertices: [],
    stats: {
      totalHexes: columns * rows,
      occupiedHexes: systems.length,
      occupancyPct: 0,
      totalStars: 0,
      hyperlaneCount: hyperlanes.length,
      obCount: 0,
      afCount: 0,
      gCount: 0,
      kmCount: 0,
      remnantCount: 0,
      multipleSystemCount: 0,
      heavyMassCount: 0,
      giantCount: 0,
      habitableCount: 0,
      nonMsCount: 0,
    },
  };
  const gridData: SectorHexGridData = {
    ...baseGrid,
    stats: recomputeSectorStats(systems, gridConfig, hyperlanes.length),
  };

  // Build 3D scene buffers reusing classifyStarVisual & galaxy 3D gas/dust clouds
  const systems3D: Sector3DSystemNode[] = new Array(systems.length);
  const byId = new Map<string, Sector3DSystemNode>();
  const primaryClassifications = new Array(systems.length);

  let totalStars = 0;
  let totalBH = 0;
  let totalGiants = 0;

  for (let i = 0; i < systems.length; i++) {
    const sys = systems[i];
    const pos = nodePositions3D[i];
    const hStars = sys.sysResult?.hierarchy?.stars || [];
    const pStar = hStars[0];
    const isSMBH = sys.mass > 999999;
    const pCls = classifyStarVisual(
      pStar?.spectralType || sys.primaryClass,
      pStar?.category || '',
      pStar?.colorHex || sys.colorHex,
      pStar?.Teff || sys.teff,
      pStar?.radius || 0,
      pStar?.mass || sys.primaryMass || sys.mass,
      Boolean(sys.isGiantSystem),
      isSMBH
    );
    primaryClassifications[i] = pCls;
    if (pCls.isBH || pCls.isSMBH) totalBH++;
    else totalStars++;

    const comps = sys.companionStars || [];
    for (let c = 0; c < comps.length; c++) {
      const comp = hStars[c + 1] || comps[c];
      const cCls = classifyStarVisual(
        comp?.spectralType || '',
        comp?.category || '',
        comp?.colorHex || sys.colorHex,
        comp?.Teff || 4500,
        comp?.radius || 0,
        comp?.mass || 0.5,
        false,
        false
      );
      if (cCls.isBH || cCls.isSMBH) totalBH++;
      else totalStars++;
    }

    if (pCls.kind === 5 || (pCls.kind === 6 && sys.lumLsun > 40)) totalGiants++;

    const pickRadius = isSMBH
      ? 3.8
      : Math.max(1.2, Math.min(2.8, 1.25 + Math.log10(Math.max(0.1, sys.lumLsun || 1) + 1) * 0.32));
    const node: Sector3DSystemNode = {
      system: sys,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      pickRadius,
      isSMBH: pCls.isSMBH,
      isBH: pCls.isBH,
    };
    systems3D[i] = node;
    byId.set(sys.id, node);
  }

  const starPositions = new Float32Array(totalStars * 3);
  const starColors = new Float32Array(totalStars * 3);
  const starSizes = new Float32Array(totalStars);
  const starKinds = new Float32Array(totalStars);
  const starSystemIndices = new Int32Array(totalStars);

  const bhPositions = new Float32Array(totalBH * 3);
  const bhColors = new Float32Array(totalBH * 3);
  const bhSizes = new Float32Array(totalBH);
  const bhTilts = new Float32Array(totalBH);
  const bhSystemIndices = new Int32Array(totalBH);

  const giantPositions = new Float32Array(totalGiants * 3);
  const giantColors = new Float32Array(totalGiants * 3);
  const giantSizes = new Float32Array(totalGiants);
  const giantSystemIndices = new Int32Array(totalGiants);

  const dropStemPositions = new Float32Array(systems3D.length * 2 * 3);

  let sPtr = 0;
  let bhPtr = 0;
  let gPtr = 0;
  let stemPtr = 0;

  for (let i = 0; i < systems3D.length; i++) {
    const node = systems3D[i];
    const sys = node.system;
    const hStars = sys.sysResult?.hierarchy?.stars || [];
    const pCls = primaryClassifications[i];
    const lumLog = Math.log10(Math.max(0.01, sys.lumLsun || 1) + 1);

    if (pCls.isBH || pCls.isSMBH) {
      bhPositions[bhPtr * 3] = node.x;
      bhPositions[bhPtr * 3 + 1] = node.y;
      bhPositions[bhPtr * 3 + 2] = node.z;
      bhColors[bhPtr * 3] = pCls.color[0];
      bhColors[bhPtr * 3 + 1] = pCls.color[1];
      bhColors[bhPtr * 3 + 2] = pCls.color[2];
      bhSizes[bhPtr] = pCls.size * 0.9;
      bhTilts[bhPtr] = pCls.isSMBH ? 0.35 : (i * 1.37) % Math.PI;
      bhSystemIndices[bhPtr] = i;
      bhPtr++;
    } else {
      starPositions[sPtr * 3] = node.x;
      starPositions[sPtr * 3 + 1] = node.y;
      starPositions[sPtr * 3 + 2] = node.z;
      starColors[sPtr * 3] = pCls.color[0];
      starColors[sPtr * 3 + 1] = pCls.color[1];
      starColors[sPtr * 3 + 2] = pCls.color[2];
      starSizes[sPtr] = pCls.size * 0.78;
      starKinds[sPtr] = pCls.kind;
      starSystemIndices[sPtr] = i;
      sPtr++;
    }

    const comps = sys.companionStars || [];
    for (let c = 0; c < comps.length; c++) {
      const comp = hStars[c + 1] || comps[c];
      const ang = (c / Math.max(1, comps.length)) * Math.PI * 2 + i * 0.73;
      const offR = 0.85 + c * 0.35;
      const offY = (c % 2 === 0 ? 1 : -1) * 0.3;
      const cCls = classifyStarVisual(
        comp?.spectralType || '',
        comp?.category || '',
        comp?.colorHex || sys.colorHex,
        comp?.Teff || 4500,
        comp?.radius || 0,
        comp?.mass || 0.5,
        false,
        false
      );
      if (cCls.isBH || cCls.isSMBH) {
        bhPositions[bhPtr * 3] = node.x + Math.cos(ang) * offR;
        bhPositions[bhPtr * 3 + 1] = node.y + offY;
        bhPositions[bhPtr * 3 + 2] = node.z + Math.sin(ang) * offR;
        bhColors[bhPtr * 3] = cCls.color[0];
        bhColors[bhPtr * 3 + 1] = cCls.color[1];
        bhColors[bhPtr * 3 + 2] = cCls.color[2];
        bhSizes[bhPtr] = cCls.size * 0.72;
        bhTilts[bhPtr] = ((i + c) * 1.13) % Math.PI;
        bhSystemIndices[bhPtr] = i;
        bhPtr++;
      } else {
        starPositions[sPtr * 3] = node.x + Math.cos(ang) * offR;
        starPositions[sPtr * 3 + 1] = node.y + offY;
        starPositions[sPtr * 3 + 2] = node.z + Math.sin(ang) * offR;
        starColors[sPtr * 3] = cCls.color[0];
        starColors[sPtr * 3 + 1] = cCls.color[1];
        starColors[sPtr * 3 + 2] = cCls.color[2];
        starSizes[sPtr] = cCls.size * 0.64;
        starKinds[sPtr] = cCls.kind;
        starSystemIndices[sPtr] = i;
        sPtr++;
      }
    }

    if (pCls.kind === 5 || (pCls.kind === 6 && sys.lumLsun > 40)) {
      giantPositions[gPtr * 3] = node.x;
      giantPositions[gPtr * 3 + 1] = node.y;
      giantPositions[gPtr * 3 + 2] = node.z;
      giantColors[gPtr * 3] = pCls.color[0];
      giantColors[gPtr * 3 + 1] = pCls.color[1];
      giantColors[gPtr * 3 + 2] = pCls.color[2];
      giantSizes[gPtr] = Math.max(9.0, Math.min(20.0, 8.2 + lumLog * 2.1));
      giantSystemIndices[gPtr] = i;
      gPtr++;
    }

    dropStemPositions[stemPtr++] = node.x;
    dropStemPositions[stemPtr++] = node.y;
    dropStemPositions[stemPtr++] = node.z;
    dropStemPositions[stemPtr++] = node.x;
    dropStemPositions[stemPtr++] = 0;
    dropStemPositions[stemPtr++] = node.z;
  }

  // Deterministically pair every Black Hole with another random Black Hole (wormholes)
  const bhIndices: number[] = [];
  for (let i = 0; i < systems3D.length; i++) {
    if (systems3D[i].isBH || systems3D[i].isSMBH) {
      bhIndices.push(i);
    }
  }
  const wormholeLanes: SectorHyperlane[] = [];
  const wormholePairs: { lane: SectorHyperlane; src: Sector3DSystemNode; tgt: Sector3DSystemNode }[] = [];
  if (bhIndices.length >= 2) {
    const whRand = mulberry32((config.seed ^ 0x6b8b4567) >>> 0);
    const shuffled = bhIndices.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(whRand() * (i + 1));
      const tmp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = tmp;
    }

    const pairEdges: [number, number][] = [];
    for (let i = 0; i + 1 < shuffled.length; i += 2) {
      pairEdges.push([shuffled[i], shuffled[i + 1]]);
    }
    if (shuffled.length % 2 === 1 && shuffled.length >= 3) {
      const oddIdx = shuffled[shuffled.length - 1];
      const smbhIdx = shuffled.find((idx) => systems3D[idx].isSMBH && idx !== oddIdx);
      const partnerIdx = smbhIdx !== undefined ? smbhIdx : shuffled[0];
      pairEdges.push([oddIdx, partnerIdx]);
    }

    const lyPerPx = (parsecWidth * 3.26156) / Math.max(1, sectorWidth);
    for (let p = 0; p < pairEdges.length; p++) {
      const [idxA, idxB] = pairEdges[p];
      const src = systems3D[idxA];
      const tgt = systems3D[idxB];
      const sysA = src.system;
      const sysB = tgt.system;
      const lengthPx = Math.hypot(
        sysB.x - sysA.x,
        sysB.y - sysA.y,
        (sysB.z ?? 0) - (sysA.z ?? 0)
      );
      const lane: SectorHyperlane = {
        id: `WH-${sysA.coord}-${sysB.coord}`,
        sourceId: sysA.id,
        targetId: sysB.id,
        sourceCoord: sysA.coord,
        targetCoord: sysB.coord,
        x1: sysA.x,
        y1: sysA.y,
        x2: sysB.x,
        y2: sysB.y,
        lengthPx: +lengthPx.toFixed(1),
        lengthLy: +(lengthPx * lyPerPx).toFixed(1),
        isWormhole: true,
      };
      wormholeLanes.push(lane);
      wormholePairs.push({ lane, src, tgt });
    }
  }

  const finalGridData: SectorHexGridData =
    wormholeLanes.length > 0
      ? {
          ...gridData,
          hyperlanes: [...hyperlanes, ...wormholeLanes],
        }
      : gridData;

  const wormholePositions = new Float32Array(wormholePairs.length * WORMHOLE_ARCH_SEGMENTS * 2 * 3);
  const wormholeColors = new Float32Array(wormholePairs.length * WORMHOLE_ARCH_SEGMENTS * 2 * 3);
  let whPtr = 0;
  for (let i = 0; i < wormholePairs.length; i++) {
    const { lane, src, tgt } = wormholePairs[i];
    whPtr = sampleWormholeArchSegments(
      src,
      tgt,
      lane.id,
      wormholePositions,
      wormholeColors,
      whPtr,
      WORMHOLE_ARCH_SEGMENTS
    );
  }

  // Exact 3D hyperlane segments (excluding wormholes, which render as curved arches)
  const validLanes = hyperlanes.filter((l) => byId.has(l.sourceId) && byId.has(l.targetId));
  const hyperlanePositions = new Float32Array(validLanes.length * 2 * 3);
  const hyperlaneColors = new Float32Array(validLanes.length * 2 * 3);
  let lPtr = 0;
  for (let i = 0; i < validLanes.length; i++) {
    const lane = validLanes[i];
    const src = byId.get(lane.sourceId)!;
    const tgt = byId.get(lane.targetId)!;
    hyperlanePositions[lPtr * 3] = src.x;
    hyperlanePositions[lPtr * 3 + 1] = src.y;
    hyperlanePositions[lPtr * 3 + 2] = src.z;
    hyperlanePositions[(lPtr + 1) * 3] = tgt.x;
    hyperlanePositions[(lPtr + 1) * 3 + 1] = tgt.y;
    hyperlanePositions[(lPtr + 1) * 3 + 2] = tgt.z;
    hyperlaneColors[lPtr * 3] = 0.22;
    hyperlaneColors[lPtr * 3 + 1] = 0.68;
    hyperlaneColors[lPtr * 3 + 2] = 0.92;
    hyperlaneColors[(lPtr + 1) * 3] = 0.22;
    hyperlaneColors[(lPtr + 1) * 3 + 1] = 0.68;
    hyperlaneColors[(lPtr + 1) * 3 + 2] = 0.92;
    lPtr += 2;
  }

  // Reuse full 3D spiral-arm gas & dark dust clouds from the galaxy point cloud
  const galaxyCloud = generateGalaxy3DPointCloud(galaxyData);

  return {
    gridData: finalGridData,
    sceneData: {
      scale: 1,
      worldRadius: galaxyCloud.worldRadius,
      systems3D,
      starPositions,
      starColors,
      starSizes,
      starKinds,
      starSystemIndices,
      bhPositions,
      bhColors,
      bhSizes,
      bhTilts,
      bhSystemIndices,
      bhCount: bhPtr,
      giantPositions,
      giantColors,
      giantSizes,
      giantSystemIndices,
      hyperlanePositions,
      hyperlaneColors,
      hyperlaneCount: validLanes.length,
      wormholePositions,
      wormholeColors,
      wormholeCount: wormholePairs.length,
      dropStemPositions,
      hexBorderPositions: new Float32Array(0),
      gasPositions: galaxyCloud.gasPositions,
      gasColors: galaxyCloud.gasColors,
      gasSizes: galaxyCloud.gasSizes,
      gasSeeds: galaxyCloud.gasSeeds,
      gasCount: galaxyCloud.gasCount,
      dustPositions: galaxyCloud.dustPositions,
      dustColors: galaxyCloud.dustColors,
      dustSizes: galaxyCloud.dustSizes,
      dustSeeds: galaxyCloud.dustSeeds,
      dustCount: galaxyCloud.dustCount,
    },
  };
}
