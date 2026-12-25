/**
 * Zook Astro — Deterministic Golden Parity Fixture Capture Script (Phase 0A)
 *
 * Usage:
 *   npx --yes tsx scripts/capture-parity-fixtures.ts
 *
 * Invokes the pure TypeScript generators on fixed seeds and writes deterministic
 * golden JSON fixtures to `backend-go/internal/parity/fixtures/`.
 */

import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_GALAXY_CONFIG,
  generateGalaxyGrid,
  type GalaxyConfig,
} from '../frontend/src/core/generation/galaxyGen';
import { generateCompactGalaxy } from '../frontend/src/components/galaxy/generation/compactGalaxyGen';
import {
  DEFAULT_SECTOR_CONFIG,
  generateSectorHexGrid,
  type SectorHexConfig,
} from '../frontend/src/core/generation/sectorHex';
import { generateProceduralHyperlanes } from '../frontend/src/core/generation/sectorHyperlanes';
import {
  classifyDeadStarRemnant,
  generatePlanetaryNebulaForSystem,
} from '../frontend/src/core/generation/planetaryNebulaGen';
import {
  runRealisticGenerator,
  type RealisticPlanetBody,
  type RealisticPlanetaryZone,
  type RealisticStarSystemResult,
  type StarGenParams,
} from '../frontend/src/core/generation/realisticStarGen';
import type { RealisticMoon } from '../frontend/src/types/astrophysics';
import { generatePlantEcosystem } from '../frontend/src/core/xenobiology/floraGen';
import { generateFungiEcosystem } from '../frontend/src/core/xenobiology/fungiGen';
import {
  BIOMES,
  generatePlanetarySurfaceModel,
  sampleSurfacePoint,
  type PlanetarySurfaceModel,
} from '../frontend/src/components/stargen/surface/surfaceGenMath';
import { autoGenerateCivilizationsForSector } from '../frontend/src/core/generation/autoCivilizationGen';
import {
  exportSystemAsSpaceEngineSc,
  exportSystemAsStellarisInitializer,
} from '../frontend/src/core/export/systemFormatExporters';
import {
  exportSectorAsSpaceEngineSc,
  exportSectorAsStellarisStaticGalaxy,
  exportSectorAsZookJson,
  parseImportedSectorData,
} from '../frontend/src/core/export/sectorFormatExporters';
import {
  DEFAULT_STELLARIS_IMPORT_CONFIG,
  convertStellarisInitializerToRealisticSystem,
  parseStellarisInitializerScript,
} from '../frontend/src/core/export/stellarisScriptImporter';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const FIXTURES_DIR = path.join(REPO_ROOT, 'backend-go', 'internal', 'parity', 'fixtures');

function writeFixture(filename: string, payload: unknown): { bytes: number; sha256: string } {
  fs.mkdirSync(FIXTURES_DIR, { recursive: true });
  const json = JSON.stringify(payload, null, 2) + '\n';
  const outPath = path.join(FIXTURES_DIR, filename);
  fs.writeFileSync(outPath, json, 'utf8');
  const buf = Buffer.from(json, 'utf8');
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { bytes: buf.byteLength, sha256 };
}

function summarizeFloatGrid(arr: Float32Array): {
  length: number;
  min: number;
  max: number;
  mean: number;
  samples16: number[];
} {
  if (arr.length === 0) {
    return { length: 0, min: 0, max: 0, mean: 0, samples16: [] };
  }
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  const samples16: number[] = [];
  const step = Math.max(1, Math.floor(arr.length / 16));
  for (let i = 0; i < arr.length && samples16.length < 16; i += step) {
    samples16.push(+arr[i].toFixed(5));
  }
  return {
    length: arr.length,
    min: +min.toFixed(5),
    max: +max.toFixed(5),
    mean: +(sum / arr.length).toFixed(5),
    samples16,
  };
}

