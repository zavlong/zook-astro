/**
 * Zook Astro: Early Space Age — Initial Year 2000 Campaign Factory
 *
 * Uses real Year-2000 nations/blocs (USA, EU, RUS, CHN, JPN, IND) anchored to
 * exact Earth Voronoi cities with shared LEO orbital presence, Act I habitability
 * gating, and Earth's strategic depletion curve.
 */

import type { RealisticStarSystemResult } from '../../core/data/starSystemData';
import {
  createDefaultShipDesigns,
  createDefaultStationDesigns,
  EMPIRE_PRESETS,
} from './designerCatalog';
import { emptyResourceMap, recalculateOrbitalControlShares, runMonthlyEconomy } from './economyTick';
import { seedEarthSovereignTiles } from './homeworldRules';
import { seedInitialEarthSpheres } from './sphereOfInfluence';
import { seedInitialLocalStockpiles } from './localLogistics';
import { getBaseShipSpeedAU } from './fleetTransit';
import type {
  EmpireEmblemId,
  EmpireTraitId,
  FactionState,
  GameState,
  TickMode,
} from './types';
import { adaptStarSystemToGameWorld, buildSolSystemModel } from './worldCoreAdapter';

export interface CustomEmpireSetup {
  presetId?: string;
  name?: string;
  shortName?: string;
  colorHex?: string;
  secondaryColorHex?: string;
  emblem?: EmpireEmblemId;
  traits?: EmpireTraitId[];
}

export interface CreateGameOptions {
  seed?: number;
  tickMode?: TickMode;
  customSystem?: RealisticStarSystemResult;
  playerEmpire?: CustomEmpireSetup;
}

