import { describe, expect, it } from 'vitest';
import { computeStaticShippingTax, SHIP_CLASSES } from './catalog';
import { recalculateOrbitalControlShares, runMonthlyEconomy, updateHomeworldDepletion } from './economyTick';
import { canBuildShipAtBody, canFleetMoveToBody, evaluateBodyAccess } from './habitabilityRules';
import { createInitialGameState } from './initialState';
import { advanceMonth } from './tickEngine';
import type { GameState, TickEvent } from './types';
import { isEarthLandAtLatLon } from './earthLandMask';
import { findNearestValidEmptyCell, findVoronoiCellAtLatLon } from './voronoiGen';

function getBodyByName(state: GameState, name: string) {
  const b = state.bodies.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!b) throw new Error(`Missing body: ${name}`);
  return b;
}

describe('Zook Astro: Early Space Age — Headless Simulation Engine', () => {
  it('runs deterministically across 24 monthly ticks for identical seed & orders', () => {
    const a0 = createInitialGameState({ seed: 4242, tickMode: 'wego' });
    const b0 = createInitialGameState({ seed: 4242, tickMode: 'wego' });

    let a = a0;
    let b = b0;
    for (let m = 0; m < 24; m++) {
      if (m === 0) {
        const marsA = getBodyByName(a, 'Mars');
        const marsB = getBodyByName(b, 'Mars');
        a.pendingOrders.push({
          id: 'p-1',
          kind: 'build_district',
          factionId: 'terran_coalition',
          bodyId: marsA.id,
          cellId: marsA.voronoiCells[0].id,
          district: 'extraction',
        });
        b.pendingOrders.push({
          id: 'p-1',
          kind: 'build_district',
          factionId: 'terran_coalition',
          bodyId: marsB.id,
          cellId: marsB.voronoiCells[0].id,
          district: 'extraction',
        });
      }
      a = advanceMonth(a);
      b = advanceMonth(b);
    }

    expect(a.month).toBe(24);
    expect(a.factions[0].resources).toEqual(b.factions[0].resources);
    expect(a.homeworldDepletion).toEqual(b.homeworldDepletion);
    expect(a.fleets.length).toBe(b.fleets.length);
  });

  it('enforces Act I, Act II, Aerostat, and permanent Pre-FTL habitability locks', () => {
    const state = createInitialGameState();
    const { homeworldTempK, homeworldPressureBar } = state;

    const earth = getBodyByName(state, 'Earth');
    const moon = getBodyByName(state, 'Moon');
    const mars = getBodyByName(state, 'Mars');
    const ceres = getBodyByName(state, 'Ceres');
    const mercury = getBodyByName(state, 'Mercury');
    const europa = getBodyByName(state, 'Europa');
    const venus = getBodyByName(state, 'Venus');
    const jupiter = getBodyByName(state, 'Jupiter');
    const io = getBodyByName(state, 'Io');
    const pluto = getBodyByName(state, 'Pluto');

    // Act I baseline (no techs)
    expect(evaluateBodyAccess(earth, homeworldTempK, homeworldPressureBar, []).canGround).toBe(true);
    expect(evaluateBodyAccess(moon, homeworldTempK, homeworldPressureBar, []).canGround).toBe(true);
    expect(evaluateBodyAccess(mars, homeworldTempK, homeworldPressureBar, []).canGround).toBe(true);

    expect(evaluateBodyAccess(ceres, homeworldTempK, homeworldPressureBar, []).canGround).toBe(false);
    expect(evaluateBodyAccess(mercury, homeworldTempK, homeworldPressureBar, []).canGround).toBe(false);
    expect(evaluateBodyAccess(europa, homeworldTempK, homeworldPressureBar, []).canGround).toBe(false);
    expect(evaluateBodyAccess(venus, homeworldTempK, homeworldPressureBar, []).canAerostat).toBe(false);

    // Act II techs open Belt, Mercury poles, icy outer moons & Aerostats
    const act2Techs = ['cryo_seals_radiators', 'aerostat_habitats'] as const;
    expect(evaluateBodyAccess(ceres, homeworldTempK, homeworldPressureBar, act2Techs).canGround).toBe(true);
    expect(evaluateBodyAccess(mercury, homeworldTempK, homeworldPressureBar, act2Techs).canGround).toBe(true);
    expect(evaluateBodyAccess(europa, homeworldTempK, homeworldPressureBar, act2Techs).canGround).toBe(true);

    const venusAccess = evaluateBodyAccess(venus, homeworldTempK, homeworldPressureBar, act2Techs);
    expect(venusAccess.canGround).toBe(false);
    expect(venusAccess.groundIsPermanentPreFtlLock).toBe(true);
    expect(venusAccess.canAerostat).toBe(true);
    expect(venus.aerostatSlotCap).toBeGreaterThanOrEqual(1);
    expect(venus.aerostatSlotCap).toBeLessThanOrEqual(3);

    const jupAccess = evaluateBodyAccess(jupiter, homeworldTempK, homeworldPressureBar, act2Techs);
    expect(jupAccess.canGround).toBe(false);
    expect(jupAccess.groundIsPermanentPreFtlLock).toBe(true);
    expect(jupAccess.canAerostat).toBe(true);

    // Permanent Pre-FTL locks (Io molten, Pluto below 1/3 T_home) — orbitals always open
    const ioAccess = evaluateBodyAccess(io, homeworldTempK, homeworldPressureBar, act2Techs);
    expect(ioAccess.canGround).toBe(false);
    expect(ioAccess.groundIsPermanentPreFtlLock).toBe(true);
    expect(ioAccess.canOrbital).toBe(true);

    const plutoAccess = evaluateBodyAccess(pluto, homeworldTempK, homeworldPressureBar, act2Techs);
    expect(plutoAccess.canGround).toBe(false);
    expect(plutoAccess.groundIsPermanentPreFtlLock).toBe(true);
    expect(plutoAccess.canOrbital).toBe(true);
  });

  it('enforces gravity-well ship limits and keeps FTL vessels deep-space-only', () => {
    const state = createInitialGameState();
    const earth = getBodyByName(state, 'Earth');

    // Earth starts with a Grounded Spaceport, no Orbital Shipyard
    expect(canBuildShipAtBody('probe', earth, 'terran_coalition').allowed).toBe(true);
    expect(canBuildShipAtBody('shuttle', earth, 'terran_coalition').allowed).toBe(true);
    expect(canBuildShipAtBody('freighter', earth, 'terran_coalition').allowed).toBe(false);
    expect(canBuildShipAtBody('corvette', earth, 'terran_coalition').allowed).toBe(false);
    expect(canBuildShipAtBody('ftl_vessel', earth, 'terran_coalition').allowed).toBe(false);

    // Install orbital shipyard
    earth.orbitalZone.slots[2].ownerFactionId = 'terran_coalition';
    earth.orbitalZone.slots[2].module = 'orbital_shipyard';
    expect(canBuildShipAtBody('freighter', earth, 'terran_coalition').allowed).toBe(true);
    expect(canBuildShipAtBody('corvette', earth, 'terran_coalition').allowed).toBe(true);
    expect(canBuildShipAtBody('ftl_vessel', earth, 'terran_coalition').allowed).toBe(false);

    // Install FTL Mega-Drydock
    earth.orbitalZone.slots[3].ownerFactionId = 'terran_coalition';
    earth.orbitalZone.slots[3].module = 'ftl_drydock';
    expect(canBuildShipAtBody('ftl_vessel', earth, 'terran_coalition').allowed).toBe(true);

    // FTL vessel cannot enter atmosphere; can orbit deep-space zones
    expect(canFleetMoveToBody('ftl_vessel', earth, 'atmosphere').allowed).toBe(false);
    expect(canFleetMoveToBody('ftl_vessel', earth, 'orbit').allowed).toBe(true);
    expect(SHIP_CLASSES.ftl_vessel.isFtl).toBe(true);
    expect(SHIP_CLASSES.ftl_vessel.canEnterAtmosphere).toBe(false);
  });

  it('depletes only strategic reserves on the homeworld while keeping basics at 100%', () => {
    const state = createInitialGameState();
    // Simulate year 2035 (month 420)
    state.month = 420;
    const events: TickEvent[] = [];
    updateHomeworldDepletion(state, events);
    expect(state.homeworldDepletion.lanthanideReserveFrac).toBeLessThanOrEqual(0.16);

    // Simulate year 2075 (month 900)
    state.month = 900;
    updateHomeworldDepletion(state, events);
    expect(state.homeworldDepletion.lanthanideReserveFrac).toBeLessThanOrEqual(0.12);
    expect(state.homeworldDepletion.actinideReserveFrac).toBeLessThanOrEqual(0.15);

    // Verify basics stay positive on Earth
    runMonthlyEconomy(state);
    expect(state.factions[0].netFlow.energy).toBeGreaterThan(0);
    expect(state.factions[0].netFlow.metals).toBeGreaterThan(0);
  });

  it('scales static shipping taxes by gravity well & tier distance and shrinks them with propulsion tech', () => {
    const state = createInitialGameState();
    const earth = getBodyByName(state, 'Earth');
    const moon = getBodyByName(state, 'Moon');
    const pluto = getBodyByName(state, 'Pluto');

    const earthTax = computeStaticShippingTax(earth, 'home', []);
    const moonTax = computeStaticShippingTax(moon, 'home', []);
    const plutoTax = computeStaticShippingTax(pluto, 'home', []);
    const plutoFusionTax = computeStaticShippingTax(pluto, 'home', ['fusion_torch_drives']);

    expect(earthTax.ice).toBe(0);
    expect(earthTax.energy).toBe(0);
    expect(plutoTax.ice).toBeGreaterThan(moonTax.ice);
    expect(plutoTax.energy).toBeGreaterThan(moonTax.energy);
    expect(plutoFusionTax.ice).toBeLessThan(plutoTax.ice * 0.5);
    expect(plutoFusionTax.energy).toBeLessThan(plutoTax.energy * 0.5);
  });

  it('slides contested WEGO Voronoi tile orders to the nearest valid empty tile', () => {
    const state = createInitialGameState();
    const earth = getBodyByName(state, 'Earth');
    const contestedCell = earth.voronoiCells.find((c) => !c.isOcean && !c.ownerFactionId && !c.construction)!;

    state.factions[0].resources.alloys = 200;
    state.factions[0].resources.metals = 200;
    state.factions[0].resources.silicates = 200;
    state.factions[0].resources.energy = 200;
    state.factions[1].resources.alloys = 200;
    state.factions[1].resources.metals = 200;
    state.factions[1].resources.silicates = 200;
    state.factions[1].resources.energy = 200;

    state.pendingOrders.push(
      {
        id: 'c-1',
        kind: 'build_district',
        factionId: state.factions[0].id,
        bodyId: earth.id,
        cellId: contestedCell.id,
        district: 'energy',
      },
      {
        id: 'c-2',
        kind: 'build_district',
        factionId: state.factions[1].id,
        bodyId: earth.id,
        cellId: contestedCell.id,
        district: 'alloys',
      }
    );

    const next = advanceMonth(state);
    const overflowEvents = next.lastTickEvents.filter((e) => e.kind === 'voronoi_overflow');
    expect(overflowEvents.length).toBeGreaterThanOrEqual(1);

    const nextEarth = getBodyByName(next, 'Earth');
    const activeConstructions = nextEarth.voronoiCells.filter((c) => c.construction !== null);
    // Both orders succeeded without refund/failure — one took exact tile, one slid into neighbor!
    expect(activeConstructions.length).toBeGreaterThanOrEqual(2);
  });

  it('partitions shared orbital infrastructure proportionally and resolves hostile orbital skirmishes', () => {
    const state = createInitialGameState();
    const earth = getBodyByName(state, 'Earth');
    recalculateOrbitalControlShares(state);

    const pShare = earth.orbitalZone.controlShares.terran_coalition ?? 0;
    const eShare = earth.orbitalZone.controlShares.eurasian_directorate ?? 0;
    expect(pShare).toBeGreaterThan(0.35);
    expect(eShare).toBeGreaterThan(0.35);
    expect(pShare + eShare).toBeCloseTo(1.0, 2);

    // Declare blockade so fleets sharing Earth orbit trigger an immediate skirmish
    state.pendingOrders.push({
      id: 'dip-blockade',
      kind: 'diplomacy_action',
      factionId: 'terran_coalition',
      targetFactionId: 'eurasian_directorate',
      action: 'orbital_blockade',
    });
    const afterBlockade = advanceMonth(state);
    // Next month fleets already share orbit and are blockaded -> immediate statistical skirmish
    const afterSkirmish = advanceMonth(afterBlockade);
    const skirmishEv = afterSkirmish.lastTickEvents.find((e) => e.kind === 'skirmish');
    expect(skirmishEv).toBeDefined();
  });

  it('achieves Victory via Ally Unification and via First FTL Vessel completion', () => {
    // Ally path
    let allyState = createInitialGameState();
    allyState.factions[0].diplomacy.eurasian_directorate.treatyActive = true;
    allyState.factions[0].diplomacy.pacific_syndicate.treatyActive = true;
    allyState = advanceMonth(allyState);
    expect(allyState.victory.achieved).toBe(true);
    expect(allyState.victory.path).toBe('unification_ally');

    // Buy path
    let buyState = createInitialGameState();
    buyState.factions[0].buyoutPressure.eurasian_directorate = 100;
    buyState.factions[0].buyoutPressure.pacific_syndicate = 100;
    buyState = advanceMonth(buyState);
    expect(buyState.victory.achieved).toBe(true);
    expect(buyState.victory.path).toBe('unification_buy');

    // Conquer path
    let conqState = createInitialGameState();
    const earth = getBodyByName(conqState, 'Earth');
    earth.orbitalZone.slots[1].ownerFactionId = 'terran_coalition';
    earth.orbitalZone.slots[1].module = 'defense_grid';
    conqState.factions[0].diplomacy.eurasian_directorate.blockaded = true;
    conqState.factions[0].diplomacy.pacific_syndicate.blockaded = true;
    conqState = advanceMonth(conqState);
    expect(conqState.victory.achieved).toBe(true);
    expect(conqState.victory.path).toBe('unification_conquer');

    // FTL vessel path
    let ftlState = createInitialGameState();
    ftlState.factions[0].ftlProject = {
      bodyId: ftlState.homeworldId,
      monthsRemaining: 1,
      totalMonths: 12,
      completed: false,
    };
    ftlState = advanceMonth(ftlState);
    expect(ftlState.victory.achieved).toBe(true);
    expect(ftlState.victory.path).toBe('ftl_vessel');
  });

  it('maps spherical Voronoi cell anchors back to themselves and covers the 3D globe', () => {
    const state = createInitialGameState();
    const earth = getBodyByName(state, 'Earth');
    const mars = getBodyByName(state, 'Mars');
    expect(earth.voronoiCells.length).toBe(80);
    expect(mars.voronoiCells.length).toBe(44);
    expect(earth.sourceZoneIdx).toBe(0);
    expect(state.starSystem.zones[earth.sourceZoneIdx].bodies[earth.sourceBodyIdx]).toBeDefined();

    // Verify Earth landmask calibration at canonical coordinates
    expect(isEarthLandAtLatLon(23, 13)).toBe(true);   // Sahara
    expect(isEarthLandAtLatLon(-5, -62)).toBe(true);  // Amazon
    expect(isEarthLandAtLatLon(30, 87)).toBe(true);   // Himalayas
    expect(isEarthLandAtLatLon(-25, 135)).toBe(true); // Australia
    expect(isEarthLandAtLatLon(25, -40)).toBe(false); // Atlantic
    expect(isEarthLandAtLatLon(0, -150)).toBe(false); // Pacific

    const landCells = earth.voronoiCells.filter((c) => !c.isOcean);
    const oceanCells = earth.voronoiCells.filter((c) => c.isOcean);
    expect(landCells.length).toBe(56);
    expect(oceanCells.length).toBe(24);

    for (const cell of earth.voronoiCells) {
      expect(cell.isOcean).toBe(!isEarthLandAtLatLon(cell.lat, cell.lon));
      const domain = cell.isOcean ? 'ocean' : 'land';
      const hit = findVoronoiCellAtLatLon(earth.voronoiCells, cell.lat, cell.lon, domain);
      expect(hit?.id).toBe(cell.id);
      expect(hit?.isOcean).toBe(cell.isOcean);
      const len = Math.hypot(cell.dir[0], cell.dir[1], cell.dir[2]);
      expect(len).toBeCloseTo(1.0, 5);
    }

    // Domain separation & overflow never lands in ocean
    expect(findVoronoiCellAtLatLon(earth.voronoiCells, 23, 13, 'land')?.isOcean).toBe(false);
    expect(findVoronoiCellAtLatLon(earth.voronoiCells, 25, -40, 'ocean')?.isOcean).toBe(true);
    const overflowFromOcean = findNearestValidEmptyCell(earth.voronoiCells, oceanCells[0].id);
    expect(overflowFromOcean).not.toBeNull();
    expect(overflowFromOcean?.isOcean).toBe(false);

    // Polar and antimeridian queries always resolve cleanly
    expect(findVoronoiCellAtLatLon(earth.voronoiCells, 89, 180)).not.toBeNull();
    expect(findVoronoiCellAtLatLon(earth.voronoiCells, -89, -180)).not.toBeNull();
  });
});
