/**
 * Zook Astro: Early Space Age — Initial Year 2000 Campaign Factory
 *
 * Seeds Earth with realistic multi-faction starting Voronoi districts and a
 * shared LEO orbital zone so players immediately see orbital control shares,
 * Act I habitability gating, and Earth's strategic depletion curve.
 */

import type { RealisticStarSystemResult } from '../../core/data/starSystemData';
import { emptyResourceMap, recalculateOrbitalControlShares, runMonthlyEconomy } from './economyTick';
import type { FactionState, GameState, TickMode } from './types';
import { adaptStarSystemToGameWorld, buildSolSystemModel } from './worldCoreAdapter';

export interface CreateGameOptions {
  seed?: number;
  tickMode?: TickMode;
  customSystem?: RealisticStarSystemResult;
}

export function createInitialGameState(options: CreateGameOptions = {}): GameState {
  const seed = options.seed ?? 2000;
  const tickMode: TickMode = options.tickMode ?? 'wego';
  const starSystem = options.customSystem ?? buildSolSystemModel();
  const world = adaptStarSystemToGameWorld(starSystem, seed);

  const player: FactionState = {
    id: 'terran_coalition',
    name: 'Terran Coalition',
    shortName: 'TRC',
    colorHex: '#58c4ff',
    isPlayer: true,
    resources: {
      ...emptyResourceMap(),
      ice: 95,
      gas: 55,
      organics: 75,
      silicates: 95,
      metals: 95,
      energy: 110,
      food: 85,
      polymers: 55,
      alloys: 85,
      electronics: 60,
      actinides: 26,
      lanthanides: 36,
      nobleGases: 18,
    },
    netFlow: emptyResourceMap(),
    shippingTaxLastMonth: { ice: 0, energy: 0 },
    unlockedTechs: [],
    activeTech: { techId: 'lunar_isru', progress: 0, cost: 65 },
    researchPerMonth: 12,
    diplomacy: {
      eurasian_directorate: { trust: 48, treatyActive: false, blockaded: false },
      pacific_syndicate: { trust: 52, treatyActive: false, blockaded: false },
    },
    buyoutPressure: {
      eurasian_directorate: 0,
      pacific_syndicate: 0,
    },
    ftlProject: null,
  };

  const eurasia: FactionState = {
    id: 'eurasian_directorate',
    name: 'Eurasian Directorate',
    shortName: 'EUD',
    colorHex: '#f5b84c',
    isPlayer: false,
    resources: {
      ...emptyResourceMap(),
      ice: 75,
      gas: 45,
      organics: 60,
      silicates: 80,
      metals: 80,
      energy: 90,
      food: 70,
      polymers: 42,
      alloys: 68,
      electronics: 45,
      actinides: 20,
      lanthanides: 24,
      nobleGases: 12,
    },
    netFlow: emptyResourceMap(),
    shippingTaxLastMonth: { ice: 0, energy: 0 },
    unlockedTechs: [],
    activeTech: null,
    researchPerMonth: 8,
    diplomacy: {
      terran_coalition: { trust: 48, treatyActive: false, blockaded: false },
      pacific_syndicate: { trust: 42, treatyActive: false, blockaded: false },
    },
    buyoutPressure: {},
    ftlProject: null,
  };

  const pacific: FactionState = {
    id: 'pacific_syndicate',
    name: 'Pacific Syndicate',
    shortName: 'PAC',
    colorHex: '#4fd6a2',
    isPlayer: false,
    resources: {
      ...emptyResourceMap(),
      ice: 70,
      gas: 42,
      organics: 62,
      silicates: 78,
      metals: 74,
      energy: 86,
      food: 68,
      polymers: 44,
      alloys: 64,
      electronics: 48,
      actinides: 16,
      lanthanides: 22,
      nobleGases: 14,
    },
    netFlow: emptyResourceMap(),
    shippingTaxLastMonth: { ice: 0, energy: 0 },
    unlockedTechs: [],
    activeTech: null,
    researchPerMonth: 8,
    diplomacy: {
      terran_coalition: { trust: 52, treatyActive: false, blockaded: false },
      eurasian_directorate: { trust: 42, treatyActive: false, blockaded: false },
    },
    buyoutPressure: {},
    ftlProject: null,
  };

  const home = world.bodies.find((b) => b.id === world.homeworldId);
  const landCells = home ? home.voronoiCells.filter((c) => !c.isOcean) : [];
  if (home && landCells.length >= 9) {
    // Player starting cells on Earth (continental land only)
    landCells[0].ownerFactionId = player.id;
    landCells[0].district = 'spaceport';
    landCells[1].ownerFactionId = player.id;
    landCells[1].district = 'urban_research';
    landCells[2].ownerFactionId = player.id;
    landCells[2].district = 'extraction';
    landCells[3].ownerFactionId = player.id;
    landCells[3].district = 'energy';
    landCells[4].ownerFactionId = player.id;
    landCells[4].district = 'alloys';

    // Rival starting cells (leaving dozens of open land Voronoi tiles to contest!)
    landCells[5].ownerFactionId = eurasia.id;
    landCells[5].district = 'extraction';
    landCells[6].ownerFactionId = eurasia.id;
    landCells[6].district = 'energy';

    landCells[7].ownerFactionId = pacific.id;
    landCells[7].district = 'extraction';
    landCells[8].ownerFactionId = pacific.id;
    landCells[8].district = 'urban_research';

    // Immediate visible orbital infrastructure split in Earth LEO
    home.orbitalZone.slots[0].ownerFactionId = player.id;
    home.orbitalZone.slots[0].module = 'sensor_relay';
    home.orbitalZone.slots[1].ownerFactionId = eurasia.id;
    home.orbitalZone.slots[1].module = 'sensor_relay';
  }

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
    factions: [player, eurasia, pacific],
    fleets: [
      {
        id: 'fl-init-1',
        name: 'TRC Columbia Shuttle',
        factionId: player.id,
        shipClass: 'shuttle',
        bodyId: world.homeworldId,
        targetBodyId: null,
        transitMonthsRemaining: 0,
        transitTotalMonths: 0,
        hull: 45,
        maxHull: 45,
        attack: 6,
        defense: 5,
        canEnterAtmosphere: true,
        isFtl: false,
      },
      {
        id: 'fl-init-2',
        name: 'EUD Soyuz Patrol',
        factionId: eurasia.id,
        shipClass: 'shuttle',
        bodyId: world.homeworldId,
        targetBodyId: null,
        transitMonthsRemaining: 0,
        transitTotalMonths: 0,
        hull: 45,
        maxHull: 45,
        attack: 6,
        defense: 5,
        canEnterAtmosphere: true,
        isFtl: false,
      },
    ],
    shipQueue: [],
    pendingOrders: [],
    eventLog: [
      {
        id: 'ev-init',
        kind: 'diplomacy',
        month: 0,
        title: 'Year 2000: Early Space Age Begins',
        detail:
          'Act I baseline active (192–432 K, ≤2.03 bar). Expand to Moon & Mars before Earth lanthanides deplete.',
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
  };

  recalculateOrbitalControlShares(state);
  // Seed initial netFlow readout without advancing month 0 stockpiles
  const preview = JSON.parse(JSON.stringify(state)) as GameState;
  runMonthlyEconomy(preview);
  for (let i = 0; i < state.factions.length; i++) {
    state.factions[i].netFlow = preview.factions[i].netFlow;
    state.factions[i].researchPerMonth = preview.factions[i].researchPerMonth;
  }

  return state;
}