function buildBiomeHistogram(biomeGrid: Uint8Array): Record<string, number> {
  const counts = new Map<number, number>();
  for (let i = 0; i < biomeGrid.length; i++) {
    const id = biomeGrid[i];
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const out: Record<string, number> = {};
  const sortedIds = Array.from(counts.keys()).sort((a, b) => a - b);
  for (const id of sortedIds) {
    const name = BIOMES.find((b) => b.id === id)?.name ?? `Biome_${id}`;
    out[`${id}:${name}`] = counts.get(id)!;
  }
  return out;
}

function extractCompactSurfaceTelemetry(
  label: string,
  sys: RealisticStarSystemResult,
  zone: RealisticPlanetaryZone,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null = null
) {
  const model: PlanetarySurfaceModel = generatePlanetarySurfaceModel(
    planet,
    moon,
    zone,
    sys.hierarchy.stars,
    false
  );

  const sampleLats = [-75, -45, -15, 0, 15, 45, 75];
  const sampleLons = [-135, -45, 0, 45, 135];
  const pointSamples = [];
  for (const lat of sampleLats) {
    for (const lon of sampleLons) {
      pointSamples.push(sampleSurfacePoint(model, planet, moon, lat, lon));
    }
  }

  return {
    label,
    systemId: sys.step1.id,
    bodyKind: moon ? 'moon' : 'planet',
    bodyClass: moon ? moon.moonClass : planet.planetClass,
    inputBody: moon ?? planet,
    hostZoneTitle: zone.title,
    hostStars: sys.hierarchy.stars,
    telemetry: {
      seed: model.seed,
      isGasGiant: model.isGasGiant,
      isIceGiant: model.isIceGiant,
      isSupercritical: model.isSupercritical,
      isNoSurface: model.isNoSurface,
      isIcyWorld: model.isIcyWorld,
      isMoltenWorld: model.isMoltenWorld,
      hasActiveGeology: model.hasActiveGeology,
      hasBiosphere: model.hasBiosphere,
      isMulticellularLife: model.isMulticellularLife,
      isUnicellularOnly: model.isUnicellularOnly,
      hasWaterLife: model.hasWaterLife,
      floraPalette: model.floraPalette,
      compositionPalette: model.compositionPalette,
      hasLiquid: model.hasLiquid,
      seaLevelNormalized: model.seaLevelNormalized,
      minElevationKm: model.minElevationKm,
      maxElevationKm: model.maxElevationKm,
      craterProminence: model.craterProminence,
      volcanoCount: model.volcanoCount,
      cloudOpacity: model.cloudOpacity,
      weatherRegime: model.weatherRegime,
      axialTiltDeg: model.axialTiltDeg,
      effectiveObliquityDeg: model.effectiveObliquityDeg,
      climateRegime: model.climateRegime,
      isInvertedInsolation: model.isInvertedInsolation,
      atmospherePalette: model.atmospherePalette,
      platesCount: model.platesCount,
      solvent: model.solvent,
      solventColorHex: model.solventColorHex,
      seaPalette: model.seaPalette,
      skyColorHex: model.skyColorHex,
      skyHorizonHex: model.skyHorizonHex,
      starAngularDiameterDeg: model.starAngularDiameterDeg,
      starColorHex: model.starColorHex,
      starTeff: model.starTeff,
      ambientIllumination: model.ambientIllumination,
      hasRings: model.hasRings,
      ringInnerRp: model.ringInnerRp,
      ringOuterRp: model.ringOuterRp,
      ringColorHex: model.ringColorHex,
      ringTau: model.ringTau,
      moonsInSky: model.moonsInSky,
    },
    gridSummaries: {
      hypsometry: summarizeFloatGrid(model.hypsometry),
      temperatureK: summarizeFloatGrid(model.temperatureGrid),
      moisture: summarizeFloatGrid(model.moistureGrid),
      cloud: summarizeFloatGrid(model.cloudGrid),
      crater: summarizeFloatGrid(model.craterGrid),
      fracture: summarizeFloatGrid(model.fractureGrid),
      volcano: summarizeFloatGrid(model.volcanoGrid),
      biomeHistogram: buildBiomeHistogram(model.biomeGrid),
    },
    pointSamples,
  };
}

function findMatchingPlanet(
  systems: RealisticStarSystemResult[],
  predicate: (p: RealisticPlanetBody) => boolean
): { sys: RealisticStarSystemResult; zone: RealisticPlanetaryZone; planet: RealisticPlanetBody } | null {
  for (const sys of systems) {
    for (const zone of sys.zones) {
      for (const body of zone.bodies) {
        if (body.kind === 'planet' && predicate(body)) {
          return { sys, zone, planet: body };
        }
      }
    }
  }
  return null;
}

function main() {
  const results: Array<{ file: string; bytes: number; sha256: string }> = [];

  // -------------------------------------------------------------------------
  // 1. galaxy_default.json (galaxyGen.ts — spiral + barred-spiral seeds)
  // -------------------------------------------------------------------------
  const spiralConfig: GalaxyConfig = {
    ...DEFAULT_GALAXY_CONFIG,
    seed: 4289,
    name: 'Orion-Perseus Spiral',
    morphology: 'spiral',
    columns: 20,
    rows: 20,
  };
  const barredSpiralConfig: GalaxyConfig = {
    ...DEFAULT_GALAXY_CONFIG,
    seed: 8417,
    name: 'Perseus Barred Spiral',
    morphology: 'barred-spiral',
    columns: 20,
    rows: 20,
    armCount: 2,
    armWinding: 1.8,
    coreRadiusFraction: 0.2,
  };
  const spiral50StatsOnly = generateGalaxyGrid(DEFAULT_GALAXY_CONFIG);
  results.push({
    file: 'galaxy_default.json',
    ...writeFixture('galaxy_default.json', {
      generator: 'galaxyGen.generateGalaxyGrid',
      cases: [
        {
          id: 'spiral_20x20',
          input: spiralConfig,
          output: generateGalaxyGrid(spiralConfig),
        },
        {
          id: 'barred_spiral_20x20',
          input: barredSpiralConfig,
          output: generateGalaxyGrid(barredSpiralConfig),
        },
        {
          id: 'default_50x50_summary_and_samples',
          input: DEFAULT_GALAXY_CONFIG,
          stats: spiral50StatsOnly.stats,
          sampleSectors: [
            spiral50StatsOnly.sectors[0],
            spiral50StatsOnly.sectors[612],
            spiral50StatsOnly.sectors[1224], // (25,25) core
            spiral50StatsOnly.sectors[1836],
            spiral50StatsOnly.sectors[2499],
          ],
        },
      ],
    }),
  });

  // -------------------------------------------------------------------------
  // 2. galaxy_compact.json (compactGalaxyGen.ts)
  // -------------------------------------------------------------------------
  const compactSourceConfig: GalaxyConfig = {
    ...DEFAULT_GALAXY_CONFIG,
    seed: 4289,
    name: 'Compact Parity Galaxy',
    morphology: 'spiral',
    columns: 50,
    rows: 50,
    overallDensityScale: 0.14,
  };
  const compactSourceGalaxy = generateGalaxyGrid(compactSourceConfig);
  const compactResult = generateCompactGalaxy(compactSourceGalaxy);
  results.push({
    file: 'galaxy_compact.json',
    ...writeFixture('galaxy_compact.json', {
      generator: 'compactGalaxyGen.generateCompactGalaxy',
      inputGalaxyConfig: compactSourceConfig,
      inputGalaxyStats: compactSourceGalaxy.stats,
      gridData: compactResult.gridData,
      sceneSummary: {
        scale: compactResult.sceneData.scale,
        worldRadius: compactResult.sceneData.worldRadius,
        bhCount: compactResult.sceneData.bhCount,
        hyperlaneCount: compactResult.sceneData.hyperlaneCount,
        wormholeCount: compactResult.sceneData.wormholeCount,
        gasCount: compactResult.sceneData.gasCount,
        dustCount: compactResult.sceneData.dustCount,
        starPositionsSummary: summarizeFloatGrid(compactResult.sceneData.starPositions),
        hyperlanePositionsSummary: summarizeFloatGrid(compactResult.sceneData.hyperlanePositions),
        wormholePositionsSummary: summarizeFloatGrid(compactResult.sceneData.wormholePositions),
        nodes3D: compactResult.sceneData.systems3D.map((n) => ({
          id: n.system.id,
          coord: n.system.coord,
          x: +n.x.toFixed(4),
          y: +n.y.toFixed(4),
          z: +n.z.toFixed(4),
          isSMBH: n.isSMBH,
          hasBlackHole: n.hasBlackHole,
        })),
      },
    }),
  });

  // -------------------------------------------------------------------------
  // 3. sector_default.json (sectorHex.ts + sectorHyperlanes.ts + planetaryNebulaGen.ts)
  // -------------------------------------------------------------------------
  const defaultSectorGrid = generateSectorHexGrid(DEFAULT_SECTOR_CONFIG);
  const nebulaSectorConfig: SectorHexConfig = {
    ...DEFAULT_SECTOR_CONFIG,
    seed: 7742,
    name: 'Carina Starburst Sector',
    coord: '1822',
    columns: 8,
    rows: 8,
    density: 0.55,
    meanAge: 1.6,
    metallicityMean: 0.14,
    hasNebula: true,
  };
  const nebulaSectorGrid = generateSectorHexGrid(nebulaSectorConfig);

  // Explicit remnant systems to test planetaryNebulaGen deterministically
  const wdSys = runRealisticGenerator({
    sysMass: 2.4,
    age: 4.5,
    feh: 0.05,
    id: 'PN-TEST-WD',
    name: 'WD Nebula Test',
    forcedMult: '1',
  });
  const nsSys = runRealisticGenerator({
    sysMass: 14.0,
    age: 1.2,
    feh: 0.08,
    id: 'PN-TEST-NS',
    name: 'NS Remnant Test',
    forcedMult: '1',
  });
  const bhSys = runRealisticGenerator({
    sysMass: 32.0,
    age: 1.2,
    feh: -0.1,
    id: 'PN-TEST-BH',
    name: 'BH Remnant Test',
    forcedMult: '1',
  });

  // Strip duplicate `cell.system` full payloads into compact systemId references?
  // Wait: DEFAULT_SECTOR_CONFIG is 10x10 (~19 systems), let's keep `defaultSectorGrid` 100% verbatim!
  results.push({
    file: 'sector_default.json',
    ...writeFixture('sector_default.json', {
      generators: [
        'sectorHex.generateSectorHexGrid',
        'sectorHyperlanes.generateProceduralHyperlanes',
        'planetaryNebulaGen.generatePlanetaryNebulaForSystem',
      ],
      defaultSector: {
        input: DEFAULT_SECTOR_CONFIG,
        output: defaultSectorGrid,
      },
      nebulaSector: {
        input: nebulaSectorConfig,
        output: nebulaSectorGrid,
      },
      hyperlane3DTest: {
        description: '3D Euclidean MST + Gabriel loop hyperlanes when z !== 0',
        systemsInput: defaultSectorGrid.systems.slice(0, 10).map((s, idx) => ({
          id: s.id,
          coord: s.coord,
          x: s.x,
          y: s.y,
          z: (idx % 3 - 1) * 42.5,
        })),
        output: generateProceduralHyperlanes(
          defaultSectorGrid.systems.slice(0, 10).map((s, idx) => ({
            ...s,
            z: (idx % 3 - 1) * 42.5,
          })),
          []
        ),
      },
      planetaryNebulaCases: [
        {
          id: 'wd_forced_spawn',
          remnantClass: classifyDeadStarRemnant(wdSys.hierarchy.stars[0]),
          seedInput: 'PN-TEST-WD-RING',
          chance: 1.0,
          output: generatePlanetaryNebulaForSystem(wdSys.hierarchy.stars, 'PN-TEST-WD-RING', 1.0),
        },
        {
          id: 'wd_alt_seed_spawn',
          remnantClass: classifyDeadStarRemnant(wdSys.hierarchy.stars[0]),
          seedInput: 'PN-TEST-WD-BIPOLAR-2',
          chance: 1.0,
          output: generatePlanetaryNebulaForSystem(wdSys.hierarchy.stars, 'PN-TEST-WD-BIPOLAR-2', 1.0),
        },
        {
          id: 'ns_snr_forced_spawn',
          remnantClass: classifyDeadStarRemnant(nsSys.hierarchy.stars[0]),
          seedInput: 'PN-TEST-NS-SNR',
          chance: 1.0,
          output: generatePlanetaryNebulaForSystem(nsSys.hierarchy.stars, 'PN-TEST-NS-SNR', 1.0),
        },
        {
          id: 'bh_snr_forced_spawn',
          remnantClass: classifyDeadStarRemnant(bhSys.hierarchy.stars[0]),
          seedInput: 'PN-TEST-BH-SNR',
          chance: 1.0,
          output: generatePlanetaryNebulaForSystem(bhSys.hierarchy.stars, 'PN-TEST-BH-SNR', 1.0),
        },
      ],
    }),
  });

  // -------------------------------------------------------------------------
  // 4. stargen_unary.json, stargen_binary.json, stargen_triple.json, stargen_quad.json
  // -------------------------------------------------------------------------
  const unaryParamsList: Array<{ id: string; description: string; params: StarGenParams }> = [
    {
      id: 'sol_analog',
      description: 'Solar-mass G-type main-sequence star at 4.6 Gyr, solar metallicity',
      params: { sysMass: 1.0, age: 4.6, feh: 0.0, id: 'PARITY-UNARY-SOL', name: 'Sol Analog', forcedMult: '1' },
    },
    {
      id: 'red_dwarf_low_mass',
      description: 'Low-mass M-dwarf system with compact resonant inner planets',
      params: { sysMass: 0.18, age: 6.8, feh: -0.15, id: 'PARITY-UNARY-MDWARF', name: 'Gliese Analog', forcedMult: '1' },
    },
    {
      id: 'young_metal_rich_af',
      description: 'Young metal-rich A/F star with massive outer disk',
      params: { sysMass: 1.65, age: 0.12, feh: 0.3, id: 'PARITY-UNARY-YOUNG', name: 'HR 8799 Analog', forcedMult: '1' },
    },
    {
      id: 'ancient_halo_subdwarf',
      description: 'Ancient metal-poor Population II halo star',
      params: { sysMass: 0.85, age: 11.8, feh: -1.6, id: 'PARITY-UNARY-HALO', name: 'Halo Subdwarf', forcedMult: '1' },
    },
    {
      id: 'evolved_white_dwarf',
      description: 'Post-AGB White Dwarf remnant system',
      params: { sysMass: 2.4, age: 4.5, feh: 0.05, id: 'PARITY-UNARY-WD', name: 'White Dwarf Remnant', forcedMult: '1' },
    },
    {
      id: 'massive_compact_remnant',
      description: 'High-mass progenitor evolved to Neutron Star / Black Hole',
      params: { sysMass: 22.0, age: 0.09, feh: 0.1, id: 'PARITY-UNARY-COMPACT', name: 'Cygnus Remnant', forcedMult: '1' },
    },
    {
      id: 'substellar_brown_dwarf',
      description: 'Sub-stellar L/T/Y Brown Dwarf below hydrogen-burning limit',
      params: { sysMass: 0.048, age: 3.2, feh: 0.0, id: 'PARITY-UNARY-BD', name: 'Brown Dwarf Primary', forcedMult: '1' },
    },
    {
      id: 'galactic_core_smbh',
      description: 'Supermassive Black Hole special branch (>999,999 M_sun)',
      params: { sysMass: 1000000, age: 8.0, feh: 0.25, id: 'PARITY-UNARY-SMBH', name: 'Sagittarius Core', forcedMult: 'auto' },
    },
  ];

  const binaryParamsList: Array<{ id: string; description: string; params: StarGenParams }> = [
    {
      id: 'solar_neighborhood_binary',
      description: 'Solar-type G+K binary at intermediate age',
      params: { sysMass: 1.85, age: 4.6, feh: 0.05, id: 'PARITY-BIN-ALPHA', name: 'Alpha Centauri Analog', forcedMult: '2' },
    },
    {
      id: 'low_mass_mdwarf_binary',
      description: 'Low-mass M-dwarf pair',
      params: { sysMass: 0.42, age: 8.2, feh: -0.35, id: 'PARITY-BIN-RED', name: 'Luyten Binary', forcedMult: '2' },
    },
    {
      id: 'young_massive_ob_binary',
      description: 'Young massive O/B starburst binary',
      params: { sysMass: 14.5, age: 0.015, feh: 0.2, id: 'PARITY-BIN-OB', name: 'Carina OB Binary', forcedMult: '2' },
    },
    {
      id: 'evolved_wd_companion_binary',
      description: 'Evolved binary with White Dwarf remnant primary',
      params: { sysMass: 3.2, age: 2.9, feh: -0.1, id: 'PARITY-BIN-WD', name: 'Sirius Analog Binary', forcedMult: '2' },
    },
    {
      id: 'ancient_metal_poor_binary',
      description: 'Old metal-poor halo binary',
      params: { sysMass: 1.35, age: 11.4, feh: -1.3, id: 'PARITY-BIN-HALO', name: 'Halo Binary', forcedMult: '2' },
    },
  ];

  const tripleParamsList: Array<{ id: string; description: string; params: StarGenParams }> = [
    {
      id: 'hierarchical_40eri_triple',
      description: 'Hierarchical 2+1 triple with evolved component',
      params: { sysMass: 2.3, age: 5.5, feh: -0.2, id: 'PARITY-TRI-40ERI', name: '40 Eridani Analog', forcedMult: '3' },
    },
    {
      id: 'ultracool_low_mass_trinary',
      description: 'Low-mass M-dwarf / brown-dwarf trinary',
      params: { sysMass: 0.36, age: 7.6, feh: 0.0, id: 'PARITY-TRI-LOW', name: 'Trappist Trinary', forcedMult: '3' },
    },
    {
      id: 'young_metal_rich_triple',
      description: 'Young metal-rich A/F/G triple',
      params: { sysMass: 4.2, age: 0.45, feh: 0.28, id: 'PARITY-TRI-YOUNG', name: 'Pleiades Triple', forcedMult: '3' },
    },
    {
      id: 'massive_remnant_triple',
      description: 'High-mass triple with compact stellar remnant',
      params: { sysMass: 12.8, age: 0.32, feh: 0.12, id: 'PARITY-TRI-REMNANT', name: 'Vela Remnant Triple', forcedMult: '3' },
    },
  ];

  const quadParamsList: Array<{ id: string; description: string; params: StarGenParams }> = [
    {
      id: 'double_binary_solar_quad',
      description: 'Intermediate-mass quadruple (2+2 or 3+1 hierarchy)',
      params: { sysMass: 3.6, age: 3.8, feh: 0.08, id: 'PARITY-QUAD-EPS', name: 'Epsilon Lyrae Analog', forcedMult: '4' },
    },
    {
      id: 'low_mass_red_quad',
      description: 'Low-mass M-dwarf quadruple',
      params: { sysMass: 0.78, age: 9.4, feh: -0.45, id: 'PARITY-QUAD-LOW', name: 'Gliese Quadruple', forcedMult: '4' },
    },
    {
      id: 'young_metal_rich_quad',
      description: 'Young metal-rich intermediate-mass quadruple',
      params: { sysMass: 6.8, age: 0.25, feh: 0.32, id: 'PARITY-QUAD-YOUNG', name: 'Trapezium Quad', forcedMult: '4' },
    },
    {
      id: 'ancient_metal_poor_quad',
      description: 'Ancient metal-poor globular-cluster quadruple',
      params: { sysMass: 4.5, age: 10.5, feh: -0.95, id: 'PARITY-QUAD-OLD', name: 'Globular Quadruple', forcedMult: '4' },
    },
  ];

  const unaryCases = unaryParamsList.map((c) => ({
    ...c,
    output: runRealisticGenerator(c.params),
  }));
  const binaryCases = binaryParamsList.map((c) => ({
    ...c,
    output: runRealisticGenerator(c.params),
  }));
  const tripleCases = tripleParamsList.map((c) => ({
    ...c,
    output: runRealisticGenerator(c.params),
  }));
  const quadCases = quadParamsList.map((c) => ({
    ...c,
    output: runRealisticGenerator(c.params),
  }));

  results.push({
    file: 'stargen_unary.json',
    ...writeFixture('stargen_unary.json', {
      generator: 'realisticStarGen.runRealisticGenerator',
      multiplicity: 1,
      cases: unaryCases,
    }),
  });
  results.push({
    file: 'stargen_binary.json',
    ...writeFixture('stargen_binary.json', {
      generator: 'realisticStarGen.runRealisticGenerator',
      multiplicity: 2,
      cases: binaryCases,
    }),
  });
  results.push({
    file: 'stargen_triple.json',
    ...writeFixture('stargen_triple.json', {
      generator: 'realisticStarGen.runRealisticGenerator',
      multiplicity: 3,
      cases: tripleCases,
    }),
  });
  results.push({
    file: 'stargen_quad.json',
    ...writeFixture('stargen_quad.json', {
      generator: 'realisticStarGen.runRealisticGenerator',
      multiplicity: 4,
      cases: quadCases,
    }),
  });

  // -------------------------------------------------------------------------
  // 5. Gather representative terrestrial, ocean, and icy worlds for
  //    surface_telemetry.json and xenobiology_sample.json
  // -------------------------------------------------------------------------
  const candidatePool: RealisticStarSystemResult[] = [
    ...unaryCases.map((c) => c.output),
    ...binaryCases.map((c) => c.output),
    ...defaultSectorGrid.systems.map((s) => s.sysResult),
  ];
  // Add a few targeted habitable-search systems with fixed seeds if needed
  for (let i = 1; i <= 30; i++) {
    candidatePool.push(
      runRealisticGenerator({
        sysMass: +(0.75 + (i % 7) * 0.12).toFixed(2),
        age: +(3.5 + (i % 5) * 0.8).toFixed(1),
        feh: +(-0.1 + (i % 4) * 0.08).toFixed(2),
        id: `PARITY-WORLD-SEARCH-${i}`,
        name: `World Search ${i}`,
        forcedMult: '1',
      })
    );
  }

  const terrestrialMatch = findMatchingPlanet(
    candidatePool,
    (p) =>
      p.gasFrac < 0.015 &&
      Boolean(p.hydrosphere?.biosphere) &&
      (p.hydrosphere?.coveragePct ?? 0) > 10 &&
      (p.hydrosphere?.coveragePct ?? 0) < 92 &&
      p.surfaceTempK >= 260 &&
      p.surfaceTempK <= 325
  );

  const oceanMatch =
    findMatchingPlanet(
      candidatePool,
      (p) =>
        p.gasFrac < 0.015 &&
        ((p.planetClass || '').toLowerCase().includes('ocean') ||
          (p.hydrosphere?.coveragePct ?? 0) >= 92) &&
        p.surfaceTempK >= 260 &&
        p.surfaceTempK <= 350
    ) ??
    findMatchingPlanet(
      candidatePool,
      (p) => p.gasFrac < 0.015 && (p.hydrosphere?.coveragePct ?? 0) >= 75
    );

  const icyMatch = findMatchingPlanet(
    candidatePool,
    (p) =>
      p.gasFrac < 0.015 &&
      (p.iceFrac >= 0.25 || (p.planetClass || '').toLowerCase().includes('ice')) &&
      p.surfaceTempK < 220
  );

  if (!terrestrialMatch || !oceanMatch || !icyMatch) {
    throw new Error(
      `Failed to locate all 3 representative worlds: terrestrial=${Boolean(terrestrialMatch)} ocean=${Boolean(oceanMatch)} icy=${Boolean(icyMatch)}`
    );
  }

  // -------------------------------------------------------------------------
  // 6. xenobiology_sample.json (floraGen.ts + fungiGen.ts)
  // -------------------------------------------------------------------------
  const terrSurface = generatePlanetarySurfaceModel(
    terrestrialMatch.planet,
    null,
    terrestrialMatch.zone,
    terrestrialMatch.sys.hierarchy.stars,
    false
  );

  const xenoProfiles = [
    {
      id: 'terrestrial_solar_h2o',
      description: 'Temperate Earth-like terrestrial world around G-type star (with surface biomeGrid)',
      params: {
        seed: terrSurface.seed,
        hasBiosphere: true,
        biosphereDescription:
          terrestrialMatch.planet.hydrosphere?.biosphere ||
          'Complex multicellular terrestrial & marine biosphere',
        systemAgeGyr: terrestrialMatch.sys.step1.age,
        starTeff: terrSurface.starTeff,
        gravityG: terrestrialMatch.planet.gravityG,
        pressureBar: terrestrialMatch.planet.pressureBar ?? 1.0,
        solventKey: terrestrialMatch.planet.hydrosphere?.solvent || 'H2O',
        hasLiquid: terrSurface.hasLiquid,
        coveragePct: terrestrialMatch.planet.hydrosphere?.coveragePct ?? 65,
        surfaceTempK: terrestrialMatch.planet.surfaceTempK,
      },
      withBiomeGrid: terrSurface.biomeGrid,
    },
    {
      id: 'red_dwarf_ir_superearth',
      description: 'High-gravity super-Earth orbiting M4V red dwarf (Near-IR pigments)',
      params: {
        seed: 918273,
        hasBiosphere: true,
        biosphereDescription: 'Dense multicellular photoautotrophic biosphere',
        systemAgeGyr: 6.4,
        starTeff: 3150,
        gravityG: 1.72,
        pressureBar: 2.6,
        solventKey: 'H2O',
        hasLiquid: true,
        hasLand: true,
        coveragePct: 58,
        surfaceTempK: 293,
      },
    },
    {
      id: 'pelagic_global_ocean',
      description: '100% pelagic water-ocean world around F-type star (kelp/marine clades only)',
      params: {
        seed: 445566,
        hasBiosphere: true,
        biosphereDescription: 'Multicellular pelagic marine biosphere',
        systemAgeGyr: 4.9,
        starTeff: 6350,
        gravityG: 0.88,
        pressureBar: 1.45,
        solventKey: 'H2O',
        hasLiquid: true,
        hasLand: false,
        coveragePct: 100,
        surfaceTempK: 299,
      },
    },
    {
      id: 'cryo_ammonia_world',
      description: 'Low-gravity cryogenic NH3-H2O world around K-dwarf',
      params: {
        seed: 773311,
        hasBiosphere: true,
        biosphereDescription: 'Multicellular cryo-ammonia biosphere',
        systemAgeGyr: 5.8,
        starTeff: 4300,
        gravityG: 0.34,
        pressureBar: 1.35,
        solventKey: 'NH3-H2O',
        hasLiquid: true,
        hasLand: true,
        coveragePct: 44,
        surfaceTempK: 204,
      },
    },
    {
      id: 'young_unicellular_microbial',
      description: 'Young 1.4 Gyr world restricted to unicellular stromatolites and yeasts',
      params: {
        seed: 229901,
        hasBiosphere: true,
        biosphereDescription: 'Unicellular microbial mats & stromatolites',
        systemAgeGyr: 1.4,
        starTeff: 5520,
        gravityG: 0.95,
        pressureBar: 0.72,
        solventKey: 'H2O',
        hasLiquid: true,
        hasLand: true,
        coveragePct: 70,
        surfaceTempK: 284,
      },
    },
    {
      id: 'sterile_abiotic_world',
      description: 'Abiotic airless world verifying sterile short-circuit',
      params: {
        seed: 100001,
        hasBiosphere: false,
        biosphereDescription: '',
        systemAgeGyr: 4.5,
        starTeff: 5778,
        gravityG: 0.38,
        pressureBar: 0,
        solventKey: 'None',
        hasLiquid: false,
        hasLand: true,
        coveragePct: 0,
        surfaceTempK: 165,
      },
    },
  ];

  const xenoCases = xenoProfiles.map((profile) => {
    const flora = generatePlantEcosystem({
      ...profile.params,
      biomeGrid: profile.withBiomeGrid,
    });
    const fungi = generateFungiEcosystem({
      ...profile.params,
      biomeGrid: profile.withBiomeGrid,
      plantMulticellular: flora.isMulticellular,
    });
    return {
      id: profile.id,
      description: profile.description,
      input: {
        ...profile.params,
        usedSurfaceBiomeGrid: Boolean(profile.withBiomeGrid),
      },
      flora,
      fungi,
    };
  });

  results.push({
    file: 'xenobiology_sample.json',
    ...writeFixture('xenobiology_sample.json', {
      generators: ['floraGen.generatePlantEcosystem', 'fungiGen.generateFungiEcosystem'],
      cases: xenoCases,
    }),
  });

  // -------------------------------------------------------------------------
  // 7. surface_telemetry.json (surfaceGenMath.ts — terrestrial, ocean, icy)
  // -------------------------------------------------------------------------
  results.push({
    file: 'surface_telemetry.json',
    ...writeFixture('surface_telemetry.json', {
      generator: 'surfaceGenMath.generatePlanetarySurfaceModel + sampleSurfacePoint',
      worlds: [
        extractCompactSurfaceTelemetry(
          'terrestrial_habitable_world',
          terrestrialMatch.sys,
          terrestrialMatch.zone,
          terrestrialMatch.planet
        ),
        extractCompactSurfaceTelemetry(
          'ocean_pelagic_world',
          oceanMatch.sys,
          oceanMatch.zone,
          oceanMatch.planet
        ),
        extractCompactSurfaceTelemetry(
          'icy_cryogenic_world',
          icyMatch.sys,
          icyMatch.zone,
          icyMatch.planet
        ),
      ],
    }),
  });

  // -------------------------------------------------------------------------
  // 8. empires_auto.json (autoCivilizationGen.ts)
  // -------------------------------------------------------------------------
  const civSectorConfig: SectorHexConfig = {
    seed: 9042,
    name: 'Cradle of Civilizations Sector',
    coord: '2419',
    columns: 16,
    rows: 16,
    density: 0.72,
    meanAge: 5.4,
    ageSigma: 1.6,
    ageRange: 5.0,
    metallicityMean: 0.12,
    metallicitySigma: 0.15,
    hasNebula: false,
  };
  const civSectorGrid = generateSectorHexGrid(civSectorConfig);
  const empiresDefaultRates = autoGenerateCivilizationsForSector(
    civSectorGrid.systems,
    civSectorGrid.hyperlanes,
    civSectorConfig.seed
  );
  const empiresHighSpawnRates = autoGenerateCivilizationsForSector(
    civSectorGrid.systems,
    civSectorGrid.hyperlanes,
    civSectorConfig.seed,
    1.0,
    0.5
  );

  results.push({
    file: 'empires_auto.json',
    ...writeFixture('empires_auto.json', {
      generator: 'autoCivilizationGen.autoGenerateCivilizationsForSector',
      sectorConfig: civSectorConfig,
      sectorStats: civSectorGrid.stats,
      habitableSystemIds: civSectorGrid.systems
        .filter((s) => s.candidateHabitable)
        .map((s) => ({
          id: s.id,
          name: s.name,
          coord: s.coord,
          habitableTypes: s.habitableTypes,
        })),
      cases: [
        {
          id: 'default_spawn_rates_50pct_10pct',
          terrestrialSpawnChance: 0.5,
          oceanSpawnChance: 0.1,
          empires: empiresDefaultRates,
        },
        {
          id: 'elevated_spawn_rates_100pct_50pct',
          terrestrialSpawnChance: 1.0,
          oceanSpawnChance: 0.5,
          empires: empiresHighSpawnRates,
        },
      ],
    }),
  });

  // -------------------------------------------------------------------------
  // 9. exports_stellaris_spaceengine.json
  //    (systemFormatExporters.ts, sectorFormatExporters.ts, stellarisScriptImporter.ts)
  // -------------------------------------------------------------------------
  const exportTestSystem = unaryCases[0].output; // Sol Analog
  const binaryExportSystem = binaryCases[0].output; // Alpha Centauri Analog

  const sysSpaceEngineSc = exportSystemAsSpaceEngineSc(exportTestSystem);
  const sysStellarisInit = exportSystemAsStellarisInitializer(exportTestSystem);
  const binStellarisInit = exportSystemAsStellarisInitializer(binaryExportSystem);

  const parsedStellarisSys = parseStellarisInitializerScript(sysStellarisInit);
  const roundTripSysPowerLaw = convertStellarisInitializerToRealisticSystem(
    parsedStellarisSys[0],
    DEFAULT_STELLARIS_IMPORT_CONFIG
  );
  const roundTripSysWithTelemetry = convertStellarisInitializerToRealisticSystem(
    parsedStellarisSys[0],
    {
      ...DEFAULT_STELLARIS_IMPORT_CONFIG,
      preferCommentedStargenTelemetry: true,
    }
  );

  const exportSectorConfig: SectorHexConfig = {
    seed: 5150,
    name: 'Perseus Export Test Sector',
    coord: '1208',
    columns: 6,
    rows: 6,
    density: 0.45,
    meanAge: 4.8,
    ageSigma: 1.8,
    metallicityMean: 0.05,
    metallicitySigma: 0.18,
    hasNebula: true,
  };
  const exportSectorGrid = generateSectorHexGrid(exportSectorConfig);
  const exportSectorEmpires = autoGenerateCivilizationsForSector(
    exportSectorGrid.systems,
    exportSectorGrid.hyperlanes,
    exportSectorConfig.seed,
    1.0,
    1.0
  );

  const sectorStellarisTxt = exportSectorAsStellarisStaticGalaxy(
    exportSectorGrid,
    exportSectorEmpires,
    false
  );
  const sectorSpaceEngineSc = exportSectorAsSpaceEngineSc(exportSectorGrid);
  const sectorStellarisRoundTrip = parseImportedSectorData(sectorStellarisTxt);

  // Note: exportSectorAsZookJson stamps wall-clock `exportedAt: new Date().toISOString()`
  // (src/core/export/sectorFormatExporters.ts:65). Verify round-trip parse and normalize
  // ONLY that envelope timestamp so the golden fixture remains 100% deterministic.
  const rawZookSectorJson = exportSectorAsZookJson(
    exportSectorGrid,
    exportSectorEmpires,
    exportSectorEmpires[0]?.id ?? null
  );
  const zookJsonRoundTrip = parseImportedSectorData(rawZookSectorJson);

  results.push({
    file: 'exports_stellaris_spaceengine.json',
    ...writeFixture('exports_stellaris_spaceengine.json', {
      generators: [
        'systemFormatExporters.exportSystemAsSpaceEngineSc',
        'systemFormatExporters.exportSystemAsStellarisInitializer',
        'stellarisScriptImporter.parseStellarisInitializerScript',
        'stellarisScriptImporter.convertStellarisInitializerToRealisticSystem',
        'sectorFormatExporters.exportSectorAsStellarisStaticGalaxy',
        'sectorFormatExporters.exportSectorAsSpaceEngineSc',
        'sectorFormatExporters.exportSectorAsZookJson',
        'sectorFormatExporters.parseImportedSectorData',
      ],
      systemExports: {
        unaryInputParams: exportTestSystem.step1,
        spaceEngineSc: sysSpaceEngineSc,
        stellarisInitializerTxt: sysStellarisInit,
        binaryInputParams: binaryExportSystem.step1,
        binaryStellarisInitializerTxt: binStellarisInit,
      },
      stellarisSystemRoundTrip: {
        parsedInitializer: parsedStellarisSys[0],
        reconstructedDefaultConfig: roundTripSysPowerLaw,
        reconstructedWithCommentTelemetry: roundTripSysWithTelemetry,
      },
      sectorExportsAndRoundTrip: {
        inputConfig: exportSectorConfig,
        empiresCount: exportSectorEmpires.length,
        stellarisStaticGalaxyTxt: sectorStellarisTxt,
        spaceEngineSectorSc: sectorSpaceEngineSc,
        stellarisStaticGalaxyRoundTripSummary: {
          sourceFormat: sectorStellarisRoundTrip.sourceFormat,
          config: sectorStellarisRoundTrip.config,
          stats: sectorStellarisRoundTrip.gridData.stats,
          systemCount: sectorStellarisRoundTrip.gridData.systems.length,
          hyperlaneCount: sectorStellarisRoundTrip.gridData.hyperlanes.length,
          firstThreeSystems: sectorStellarisRoundTrip.gridData.systems.slice(0, 3).map((s) => ({
            id: s.id,
            name: s.name,
            coord: s.coord,
            x: s.x,
            y: s.y,
            primaryClass: s.primaryClass,
            nStars: s.nStars,
            planetCount: s.planetCount,
          })),
        },
        zookJsonRoundTripSummary: {
          sourceFormat: zookJsonRoundTrip.sourceFormat,
          config: zookJsonRoundTrip.config,
          stats: zookJsonRoundTrip.gridData.stats,
          empiresCount: zookJsonRoundTrip.empires?.length ?? 0,
          activeEmpireId: zookJsonRoundTrip.activeEmpireId ?? null,
        },
      },
    }),
  });

  console.log('Captured deterministic parity fixtures:');
  for (const r of results) {
    console.log(`  ${r.file.padEnd(36)} ${String(r.bytes).padStart(10)} bytes  sha256=${r.sha256}`);
  }
}

main();
