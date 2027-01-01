import { describe, expect, it } from 'vitest';
import { DISTRICTS, RESOURCE_KEYS } from './catalog';
import { computeShipDesignStats } from './designerCatalog';
import { runMonthlyEconomy } from './economyTick';
import { canBuildShipAtBody } from './habitabilityRules';
import { createInitialGameState } from './initialState';
import {
  buildMacroRoadLink,
  canAffordAtTile,
  computeBodyLocalStockpile,
  computeResourceStockpileByDepot,
  createZeroStockpile,
  getBodyVirtualShuttleLink,
  getOrBuildPlanetLogisticsNetwork,
  getTileSpaceportTier,
  invalidatePlanetLogisticsCache,
  recomputeEmpireResourcesFromLocalStockpiles,
  SPACEPORT_TIER_SPECS,
  syncVirtualOrbitalShuttleTransfers,
} from './localLogistics';
import { replaceDistrictWithRefund } from './orderEscrow';
import {
  applySimCityTerraformWithEscrow,
  placeSimCityRoadWithEscrow,
  placeSimCityUtilityWithEscrow,
} from './simCityEngine';
import {
  advanceTradeRoutesTick,
  createTradeRoute,
  evaluateTradeRoute,
  setAutoBuildTradeFreighters,
} from './tradeRoutes';
import type { GameState } from './types';

function makeLocalSum(state: GameState, factionId: string, key: (typeof RESOURCE_KEYS)[number]): number {
  let sum = 0;
  for (const b of state.bodies) {
    for (const c of b.voronoiCells) {
      if (c.ownerFactionId === factionId && c.localStockpile) {
        sum += c.localStockpile[key] ?? 0;
      }
    }
    const orb = b.orbitalStockpiles?.[factionId];
    if (orb) sum += orb[key] ?? 0;
  }
  return Math.round(sum * 100) / 100;
}