export function createInitialGameState(options: CreateGameOptions = {}): GameState {
  const seed = options.seed ?? 2000;
  const tickMode: TickMode = options.tickMode ?? 'wego';
  const starSystem = options.customSystem ?? buildSolSystemModel();
  const world = adaptStarSystemToGameWorld(starSystem, seed);

  const playerPresetId = options.playerEmpire?.presetId ?? 'usa';

  const factions: FactionState[] = EMPIRE_PRESETS.map((preset) => {
    const isPlayer = preset.id === playerPresetId;
    const custom = isPlayer ? options.playerEmpire : undefined;

    const diplomacy: FactionState['diplomacy'] = {};
    const buyoutPressure: Record<string, number> = {};
    for (const other of EMPIRE_PRESETS) {
      if (other.id === preset.id) continue;
      const friendlyPair =
        (preset.id === 'usa' && (other.id === 'eu' || other.id === 'jpn')) ||
        (preset.id === 'eu' && (other.id === 'usa' || other.id === 'jpn')) ||
        (preset.id === 'jpn' && (other.id === 'usa' || other.id === 'eu'));
      diplomacy[other.id] = {
        trust: friendlyPair ? 58 : 44,
        treatyActive: false,
        blockaded: false,
      };
      if (isPlayer) buyoutPressure[other.id] = 0;
    }

    return {
      id: preset.id,
      name: custom?.name?.trim() || preset.name,
      shortName: (custom?.shortName?.trim() || preset.shortName).toUpperCase().slice(0, 4),
      colorHex: custom?.colorHex || preset.colorHex,
      secondaryColorHex: custom?.secondaryColorHex || preset.secondaryColorHex,
      emblem: custom?.emblem || preset.emblem,
      traits: custom?.traits && custom.traits.length > 0 ? [...custom.traits] : [...preset.traits],
      isPlayer,
      resources: {
        ...emptyResourceMap(),
        population: isPlayer ? 45 : 35,
        money: isPlayer ? 160 : 120,
        water: isPlayer ? 95 : 70,
        ammonia: isPlayer ? 65 : 50,
        oxygen: isPlayer ? 90 : 72,
        gas: isPlayer ? 35 : 28,
        organics: isPlayer ? 75 : 60,
        silicates: isPlayer ? 95 : 78,
        metals: isPlayer ? 95 : 76,
        energy: isPlayer ? 110 : 88,
        food: isPlayer ? 85 : 68,
        polymers: isPlayer ? 55 : 42,
        alloys: isPlayer ? 85 : 66,
        electronics: isPlayer ? 60 : 46,
        actinides: isPlayer ? 26 : 18,
        lanthanides: isPlayer ? 36 : 22,
        nobleGases: isPlayer ? 18 : 12,
      },
      netFlow: emptyResourceMap(),
      shippingTaxLastMonth: { water: 0, energy: 0 },
      unlockedTechs: [],
      activeTechs: isPlayer
        ? {
            physics: { techId: 'orbital_optics', progress: 0, cost: 40 },
            materials: { techId: 'lunar_isru', progress: 0, cost: 50 },
            engineering: { techId: 'modular_spaceports', progress: 0, cost: 55 },
            mathematics: { techId: 'orbital_astrodynamics', progress: 0, cost: 45 },
            biology: { techId: 'hydroponic_cultivars', progress: 0, cost: 40 },
          }
        : {
            physics: null,
            materials: null,
            engineering: null,
            mathematics: null,
            biology: null,
          },
      researchPerMonth: isPlayer
        ? { physics: 4, materials: 4, engineering: 4, mathematics: 4, biology: 4 }
        : { physics: 3, materials: 3, engineering: 3, mathematics: 3, biology: 3 },
      diplomacy,
      buyoutPressure,
      ftlProject: null,
      homeworldGravityG: Math.round((world.bodies.find((b) => b.id === world.homeworldId)?.gravityG ?? 1.0) * 100) / 100,
    };
  });

  const home = world.bodies.find((b) => b.id === world.homeworldId);
  if (home) {
    // Assign each real Year-2000 nation to its authentic Earth anchor cities
    const landCells = home.voronoiCells.filter((c) => !c.isOcean);
    let fallbackCursor = 0;

    for (const preset of EMPIRE_PRESETS) {
      for (const spec of preset.startingCities) {
        let cell = home.voronoiCells.find(
          (c) => !c.isOcean && c.name.toLowerCase() === spec.name.toLowerCase() && !c.ownerFactionId
        );
        if (!cell) {
          // Procedural homeworld fallback
          while (fallbackCursor < landCells.length && landCells[fallbackCursor].ownerFactionId) {
            fallbackCursor++;
          }
          cell = landCells[fallbackCursor];
        }
        if (cell) {
          cell.ownerFactionId = preset.id;
          cell.district = spec.district;
        }
      }
    }

    // Saturate all remaining non-ocean Earth tiles as built-up sovereign nations (Sphere targets)
    seedEarthSovereignTiles(home, seed);
    seedInitialEarthSpheres(home);

    // Seed USA's starting nuclear station (Diablo Nuclear Station) on Los Angeles
    // so Earth's local starting energy/actinide balance is realistic & self-contained.
    const laCell = home.voronoiCells.find(
      (c) => !c.isOcean && c.ownerFactionId === 'usa' && c.name.toLowerCase() === 'los angeles'
    );
    if (laCell) {
      const laDir = laCell.localDir ?? laCell.dir;
      laCell.surfacePins = [
        ...(laCell.surfacePins ?? []),
        {
          id: 'init-fission-la',
          cellId: laCell.id,
          factionId: 'usa',
          kind: 'fission_plant',
          label: 'Diablo Nuclear Station',
          localDir: [laDir[0], laDir[1], laDir[2]],
          lat: laCell.lat,
          lon: laCell.lon,
          radiusRad: 360 / 637_100,
          isManual: false,
          locked: false,
          deltaMW: 22,
          deltaPopCap: 0,
          deltaUpkeep: 3.0,
          constructionDaysTotal: 0,
          constructionDaysRemaining: 0,
        },
      ];
    }

    // Immediate visible orbital infrastructure split in Earth LEO (ISS-era USA + RUS)
    if (home.orbitalZone.slots[0]) {
      home.orbitalZone.slots[0].ownerFactionId = 'usa';
      home.orbitalZone.slots[0].module = 'sensor_relay';
      home.orbitalZone.slots[0].roleIcon = 'sensor_relay';
      home.orbitalZone.slots[0].designName = 'Orbital Telemetry Hub';
    }
    if (home.orbitalZone.slots[1]) {
      home.orbitalZone.slots[1].ownerFactionId = 'rus';
      home.orbitalZone.slots[1].module = 'sensor_relay';
      home.orbitalZone.slots[1].roleIcon = 'sensor_relay';
      home.orbitalZone.slots[1].designName = 'Mir-II Relay';
    }
  }

  const playerFaction = factions.find((f) => f.isPlayer) ?? factions[0];

  const state: GameState = {
    seed,
    systemName: world.systemName,
    startYear: 2000,
    month: 0,
    act: 1,
    tickMode,
    homeworldId: world.homeworldId,
    homeworldTempK: world.homeworldTempK,
    homeworldPressureBar: world.homeworldPressureBar,
    homeworldDepletion: {
      lanthanideReserveFrac: 1.0,
      actinideReserveFrac: 1.0,
      nobleGasReserveFrac: 0.9,
      cumulativeStrategicExtracted: 0,
      phaseLabel: 'Abundant Baseline',
      milestonesTriggered: [],
    },
    starSystem,
    bodies: world.bodies,
    factions,
    fleets: [
      {
        id: 'fl-init-usa',
        name: 'USA Atlantis Shuttle',
        factionId: 'usa',
        shipClass: 'shuttle',
        bodyId: world.homeworldId,
        spacePos: null,
        targetBodyId: null,
        targetSpacePos: null,
        waypoints: [],
        speedAUPerMonth: getBaseShipSpeedAU('shuttle'),
        hull: 45,
        maxHull: 45,
        attack: 6,
        defense: 5,
        canEnterAtmosphere: true,
        isFtl: false,
      },
      {
        id: 'fl-init-usa-2',
        name: 'USA Discovery Ferry',
        factionId: 'usa',
        shipClass: 'lander',
        bodyId: world.homeworldId,
        spacePos: null,
        targetBodyId: null,
        targetSpacePos: null,
        waypoints: [],
        speedAUPerMonth: getBaseShipSpeedAU('lander'),
        hull: 35,
        maxHull: 35,
        attack: 4,
        defense: 4,
        canEnterAtmosphere: true,
        isFtl: false,
      },
      {
        id: 'fl-init-rus',
        name: 'RUS Soyuz Patrol',
        factionId: 'rus',
        shipClass: 'shuttle',
        bodyId: world.homeworldId,
        spacePos: null,
        targetBodyId: null,
        targetSpacePos: null,
        waypoints: [],
        speedAUPerMonth: getBaseShipSpeedAU('shuttle'),
        hull: 45,
        maxHull: 45,
        attack: 6,
        defense: 5,
        canEnterAtmosphere: true,
        isFtl: false,
      },
      {
        id: 'fl-init-chn',
        name: 'CHN Shenzhou Ferry',
        factionId: 'chn',
        shipClass: 'shuttle',
        bodyId: world.homeworldId,
        spacePos: null,
        targetBodyId: null,
        targetSpacePos: null,
        waypoints: [],
        speedAUPerMonth: getBaseShipSpeedAU('shuttle'),
        hull: 45,
        maxHull: 45,
        attack: 6,
        defense: 5,
        canEnterAtmosphere: true,
        isFtl: false,
      },
    ],
    shipQueue: [],
    shipDesigns: createDefaultShipDesigns(),
    stationDesigns: createDefaultStationDesigns(),
    pendingOrders: [],
    eventLog: [
      {
        id: 'ev-init',
        kind: 'diplomacy',
        month: 0,
        title: `Year 2000: ${playerFaction.name} Enters Orbit`,
        detail: 'Act I habitability active (192–432 K, ≤2.03 bar).',
        bodyId: world.homeworldId,
      },
    ],
    lastTickEvents: [],
    victory: {
      achieved: false,
      winnerFactionId: null,
      path: null,
      month: null,
      unificationProgress: { allyPct: 60, buyPct: 0, conquerPct: 32, ftlPct: 16 },
    },
    nextEntitySeq: 100,
    tradeRoutes: [],
    autoBuildTradeFreighters: false,
  };

  seedInitialLocalStockpiles(state);
  recalculateOrbitalControlShares(state);
  const preview = JSON.parse(JSON.stringify(state)) as GameState;
  runMonthlyEconomy(preview);
  for (let i = 0; i < state.factions.length; i++) {
    state.factions[i].netFlow = preview.factions[i].netFlow;
    state.factions[i].researchPerMonth = { ...preview.factions[i].researchPerMonth };
  }

  return state;
}