describe('Local Stockpiles, Road Distribution, T1 Landing Pad & Automated Trade Routes', () => {
  it('enforces exact empire rollup and isolates off-world tiles without roads or pads', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;

    // Exact read-only rollup invariant on initial state
    for (const k of RESOURCE_KEYS) {
      expect(player.resources[k]).toBeCloseTo(makeLocalSum(state, player.id, k), 1);
    }

    // Top-bar depot breakdown returns Earth depot(s)
    const alloyDepots = computeResourceStockpileByDepot(state, player.id, 'alloys');
    expect(alloyDepots.length).toBeGreaterThan(0);
    expect(alloyDepots.reduce((s, d) => s + d.amount, 0)).toBeCloseTo(player.resources.alloys, 1);

    // An isolated Mars colony with ZERO local alloys cannot draw Earth's alloys!
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const marsCell = mars.voronoiCells.find((c) => !c.isOcean)!;
    marsCell.ownerFactionId = player.id;
    marsCell.localStockpile = createZeroStockpile();
    marsCell.roadLinkedNeighborIds = [];
    invalidatePlanetLogisticsCache(mars.id);

    expect(player.resources.alloys).toBeGreaterThan(50);
    expect(canAffordAtTile(state, mars, marsCell, player.id, DISTRICTS.alloys.cost)).toBe(false);

    // Give Mars tile local alloys -> now it can afford locally!
    marsCell.localStockpile.metals = 40;
    marsCell.localStockpile.silicates = 40;
    marsCell.localStockpile.energy = 40;
    recomputeEmpireResourcesFromLocalStockpiles(state);
    expect(canAffordAtTile(state, mars, marsCell, player.id, DISTRICTS.alloys.cost)).toBe(true);
  });

  it('merges adjacent owned tiles via macro road links and balances surpluses/deficits on ticks', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const cellA = mars.voronoiCells.find((c) => !c.isOcean && c.neighbors.length > 0)!;
    const cellB = cellA.neighbors
      .map((si) => mars.voronoiCells.find((c) => c.siteIndex === si))
      .find((c) => c && !c.isOcean && c.id !== cellA.id)!;

    cellA.ownerFactionId = player.id;
    cellB.ownerFactionId = player.id;
    cellA.localStockpile = { ...createZeroStockpile(), alloys: 50, silicates: 30, water: 60, money: 50 };
    cellB.localStockpile = { ...createZeroStockpile(), alloys: 0, silicates: 0, water: 0, money: 50 };
    mars.logisticsGraphVersion = (mars.logisticsGraphVersion ?? 0) + 1;
    invalidatePlanetLogisticsCache(mars.id);
    recomputeEmpireResourcesFromLocalStockpiles(state);

    // Before road link: 2 separate isolated networks
    const netBefore = getOrBuildPlanetLogisticsNetwork(mars, player.id, state);
    expect(netBefore.components.length).toBe(2);
    expect(netBefore.cellToComp.get(cellB.id)!.isIsolated).toBe(true);

    // Link via macro road -> merges into 1 shared ground distribution network
    const linked = buildMacroRoadLink(state, player.id, mars.id, cellA.id, cellB.id);
    const lMars = linked.bodies.find((b) => b.id === mars.id)!;
    const netAfter = getOrBuildPlanetLogisticsNetwork(lMars, player.id, linked);
    expect(netAfter.components.length).toBe(1);
    expect(netAfter.components[0].cellIds).toHaveLength(2);

    // Monthly tick automatically balances physical water surplus/deficit across both tiles
    runMonthlyEconomy(linked);
    const lA = lMars.voronoiCells.find((c) => c.id === cellA.id)!;
    const lB = lMars.voronoiCells.find((c) => c.id === cellB.id)!;
    expect(lB.localStockpile!.water).toBeGreaterThan(20);
    expect(Math.abs(lA.localStockpile!.water - lB.localStockpile!.water)).toBeLessThan(1.5);
  });

  it('adds T1 Landing Pad (starting tech) with lower throughput than T2/T3 Spaceports', () => {
    expect(DISTRICTS.landing_pad).toBeDefined();
    expect(DISTRICTS.landing_pad.requiresTech).toBeUndefined();
    expect(DISTRICTS.landing_pad.cost.alloys!).toBeLessThan(DISTRICTS.spaceport.cost.alloys!);
    expect(DISTRICTS.landing_pad.inputs.energy!).toBeLessThan(DISTRICTS.spaceport.inputs.energy!);
    expect(SPACEPORT_TIER_SPECS[1].cargoThroughputPerMo).toBeLessThan(
      SPACEPORT_TIER_SPECS[2].cargoThroughputPerMo
    );
    expect(SPACEPORT_TIER_SPECS[2].cargoThroughputPerMo).toBeLessThan(
      SPACEPORT_TIER_SPECS[3].cargoThroughputPerMo
    );

    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const cell = mars.voronoiCells.find((c) => !c.isOcean)!;
    cell.ownerFactionId = player.id;
    cell.district = null;

    // Without pad or spaceport: blocked from launching ships and non-road trade
    expect(getTileSpaceportTier(cell, mars, player, state).tier).toBe(0);
    expect(canBuildShipAtBody('lander', mars, player.id).allowed).toBe(false);

    // With T1 Landing Pad: allows light ships (lander/shuttle), NOT heavy freighter
    cell.district = 'landing_pad';
    expect(getTileSpaceportTier(cell, mars, player, state).tier).toBe(1);
    expect(canBuildShipAtBody('lander', mars, player.id).allowed).toBe(true);
    expect(canBuildShipAtBody('shuttle', mars, player.id).allowed).toBe(true);
    expect(canBuildShipAtBody('freighter', mars, player.id).allowed).toBe(false);

    // With T2 Spaceport (+ modular_spaceports -> T3)
    cell.district = 'spaceport';
    expect(getTileSpaceportTier(cell, mars, player, state).tier).toBe(2);
    player.unlockedTechs.push('modular_spaceports');
    expect(getTileSpaceportTier(cell, mars, player, state).tier).toBe(3);
  });

  it('auto-assigns idle haulers, physically transfers cargo/fuel, and respects auto-build toggle', () => {
    let state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const earthPort = earth.voronoiCells.find((c) => c.ownerFactionId === player.id && c.district === 'spaceport')!;
    const marsCell = mars.voronoiCells.find((c) => !c.isOcean)!;
    marsCell.ownerFactionId = player.id;
    marsCell.district = 'landing_pad';
    marsCell.localStockpile = { ...createZeroStockpile(), gas: 40, oxygen: 40, energy: 40 };
    earthPort.localStockpile = {
      ...createZeroStockpile(),
      alloys: 120,
      gas: 80,
      oxygen: 80,
      energy: 80,
    };
    mars.logisticsGraphVersion = (mars.logisticsGraphVersion ?? 0) + 1;
    invalidatePlanetLogisticsCache();
    recomputeEmpireResourcesFromLocalStockpiles(state);

    // Ensure no auto-build by default
    expect(state.autoBuildTradeFreighters).toBe(false);
    const startEarthAlloys = earthPort.localStockpile!.alloys;

    state = createTradeRoute(state, player.id, {
      origin: { bodyId: earth.id, cellId: earthPort.id, kind: 'tile' },
      destination: { bodyId: mars.id, cellId: marsCell.id, kind: 'tile' },
      resources: ['alloys'],
      originReserve: 10,
      destinationTarget: 80,
    });

    const route = state.tradeRoutes![0];
    expect(route.assignedFleetIds.length).toBe(1);
    const assignedShip = state.fleets.find((f) => f.id === route.assignedFleetIds[0])!;
    expect(assignedShip.tradeAssignment?.phase).toBe('to_destination');
    expect(assignedShip.tradeAssignment?.cargoUnits).toBeGreaterThan(0);

    // Cargo physically LEFT origin stockpile on departure!
    const afterDepartEarth = state.bodies
      .find((b) => b.id === earth.id)!
      .voronoiCells.find((c) => c.id === earthPort.id)!;
    expect(afterDepartEarth.localStockpile!.alloys).toBeLessThan(startEarthAlloys);

    // Simulate ship arriving at Mars -> cargo physically deposits on destination!
    const cargoSent = assignedShip.tradeAssignment!.cargoUnits;
    const arrivedState: GameState = {
      ...state,
      fleets: state.fleets.map((f) =>
        f.id === assignedShip.id
          ? { ...f, bodyId: mars.id, targetBodyId: null, targetSpacePos: null, spacePos: null }
          : f
      ),
    };
    const delivered = advanceTradeRoutesTick(arrivedState, 1).state;
    const marsAfter = delivered.bodies
      .find((b) => b.id === mars.id)!
      .voronoiCells.find((c) => c.id === marsCell.id)!;
    expect(marsAfter.localStockpile!.alloys).toBeCloseTo(cargoSent, 1);
    expect(delivered.tradeRoutes![0].totalDelivered).toBeCloseTo(cargoSent, 1);

    // Test auto-build toggle: remove idle ships, toggle ON, create second route -> queues ship!
    const noShips: GameState = {
      ...delivered,
      fleets: delivered.fleets.filter((f) => f.factionId !== player.id),
      tradeRoutes: [],
    };
    const toggledOn = setAutoBuildTradeFreighters(noShips, true);
    const withAutoBuild = createTradeRoute(toggledOn, player.id, {
      origin: { bodyId: earth.id, cellId: earthPort.id, kind: 'tile' },
      destination: { bodyId: mars.id, cellId: marsCell.id, kind: 'tile' },
      resources: ['alloys'],
      originReserve: 10,
      destinationTarget: 80,
    });
    expect(withAutoBuild.shipQueue.some((sq) => Boolean(sq.autoTradeRouteId))).toBe(true);
  });

  it('flags early chemical Earth-gravity Ice hauling as Net Negative Route (fuel > cargo)', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    const jupiter = state.bodies.find((b) => b.name === 'Jupiter' || b.isGasOrIceGiant) ?? state.bodies.find((b) => b.orbitAU > 3)!;
    const earthPort = earth.voronoiCells.find((c) => c.ownerFactionId === player.id && c.district === 'spaceport')!;

    // Early chemical Hydrox shuttle lifting Ice out of 1.0g Earth to outer system -> Net Negative!
    const chemShuttle = computeShipDesignStats(
      'shuttle',
      { propulsion: 'hydrox_bell', power: 'solar_wings', cargo: 'payload_pod', sensors: 'optical_mast', weapons: 'whipple_plate' },
      'ChemShuttle',
      'des-chem-sh'
    );
    state.shipDesigns.push(chemShuttle);
    const chemEv = evaluateTradeRoute(
      {
        factionId: player.id,
        origin: { bodyId: earth.id, cellId: earthPort.id, kind: 'tile' },
        destination: { bodyId: jupiter.id, cellId: null, kind: 'orbital' },
        preferredDesignId: chemShuttle.id,
        assignedFleetIds: [],
      },
      state
    );
    expect(chemEv.netNegativeFuelWarning).toBe(true);
    expect(chemEv.warningReason).toBe('Net Negative Route (fuel > cargo)');

    // Orbital Fusion Bulk Freighter between zero-g orbital depots -> Net Positive!
    const fusionFreighter = computeShipDesignStats(
      'freighter',
      { propulsion: 'fusion_torch', power: 'compact_fission', cargo: 'cargo_bay', sensors: 'optical_mast', weapons: 'whipple_plate' },
      'FusionHauler',
      'des-fus-fr'
    );
    state.shipDesigns.push(fusionFreighter);
    const fusEv = evaluateTradeRoute(
      {
        factionId: player.id,
        origin: { bodyId: earth.id, cellId: null, kind: 'orbital' },
        destination: { bodyId: jupiter.id, cellId: null, kind: 'orbital' },
        preferredDesignId: fusionFreighter.id,
        assignedFleetIds: [],
      },
      state
    );
    expect(fusEv.netNegativeFuelWarning).toBe(false);
  });

  it('uses Orbital Stations as automatic surface-to-orbit shuttle hubs for large zero-g freighters', () => {
    let state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const earthPort = earth.voronoiCells.find((c) => c.ownerFactionId === player.id && c.district === 'spaceport')!;
    const marsCell = mars.voronoiCells.find((c) => !c.isOcean)!;

    marsCell.ownerFactionId = player.id;
    marsCell.district = 'landing_pad';
    marsCell.localStockpile = { ...createZeroStockpile(), energy: 40, gas: 20, oxygen: 20 };
    earthPort.localStockpile = { ...createZeroStockpile(), alloys: 120, gas: 120, oxygen: 120, energy: 120 };
    mars.orbitalZone.slots.forEach((s) => { s.ownerFactionId = null; s.module = null; });
    mars.logisticsGraphVersion = (mars.logisticsGraphVersion ?? 0) + 1;
    invalidatePlanetLogisticsCache();

    // Remove small atmospheric ships; keep ONLY a large zero-g Bulk Freighter
    state.fleets = [
      {
        id: 'fl-heavy-1',
        name: 'USA Titan Bulk Freighter',
        factionId: player.id,
        shipClass: 'freighter',
        bodyId: earth.id,
        spacePos: null,
        targetBodyId: null,
        targetSpacePos: null,
        waypoints: [],
        speedAUPerMonth: 0.9,
        hull: 90,
        maxHull: 90,
        attack: 6,
        defense: 10,
        canEnterAtmosphere: false,
        isFtl: false,
      },
    ];

    // Without an Orbital Station on Mars: heavy freighter CANNOT be assigned to Earth->Mars surface route
    state = createTradeRoute(state, player.id, {
      origin: { bodyId: earth.id, cellId: earthPort.id, kind: 'tile' },
      destination: { bodyId: mars.id, cellId: marsCell.id, kind: 'tile' },
      resources: ['alloys'],
      originReserve: 10,
      destinationTarget: 60,
    });
    expect(state.tradeRoutes![0].evaluation?.heavyFreighterEligible).toBe(false);
    expect(state.tradeRoutes![0].assignedFleetIds.length).toBe(0);

    // Add an Orbital Station around Mars -> automatically provides virtual shuttle link to T1 Landing Pad!
    mars.orbitalZone.slots[0].ownerFactionId = player.id;
    mars.orbitalZone.slots[0].module = 'sensor_relay';
    const linkInfo = getBodyVirtualShuttleLink(mars, player.id, state);
    expect(linkInfo.hasOrbitalStation).toBe(true);
    expect(linkInfo.canAcceptHeavyFreighters).toBe(true);
    expect(linkInfo.totalThroughputPerMo).toBe(SPACEPORT_TIER_SPECS[1].cargoThroughputPerMo);

    // Tick route -> virtual shuttles lift alloys from Earth to Earth Orbit (paying launch overhead),
    // large zero-g freighter auto-assigns and loads directly from Earth Orbit!
    state = advanceTradeRoutesTick(state, 30).state;
    const activeRoute = state.tradeRoutes![0];
    expect(activeRoute.evaluation?.heavyFreighterEligible).toBe(true);
    expect(activeRoute.evaluation?.usesOrbitalShuttleHub).toBe(true);
    expect(activeRoute.assignedFleetIds).toContain('fl-heavy-1');
    const hf = state.fleets.find((f) => f.id === 'fl-heavy-1')!;
    expect(hf.tradeAssignment?.phase).toBe('to_destination');
    expect(hf.tradeAssignment?.cargoUnits).toBeGreaterThan(0);
    const cargoInOrbit = hf.tradeAssignment!.cargoUnits;

    // Simulate arrival at Mars Orbit -> unloads to Mars Orbital Station, virtual shuttles drop to T1 Pad!
    const arrivedMars: GameState = {
      ...state,
      fleets: state.fleets.map((f) =>
        f.id === 'fl-heavy-1' ? { ...f, bodyId: mars.id, targetBodyId: null, spacePos: null } : f
      ),
    };
    const afterDrop = advanceTradeRoutesTick(arrivedMars, 30).state;
    const mAfter = afterDrop.bodies.find((b) => b.id === mars.id)!;
    const mCellAfter = mAfter.voronoiCells.find((c) => c.id === marsCell.id)!;
    // Surface pad receives up to T1 Pad monthly throughput cap (25); any remainder stays safely in orbit!
    expect(mCellAfter.localStockpile!.alloys).toBeGreaterThan(0);
    expect(mCellAfter.localStockpile!.alloys).toBeLessThanOrEqual(SPACEPORT_TIER_SPECS[1].cargoThroughputPerMo + 0.1);
    const marsOrbAlloys = mAfter.orbitalStockpiles?.[player.id]?.alloys ?? 0;
    expect(mCellAfter.localStockpile!.alloys + marsOrbAlloys).toBeCloseTo(cargoInOrbit, 1);

    // Next month sync drops any remaining orbital cargo down to surface pad
    syncVirtualOrbitalShuttleTransfers(afterDrop, 30);
    expect(mCellAfter.localStockpile!.alloys).toBeCloseTo(cargoInOrbit, 1);
    expect(mCellAfter.localStockpile!.alloys).toBeGreaterThan(0);
  });

  it('flags low-TWR and orbitalOnly-drive shuttles with Orbital Station vs Cannot Unload landing warnings', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const earthPort = earth.voronoiCells.find((c) => c.ownerFactionId === player.id && c.district === 'spaceport')!;
    const marsCell = mars.voronoiCells.find((c) => !c.isOcean)!;

    marsCell.ownerFactionId = player.id;
    marsCell.district = 'landing_pad';
    earth.orbitalZone.slots.forEach((s) => { s.ownerFactionId = null; s.module = null; });
    mars.orbitalZone.slots.forEach((s) => { s.ownerFactionId = null; s.module = null; });
    mars.logisticsGraphVersion = (mars.logisticsGraphVersion ?? 0) + 1;
    invalidatePlanetLogisticsCache();

    const ionShuttle = computeShipDesignStats(
      'shuttle',
      { power: 'fission_bus', cargo: 'payload_pod', sensors: 'optical_mast', weapons: 'whipple_plate' },
      'Ion Shuttle',
      'des-ion-sh',
      undefined,
      ['ion_hall']
    );
    const amShuttle = computeShipDesignStats(
      'shuttle',
      { power: 'fission_bus', cargo: 'payload_pod', sensors: 'optical_mast', weapons: 'whipple_plate' },
      'AM Orbital Shuttle',
      'des-am-sh',
      undefined,
      ['antimatter_torch']
    );
    state.shipDesigns.push(ionShuttle, amShuttle);

    // Without Orbital Station: Cannot Unload
    const ionNoStation = evaluateTradeRoute(
      {
        factionId: player.id,
        origin: { bodyId: earth.id, cellId: earthPort.id, kind: 'tile' },
        destination: { bodyId: mars.id, cellId: marsCell.id, kind: 'tile' },
        preferredDesignId: ionShuttle.id,
        assignedFleetIds: [],
      },
      state
    );
    expect(ionNoStation.landingWarning).toContain('No Orbital Station — Ship Cannot Unload');

    const amNoStation = evaluateTradeRoute(
      {
        factionId: player.id,
        origin: { bodyId: earth.id, cellId: null, kind: 'orbital' },
        destination: { bodyId: mars.id, cellId: marsCell.id, kind: 'tile' },
        preferredDesignId: amShuttle.id,
        assignedFleetIds: [],
      },
      state
    );
    expect(amNoStation.landingWarning).toContain('Orbital-only drive cannot fire in atmosphere');
    expect(amNoStation.landingWarning).toContain('No Orbital Station — Ship Cannot Unload');

    // Add Orbital Stations -> suggests Route via Orbital Station + enables shuttle hub
    earth.orbitalZone.slots[0].ownerFactionId = player.id;
    earth.orbitalZone.slots[0].module = 'sensor_relay';
    mars.orbitalZone.slots[0].ownerFactionId = player.id;
    mars.orbitalZone.slots[0].module = 'sensor_relay';

    const ionWithStation = evaluateTradeRoute(
      {
        factionId: player.id,
        origin: { bodyId: earth.id, cellId: earthPort.id, kind: 'tile' },
        destination: { bodyId: mars.id, cellId: marsCell.id, kind: 'tile' },
        preferredDesignId: ionShuttle.id,
        assignedFleetIds: [],
      },
      state
    );
    expect(ionWithStation.usesOrbitalShuttleHub).toBe(true);
    expect(ionWithStation.landingWarning).toContain('Route via Orbital Station');

    const amWithStation = evaluateTradeRoute(
      {
        factionId: player.id,
        origin: { bodyId: earth.id, cellId: null, kind: 'orbital' },
        destination: { bodyId: mars.id, cellId: marsCell.id, kind: 'tile' },
        preferredDesignId: amShuttle.id,
        assignedFleetIds: [],
      },
      state
    );
    expect(amWithStation.usesOrbitalShuttleHub).toBe(true);
    expect(amWithStation.landingWarning).toContain('Route via Orbital Station');
  });

  it('blocks unsupplied off-world colonies from drawing on Earth stockpiles for SimCity roads, utilities, terraform, or replace', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const marsCell = mars.voronoiCells.find((c) => !c.isOcean)!;
    marsCell.ownerFactionId = player.id;
    marsCell.district = 'landing_pad';
    marsCell.localStockpile = createZeroStockpile();
    const R = 338_950;
    const d0 = marsCell.localDir ?? marsCell.dir;
    const d1: [number, number, number] = [d0[0] + 0.002, d0[1], d0[2] + 0.001];

    // Mars physical local stockpile is strictly 0 even though Earth is stocked!
    const marsStock = computeBodyLocalStockpile(state, player.id, mars.id);
    expect(marsStock.alloys).toBe(0);
    expect(marsStock.silicates).toBe(0);
    expect(marsStock.energy).toBe(0);

    // Every SimCity escrow & replace action rejects on the unsupplied Mars tile
    expect(applySimCityTerraformWithEscrow(state, player.id, mars.id, marsCell.id, d0, 480 / R, R).ok).toBe(false);
    expect(placeSimCityRoadWithEscrow(state, player.id, mars.id, marsCell.id, [d0, d1], { roadType: 'arterial', widthM: 12, resolvedRadiusM: R }).ok).toBe(false);
    expect(placeSimCityUtilityWithEscrow(state, player.id, mars.id, marsCell.id, [d0, d1], { kind: 'power_line', resolvedRadiusM: R }).ok).toBe(false);
    const replaced = replaceDistrictWithRefund(state, player.id, mars.id, marsCell.id, 'spaceport');
    expect(replaced.pendingOrders.length).toBe(state.pendingOrders.length);
  });
});
