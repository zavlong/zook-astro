import { describe, expect, it } from 'vitest';
import { computeStaticShippingTax, computeTileClaimCost, DISTRICTS, ORBITAL_MODULES, RESEARCH_FIELDS, RESOURCES, SHIP_CLASSES, TECHS } from './catalog';
import { computeShipDesignStats, computeStationDesignStats } from './designerCatalog';
import { EARTH_ANCHOR_CITIES } from './earthAnchorCities';
import { getEarthLandmassIdAtLatLon, isEarthLandAtLatLon } from './earthLandMask';
import { recalculateOrbitalControlShares, runMonthlyEconomy, updateHomeworldDepletion } from './economyTick';
import {
  computeDynamicShipSpeed,
  computeLiveRemainingEta,
  computeNextTurnStepAU,
  computePreviewEta,
  getBodyCoordsAU,
  getPrimaryStarMassSolar,
  isFleetInTransit,
  sampleOrbitalSpiralStepAU,
} from './fleetTransit';
import { advanceDummyPlanetCoord } from '../../sim/propulsion';
import { canBuildShipAtBody, canFleetMoveToBody, evaluateBodyAccess } from './habitabilityRules';
import { createInitialGameState } from './initialState';
import { createZeroStockpile } from './localLogistics';
import { advanceMonth, applyMoveFleetOrder } from './tickEngine';
import { computeTileOverview, formatGasFormula } from './tileOverview';
import {
  auPointToScene,
  buildSystem3DBlueprint,
  scenePointToAU,
} from '../../components/stargen/generation/system3DLayoutGen';
import { GAME_SUN_VISUAL_RADIUS } from '../../components/stargen/generation/system3DMath';
import type { GameState, TickEvent } from './types';
import { findNearestValidEmptyCell, findVoronoiCellAtLatLon } from './voronoiGen';

function getBodyByName(state: GameState, name: string) {
  const b = state.bodies.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!b) throw new Error(`Missing body: ${name}`);
  return b;
}

describe('Zook Astro: Early Space Age — Headless Simulation Engine', () => {
  it('seeds real Year-2000 nations with zero sci-fi bloc names', () => {
    const state = createInitialGameState();
    const codes = state.factions.map((f) => f.shortName);
    expect(codes).toEqual(['USA', 'EU', 'RUS', 'CHN', 'JPN', 'IND']);
    expect(state.factions.some((f) => /Directorate|Syndicate|Coalition/i.test(f.name))).toBe(false);
    expect(state.factions[0].isPlayer).toBe(true);
    expect(state.factions[0].shortName).toBe('USA');
  });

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
          id: 'claim-1',
          kind: 'claim_tile',
          factionId: 'usa',
          bodyId: marsA.id,
          cellId: marsA.voronoiCells[0].id,
        });
        b.pendingOrders.push({
          id: 'claim-1',
          kind: 'claim_tile',
          factionId: 'usa',
          bodyId: marsB.id,
          cellId: marsB.voronoiCells[0].id,
        });
      } else if (m === 1) {
        const marsA = getBodyByName(a, 'Mars');
        const marsB = getBodyByName(b, 'Mars');
        a.pendingOrders.push({
          id: 'p-1',
          kind: 'build_district',
          factionId: 'usa',
          bodyId: marsA.id,
          cellId: marsA.voronoiCells[0].id,
          district: 'extraction',
        });
        b.pendingOrders.push({
          id: 'p-1',
          kind: 'build_district',
          factionId: 'usa',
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

    expect(evaluateBodyAccess(earth, homeworldTempK, homeworldPressureBar, []).canGround).toBe(true);
    expect(evaluateBodyAccess(moon, homeworldTempK, homeworldPressureBar, []).canGround).toBe(true);
    expect(evaluateBodyAccess(mars, homeworldTempK, homeworldPressureBar, []).canGround).toBe(true);
    expect(evaluateBodyAccess(ceres, homeworldTempK, homeworldPressureBar, []).canGround).toBe(false);
    // Airless Mercury is evaluated per-tile (polar/PSR open in Act I; extreme dayside locked until Act II)
    const mercuryAct1 = evaluateBodyAccess(mercury, homeworldTempK, homeworldPressureBar, []);
    expect(mercuryAct1.isAirlessPerTile).toBe(true);
    expect(mercuryAct1.canGround).toBe(true);
    expect(mercuryAct1.earlyPolarTileCount!).toBeGreaterThan(0);
    expect(mercuryAct1.eligibleTileCount!).toBeLessThan(mercuryAct1.totalLandTileCount!);
    expect(evaluateBodyAccess(europa, homeworldTempK, homeworldPressureBar, []).canGround).toBe(false);
    expect(evaluateBodyAccess(venus, homeworldTempK, homeworldPressureBar, []).canAerostat).toBe(false);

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

    expect(canBuildShipAtBody('probe', earth, 'usa').allowed).toBe(true);
    expect(canBuildShipAtBody('shuttle', earth, 'usa').allowed).toBe(true);
    expect(canBuildShipAtBody('freighter', earth, 'usa').allowed).toBe(false);
    expect(canBuildShipAtBody('corvette', earth, 'usa').allowed).toBe(false);
    expect(canBuildShipAtBody('ftl_vessel', earth, 'usa').allowed).toBe(false);

    earth.orbitalZone.slots[2].ownerFactionId = 'usa';
    earth.orbitalZone.slots[2].module = 'orbital_shipyard';
    expect(canBuildShipAtBody('freighter', earth, 'usa').allowed).toBe(true);
    expect(canBuildShipAtBody('corvette', earth, 'usa').allowed).toBe(true);
    expect(canBuildShipAtBody('ftl_vessel', earth, 'usa').allowed).toBe(false);

    earth.orbitalZone.slots[3].ownerFactionId = 'usa';
    earth.orbitalZone.slots[3].module = 'ftl_drydock';
    expect(canBuildShipAtBody('ftl_vessel', earth, 'usa').allowed).toBe(true);

    expect(canFleetMoveToBody('ftl_vessel', earth, 'atmosphere').allowed).toBe(false);
    expect(canFleetMoveToBody('ftl_vessel', earth, 'orbit').allowed).toBe(true);
    expect(SHIP_CLASSES.ftl_vessel.isFtl).toBe(true);
    expect(SHIP_CLASSES.ftl_vessel.canEnterAtmosphere).toBe(false);
  });

  it('depletes only strategic reserves on the homeworld while keeping basics at 100%', () => {
    const state = createInitialGameState();
    state.month = 420;
    const events: TickEvent[] = [];
    updateHomeworldDepletion(state, events);
    expect(state.homeworldDepletion.lanthanideReserveFrac).toBeLessThanOrEqual(0.16);

    state.month = 900;
    updateHomeworldDepletion(state, events);
    expect(state.homeworldDepletion.lanthanideReserveFrac).toBeLessThanOrEqual(0.12);
    expect(state.homeworldDepletion.actinideReserveFrac).toBeLessThanOrEqual(0.15);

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

    expect(earthTax.water).toBe(0);
    expect(earthTax.energy).toBe(0);
    expect(plutoTax.water).toBeGreaterThan(moonTax.water);
    expect(plutoTax.energy).toBeGreaterThan(moonTax.energy);
    expect(plutoFusionTax.water).toBeLessThan(plutoTax.water * 0.5);
    expect(plutoFusionTax.energy).toBeLessThan(plutoTax.energy * 0.5);
  });

  it('uses astrophysical primary resources (water/ammonia/oxygen split, H2/He gas only on giants)', () => {
    const state = createInitialGameState();
    const byKey = Object.fromEntries(RESOURCES.map((r) => [r.key, r]));
    expect(byKey.water).toBeDefined();
    expect(byKey.ammonia).toBeDefined();
    expect(byKey.oxygen).toBeDefined();
    expect(byKey.gas.label).toMatch(/Hydrogen.*Helium/i);

    const earth = getBodyByName(state, 'Earth');
    const venus = getBodyByName(state, 'Venus');
    const jupiter = getBodyByName(state, 'Jupiter');
    const titan = getBodyByName(state, 'Titan');

    expect(jupiter.depositRichness.gas).toBeGreaterThanOrEqual(1.5);
    expect(earth.depositRichness.gas).toBeLessThanOrEqual(0.2);
    expect(venus.depositRichness.gas).toBeLessThanOrEqual(0.2);
    expect(titan.depositRichness.gas).toBeLessThanOrEqual(0.2);
    expect(titan.depositRichness.organics).toBeGreaterThanOrEqual(1.8);
    expect(titan.depositRichness.ammonia).toBeGreaterThanOrEqual(1.4);
  });

  it('runs 5 infrastructure-sorted research tracks in parallel with zero sociology', () => {
    expect(RESEARCH_FIELDS).toEqual(['physics', 'materials', 'engineering', 'mathematics', 'biology']);
    expect(TECHS.every((t) => (RESEARCH_FIELDS as readonly string[]).includes(t.field))).toBe(true);
    expect(TECHS.some((t) => /sociolog|politic|ideolog|culture|propaganda/i.test(t.label))).toBe(false);

    // Data Center & University feed all 5 fields; Agriculture feeds Biology only; Shipyard feeds Engineering only
    for (const f of RESEARCH_FIELDS) {
      expect(DISTRICTS.data_center.research[f]).toBeGreaterThan(0);
      expect(DISTRICTS.urban_research.research[f]).toBeGreaterThan(0);
    }
    expect(DISTRICTS.agriculture.research.biology).toBeGreaterThan(0);
    expect(DISTRICTS.agriculture.research.physics).toBeUndefined();
    expect(DISTRICTS.agriculture.research.engineering).toBeUndefined();
    expect(ORBITAL_MODULES.orbital_shipyard.research.engineering).toBeGreaterThan(0);
    expect(ORBITAL_MODULES.orbital_shipyard.research.biology).toBeUndefined();

    const state = createInitialGameState();
    const player = state.factions.find((f) => f.isPlayer)!;
    expect(player.activeTechs.physics?.techId).toBe('orbital_optics');
    expect(player.activeTechs.materials?.techId).toBe('lunar_isru');
    expect(player.activeTechs.engineering?.techId).toBe('modular_spaceports');
    expect(player.activeTechs.mathematics?.techId).toBe('orbital_astrodynamics');
    expect(player.activeTechs.biology?.techId).toBe('hydroponic_cultivars');

    const rates = { ...player.researchPerMonth };
    for (const f of RESEARCH_FIELDS) expect(rates[f]).toBeGreaterThan(0);

    const next = advanceMonth(state);
    const nextPlayer = next.factions.find((f) => f.isPlayer)!;
    for (const f of RESEARCH_FIELDS) {
      expect(nextPlayer.activeTechs[f]!.progress).toBeCloseTo(rates[f], 2);
    }
  });

  it('slides contested WEGO Voronoi claim orders to the nearest valid unclaimed tile', () => {
    const state = createInitialGameState();
    const mars = getBodyByName(state, 'Mars');
    const contestedCell = mars.voronoiCells.find((c) => !c.isOcean && !c.ownerFactionId && !c.construction)!;

    const f0 = state.factions[0];
    const f1 = state.factions[1];
    f0.resources.population = 100;
    f0.resources.money = 300;
    f1.resources.population = 100;
    f1.resources.money = 300;

    const ownedBefore = mars.voronoiCells.filter((c) => c.ownerFactionId !== null).length;

    state.pendingOrders.push(
      {
        id: 'c-1',
        kind: 'claim_tile',
        factionId: f0.id,
        bodyId: mars.id,
        cellId: contestedCell.id,
      },
      {
        id: 'c-2',
        kind: 'claim_tile',
        factionId: f1.id,
        bodyId: mars.id,
        cellId: contestedCell.id,
      }
    );

    const next = advanceMonth(state);
    const overflowEvents = next.lastTickEvents.filter((e) => e.kind === 'voronoi_overflow');
    expect(overflowEvents.length).toBeGreaterThanOrEqual(1);

    const nextMars = getBodyByName(next, 'Mars');
    const ownedAfter = nextMars.voronoiCells.filter((c) => c.ownerFactionId !== null).length;
    expect(ownedAfter).toBeGreaterThanOrEqual(ownedBefore + 2);
  });

  it('enforces claim-before-build with population/money costs and blocks rivals from claimed tiles', () => {
    let state = createInitialGameState();
    const mars = getBodyByName(state, 'Mars');
    const targetCell = mars.voronoiCells.find((c) => !c.isOcean && !c.ownerFactionId && !c.construction)!;
    const usa = state.factions.find((f) => f.id === 'usa')!;
    const eu = state.factions.find((f) => f.id === 'eu')!;

    expect(RESOURCES.some((r) => r.key === 'population')).toBe(true);
    expect(RESOURCES.some((r) => r.key === 'money')).toBe(true);
    expect(usa.resources.population).toBeGreaterThan(0);
    expect(usa.resources.money).toBeGreaterThan(0);

    // 1. Building on an unclaimed tile must be rejected without spending alloys/energy
    const alloysBeforeFail = usa.resources.alloys;
    state.pendingOrders.push({
      id: 'fail-build',
      kind: 'build_district',
      factionId: usa.id,
      bodyId: mars.id,
      cellId: targetCell.id,
      district: 'energy',
    });
    state = advanceMonth(state);
    const marsAfterFail = getBodyByName(state, 'Mars');
    const cellAfterFail = marsAfterFail.voronoiCells.find((c) => c.id === targetCell.id)!;
    expect(cellAfterFail.ownerFactionId).toBeNull();
    expect(cellAfterFail.construction).toBeNull();
    expect(state.factions.find((f) => f.id === 'usa')!.resources.alloys).toBeGreaterThanOrEqual(alloysBeforeFail);

    // 2. Claiming deducts population + money and sets ownerFactionId
    const claimCost = computeTileClaimCost(marsAfterFail, cellAfterFail, usa);
    const usaPreClaim = state.factions.find((f) => f.id === 'usa')!;
    const popPre = usaPreClaim.resources.population;
    const moneyPre = usaPreClaim.resources.money;
    state.pendingOrders.push({
      id: 'usa-claim',
      kind: 'claim_tile',
      factionId: usa.id,
      bodyId: mars.id,
      cellId: targetCell.id,
    });
    state = advanceMonth(state);
    const usaPostClaim = state.factions.find((f) => f.id === 'usa')!;
    const cellClaimed = getBodyByName(state, 'Mars').voronoiCells.find((c) => c.id === targetCell.id)!;
    expect(cellClaimed.ownerFactionId).toBe('usa');
    expect(usaPostClaim.resources.population).toBeLessThan(popPre + usaPostClaim.netFlow.population);
    expect(usaPostClaim.resources.money).toBeLessThan(moneyPre + usaPostClaim.netFlow.money);
    expect(claimCost.population).toBeGreaterThan(0);
    expect(claimCost.money).toBeGreaterThan(0);

    // 3. Rival cannot claim OR build on USA's claimed tile
    // Run on a non-AI-build month for EU (id.length === 2 -> month % 3 !== 2) so only our test orders fire
    state.month = 3;
    const euPre = state.factions.find((f) => f.id === eu.id)!;
    const euAlloysPre = euPre.resources.alloys;
    const euPopPre = euPre.resources.population;
    const euMoneyPre = euPre.resources.money;
    state.pendingOrders.push(
      {
        id: 'eu-steal-claim',
        kind: 'claim_tile',
        factionId: eu.id,
        bodyId: mars.id,
        cellId: targetCell.id,
      },
      {
        id: 'eu-steal-build',
        kind: 'build_district',
        factionId: eu.id,
        bodyId: mars.id,
        cellId: targetCell.id,
        district: 'energy',
      }
    );
    state = advanceMonth(state);
    const euPost = state.factions.find((f) => f.id === eu.id)!;
    const cellStillUsa = getBodyByName(state, 'Mars').voronoiCells.find((c) => c.id === targetCell.id)!;
    expect(cellStillUsa.ownerFactionId).toBe('usa');
    expect(cellStillUsa.construction).toBeNull();
    expect(euPost.resources.alloys).toBeCloseTo(euAlloysPre + euPost.netFlow.alloys, 2);
    expect(euPost.resources.population).toBeCloseTo(euPopPre + euPost.netFlow.population, 2);
    expect(euPost.resources.money).toBeCloseTo(euMoneyPre + euPost.netFlow.money, 2);

    // 4. Owner (USA) CAN build on the claimed Mars tile once local supplies are delivered
    const marsTarget = getBodyByName(state, 'Mars').voronoiCells.find((c) => c.id === targetCell.id)!;
    marsTarget.localStockpile = {
      ...(marsTarget.localStockpile ?? createZeroStockpile()),
      alloys: 40,
      silicates: 40,
      energy: 20,
    };
    state.pendingOrders.push({
      id: 'usa-build',
      kind: 'build_district',
      factionId: 'usa',
      bodyId: mars.id,
      cellId: targetCell.id,
      district: 'energy',
    });
    state = advanceMonth(state);
    const cellBuilding = getBodyByName(state, 'Mars').voronoiCells.find((c) => c.id === targetCell.id)!;
    expect(cellBuilding.ownerFactionId).toBe('usa');
    expect(cellBuilding.construction?.item).toBe('energy');
  });

  it('starts RTwP mid-month moves immediately and advances by the remaining month fraction', () => {
    let state = createInitialGameState({ tickMode: 'rtwp' });
    const scout = state.fleets.find((f) => f.factionId === 'usa' && f.shipClass === 'shuttle')!;
    scout.bodyId = null;
    scout.spacePos = { xAU: 3.0, zAU: 0.0 };

    const moved = applyMoveFleetOrder(
      state,
      {
        id: 'rtwp-1',
        kind: 'move_fleet',
        factionId: 'usa',
        fleetId: scout.id,
        targetSpacePos: { xAU: 6.0, zAU: 0.0 },
      },
      0.5
    );
    expect(moved).toBe(true);
    expect(isFleetInTransit(scout)).toBe(true);
    expect(scout.departTickFrac).toBeCloseTo(0.5, 4);

    const usa = state.factions.find((f) => f.id === 'usa')!;
    const speed = computeDynamicShipSpeed(scout, usa, state.bodies).effectiveSpeedAU;
    const startPos = { ...scout.spacePos! };
    const startR = Math.hypot(startPos.xAU, startPos.zAU);
    const step = computeNextTurnStepAU(scout, state)!;
    expect(step.monthFrac).toBeCloseTo(0.5, 4);

    // sampleOrbitalSpiralStepAU matches exact endpoints and curves CCW along the Keplerian spiral
    const s0 = sampleOrbitalSpiralStepAU(startPos, step.nextPosAU, 0, step.monthFrac, getPrimaryStarMassSolar(state));
    const sMid = sampleOrbitalSpiralStepAU(startPos, step.nextPosAU, 0.5, step.monthFrac, getPrimaryStarMassSolar(state));
    const s1 = sampleOrbitalSpiralStepAU(startPos, step.nextPosAU, 1, step.monthFrac, getPrimaryStarMassSolar(state));
    expect(s0.xAU).toBeCloseTo(startPos.xAU, 6);
    expect(s0.zAU).toBeCloseTo(startPos.zAU, 6);
    expect(sMid.zAU).toBeGreaterThan(0); // curved CCW orbital deflection
    expect(s1.xAU).toBeCloseTo(step.nextPosCoOrbitedAU.xAU, 2);
    expect(s1.zAU).toBeCloseTo(step.nextPosCoOrbitedAU.zAU, 2);

    state = advanceMonth(state);
    const after = state.fleets.find((f) => f.id === scout.id)!;
    const endR = Math.hypot(after.spacePos!.xAU, after.spacePos!.zAU);
    expect(after.departTickFrac).toBeUndefined();
    expect(endR - startR).toBeCloseTo(speed * 0.5, 2);
    // Exact zero-snap continuity between interpolated spiral end and committed month-rollover position
    expect(Math.hypot(after.spacePos!.xAU - s1.xAU, after.spacePos!.zAU - s1.zAU)).toBeLessThan(0.005);
  });

  it('partitions shared orbital infrastructure proportionally and resolves hostile orbital skirmishes', () => {
    const state = createInitialGameState();
    const earth = getBodyByName(state, 'Earth');
    recalculateOrbitalControlShares(state);

    const usaShare = earth.orbitalZone.controlShares.usa ?? 0;
    const rusShare = earth.orbitalZone.controlShares.rus ?? 0;
    expect(usaShare).toBeGreaterThan(0.25);
    expect(rusShare).toBeGreaterThan(0.2);

    state.pendingOrders.push({
      id: 'dip-blockade',
      kind: 'diplomacy_action',
      factionId: 'usa',
      targetFactionId: 'rus',
      action: 'orbital_blockade',
    });
    const afterBlockade = advanceMonth(state);
    const afterSkirmish = advanceMonth(afterBlockade);
    const skirmishEv = afterSkirmish.lastTickEvents.find((e) => e.kind === 'skirmish');
    expect(skirmishEv).toBeDefined();
  });

  it('advances chained Shift+Right-click waypoints across bodies and open space with dynamic per-turn speed and live ETAs', () => {
    let state = createInitialGameState();
    const earth = getBodyByName(state, 'Earth');
    const moon = getBodyByName(state, 'Moon');
    const mars = getBodyByName(state, 'Mars');
    const jupiter = getBodyByName(state, 'Jupiter');
    const fleet = state.fleets.find((f) => f.factionId === 'usa' && f.shipClass === 'shuttle')!;
    const slowerLander = state.fleets.find((f) => f.factionId === 'usa' && f.shipClass === 'lander')!;
    const usa = state.factions.find((f) => f.id === 'usa')!;

    // Speed is stored directly on each ship (zero static baked ETA fields)
    expect(fleet.speedAUPerMonth).toBeGreaterThan(0);
    expect(slowerLander.speedAUPerMonth).toBeLessThan(fleet.speedAUPerMonth);

    // Slowest hull governs mixed-fleet ETA; active gravity well slows departure near Jupiter
    const openPointA = { xAU: 4.5, zAU: 0.0 };
    const openPointB = { xAU: 6.5, zAU: 0.0 };
    const savedFleetPos = { bodyId: fleet.bodyId, spacePos: fleet.spacePos };
    const savedLanderPos = { bodyId: slowerLander.bodyId, spacePos: slowerLander.spacePos };
    fleet.bodyId = null;
    fleet.spacePos = openPointA;
    slowerLander.bodyId = null;
    slowerLander.spacePos = openPointA;

    const fastOnly = computePreviewEta([fleet], openPointB, null, state);
    const mixedFleet = computePreviewEta([fleet, slowerLander], openPointB, null, state);
    expect(mixedFleet.slowestFleetId).toBe(slowerLander.id);
    expect(mixedFleet.currentSpeedAU).toBeLessThan(fastOnly.currentSpeedAU);
    expect(mixedFleet.etaMonths).toBeGreaterThanOrEqual(fastOnly.etaMonths);

    fleet.bodyId = jupiter.id;
    fleet.spacePos = null;
    const fromJupiterSpeed = computeDynamicShipSpeed(fleet, usa, state.bodies, { targetBody: earth });
    fleet.bodyId = null;
    fleet.spacePos = openPointA;
    const openSpaceSpeed = computeDynamicShipSpeed(fleet, usa, state.bodies);
    expect(fromJupiterSpeed.gravityWellFactor).toBeLessThan(openSpaceSpeed.gravityWellFactor);
    expect(fromJupiterSpeed.effectiveSpeedAU).toBeLessThan(openSpaceSpeed.effectiveSpeedAU);

    fleet.bodyId = savedFleetPos.bodyId;
    fleet.spacePos = savedFleetPos.spacePos;
    slowerLander.bodyId = savedLanderPos.bodyId;
    slowerLander.spacePos = savedLanderPos.spacePos;

    // Per-turn vector advancement: radial step matches effectiveSpeedAU & co-orbits like a dummy planet
    let vecState = createInitialGameState();
    const starMassSolar = getPrimaryStarMassSolar(vecState);
    const scout = vecState.fleets.find((f) => f.factionId === 'usa' && f.shipClass === 'shuttle')!;
    scout.bodyId = null;
    scout.spacePos = { xAU: 3.0, zAU: 0.0 };
    const targetSpace = { xAU: 6.0, zAU: 0.0 };
    vecState.pendingOrders.push({
      id: 'vec-1',
      kind: 'move_fleet',
      factionId: 'usa',
      fleetId: scout.id,
      targetSpacePos: targetSpace,
    });
    const usaVec = vecState.factions.find((f) => f.id === 'usa')!;
    const speedBefore = computeDynamicShipSpeed(scout, usaVec, vecState.bodies).effectiveSpeedAU;
    vecState = advanceMonth(vecState);
    const scoutT1 = vecState.fleets.find((f) => f.id === scout.id)!;
    expect(isFleetInTransit(scoutT1)).toBe(true);
    expect(scoutT1.bodyId).toBeNull();
    const rT1 = Math.hypot(scoutT1.spacePos!.xAU, scoutT1.spacePos!.zAU);
    expect(rT1).toBeCloseTo(3.0 + speedBefore, 2);
    expect(scoutT1.spacePos!.zAU).toBeGreaterThan(0); // co-orbited CCW
    const etaT1 = computeLiveRemainingEta(scoutT1, vecState)!;
    const expectedRemT1 = Math.hypot(
      scoutT1.targetSpacePos!.xAU - scoutT1.spacePos!.xAU,
      scoutT1.targetSpacePos!.zAU - scoutT1.spacePos!.zAU
    );
    expect(etaT1.remainingDistanceAU).toBeCloseTo(expectedRemT1, 2);

    // Mid-transit hull damage + fuel starvation dynamically slow the en-route ship
    const damagedState = structuredClone(vecState) as GameState;
    const dmgShip = damagedState.fleets.find((f) => f.id === scout.id)!;
    const dmgUsa = damagedState.factions.find((f) => f.id === 'usa')!;
    dmgShip.hull = Math.round(dmgShip.maxHull * 0.35);
    dmgUsa.resources.gas = 0;
    const etaDamaged = computeLiveRemainingEta(dmgShip, damagedState)!;
    expect(etaDamaged.breakdown.hullDamageFactor).toBeLessThan(1);
    expect(etaDamaged.breakdown.supplyFactor).toBe(0.5);
    expect(etaDamaged.currentSpeedAU).toBeLessThan(etaT1.currentSpeedAU);
    expect(etaDamaged.etaMonths).toBeGreaterThan(etaT1.etaMonths);
    const prevDmgR = Math.hypot(dmgShip.spacePos!.xAU, dmgShip.spacePos!.zAU);
    const afterDmgTick = advanceMonth(damagedState);
    const dmgAfter = afterDmgTick.fleets.find((f) => f.id === scout.id)!;
    const actualDmgStep = Math.hypot(dmgAfter.spacePos!.xAU, dmgAfter.spacePos!.zAU) - prevDmgR;
    expect(actualDmgStep).toBeCloseTo(etaDamaged.currentSpeedAU, 2);

    // Mid-transit propulsion tech unlock dynamically speeds up the en-route ship
    const techState = structuredClone(vecState) as GameState;
    const techUsa = techState.factions.find((f) => f.id === 'usa')!;
    techUsa.unlockedTechs.push('fusion_torch_drives');
    const techShip = techState.fleets.find((f) => f.id === scout.id)!;
    const etaBoosted = computeLiveRemainingEta(techShip, techState)!;
    expect(etaBoosted.currentSpeedAU).toBeGreaterThan(etaT1.currentSpeedAU);
    expect(etaBoosted.etaMonths).toBeLessThanOrEqual(etaT1.etaMonths);
    const preBoostR = Math.hypot(techShip.spacePos!.xAU, techShip.spacePos!.zAU);
    const afterBoostTick = advanceMonth(techState);
    const boostAfter = afterBoostTick.fleets.find((f) => f.id === scout.id)!;
    expect(Math.hypot(boostAfter.spacePos!.xAU, boostAfter.spacePos!.zAU) - preBoostR).toBeCloseTo(
      etaBoosted.currentSpeedAU,
      2
    );

    // Free-space staging move arrives at the co-orbited dummy planet coordinate (bodyId === null)
    let spaceState = createInitialGameState();
    const stager = spaceState.fleets.find((f) => f.factionId === 'usa')!;
    const initialTarget = { xAU: 1.4, zAU: 0.2 };
    spaceState.pendingOrders.push({
      id: 'space-1',
      kind: 'move_fleet',
      factionId: 'usa',
      fleetId: stager.id,
      targetSpacePos: initialTarget,
    });
    for (let i = 0; i < 6; i++) spaceState = advanceMonth(spaceState);
    const staged = spaceState.fleets.find((f) => f.id === stager.id)!;
    const expectedDummy = advanceDummyPlanetCoord(initialTarget, 6, starMassSolar);
    expect(staged.bodyId).toBeNull();
    expect(staged.spacePos).not.toBeNull();
    expect(Math.hypot(staged.spacePos!.xAU, staged.spacePos!.zAU)).toBeCloseTo(
      Math.hypot(initialTarget.xAU, initialTarget.zAU),
      1
    );
    expect(
      Math.hypot(
        staged.spacePos!.xAU - expectedDummy.xAU,
        staged.spacePos!.zAU - expectedDummy.zAU
      )
    ).toBeLessThan(0.025);

    // Mixed chained waypoints: Moon -> Deep Space -> Mars
    state.pendingOrders.push({
      id: 'wp-1',
      kind: 'move_fleet',
      factionId: 'usa',
      fleetId: fleet.id,
      targetBodyId: moon.id,
      appendWaypoint: true,
    });
    state = advanceMonth(state);
    state.pendingOrders.push({
      id: 'wp-space',
      kind: 'move_fleet',
      factionId: 'usa',
      fleetId: fleet.id,
      targetSpacePos: { xAU: 1.25, zAU: 0.3 },
      appendWaypoint: true,
    });
    state = advanceMonth(state);
    state.pendingOrders.push({
      id: 'wp-2',
      kind: 'move_fleet',
      factionId: 'usa',
      fleetId: fleet.id,
      targetBodyId: mars.id,
      appendWaypoint: true,
    });
    for (let i = 0; i < 16; i++) {
      state = advanceMonth(state);
    }
    const updated = state.fleets.find((f) => f.id === fleet.id)!;
    expect(updated.bodyId).toBe(mars.id);
    expect(updated.waypoints.length).toBe(0);
  });

  it('supports modular ship & station designers with gravity-well badges', () => {
    const ship = computeShipDesignStats(
      'ftl_vessel',
      {
        propulsion: 'ntr_core',
        power: 'fission_bus',
        cargo: 'cryo_bay',
        sensors: 'deep_relay',
        weapons: 'torpedo_rack',
      },
      'Enterprise NX-01'
    );
    expect(ship.badge).toBe('FTL ONLY');
    expect(ship.isFtl).toBe(true);
    expect(ship.canEnterAtmosphere).toBe(false);
    expect(ship.attack).toBeGreaterThan(SHIP_CLASSES.ftl_vessel.attack);

    const stn = computeStationDesignStats('aerostat', ['gas_scoop', 'solar_radiator'], 'Venus Lab');
    expect(stn.chassis).toBe('aerostat');
    expect(stn.roleIcon).toBe('gas_scoop');
    expect((stn.outputs.nobleGases ?? 0)).toBeGreaterThan(0);
  });

  it('achieves Victory via Ally, Buy, Conquer, and FTL Vessel paths', () => {
    let allyState = createInitialGameState();
    for (const r of allyState.factions.filter((f) => !f.isPlayer)) {
      allyState.factions[0].diplomacy[r.id].treatyActive = true;
    }
    allyState = advanceMonth(allyState);
    expect(allyState.victory.achieved).toBe(true);
    expect(allyState.victory.path).toBe('unification_ally');

    let buyState = createInitialGameState();
    for (const r of buyState.factions.filter((f) => !f.isPlayer)) {
      buyState.factions[0].buyoutPressure[r.id] = 100;
    }
    buyState = advanceMonth(buyState);
    expect(buyState.victory.achieved).toBe(true);
    expect(buyState.victory.path).toBe('unification_buy');

    let conqState = createInitialGameState();
    const earth = getBodyByName(conqState, 'Earth');
    earth.orbitalZone.slots[1].ownerFactionId = 'usa';
    earth.orbitalZone.slots[1].module = 'defense_grid';
    for (const r of conqState.factions.filter((f) => !f.isPlayer)) {
      conqState.factions[0].diplomacy[r.id].blockaded = true;
    }
    conqState = advanceMonth(conqState);
    expect(conqState.victory.achieved).toBe(true);
    expect(conqState.victory.path).toBe('unification_conquer');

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

  it('uses exact 87 Earth anchor cities (Denver, Dakar, Dar es Salaam, San Francisco, Minneapolis, Miami), polar cap <= 2, full landmass barriers, and zero syllable-soup names', () => {
    const state = createInitialGameState();
    const earth = getBodyByName(state, 'Earth');
    expect(EARTH_ANCHOR_CITIES.length).toBe(87);
    expect(earth.voronoiCells.length).toBe(113); // 87 cities + 2 polar + 24 ocean

    // Verify new anchors
    expect(earth.voronoiCells.some((c) => c.name === 'Denver')).toBe(true);
    expect(earth.voronoiCells.some((c) => c.name === 'Dakar')).toBe(true);
    expect(earth.voronoiCells.some((c) => c.name === 'Dar es Salaam')).toBe(true);
    expect(earth.voronoiCells.some((c) => c.name === 'San Francisco')).toBe(true);
    expect(earth.voronoiCells.some((c) => c.name === 'Minneapolis')).toBe(true);
    expect(earth.voronoiCells.some((c) => c.name === 'Miami')).toBe(true);

    // Verify no syllable-soup names on Earth
    expect(earth.voronoiCells.some((c) => /Zenlan|Solnaor|Verel|Galarra/i.test(c.name))).toBe(false);

    // Polar land cap (|lat| > 66°) strictly <= 2
    const polarLand = earth.voronoiCells.filter((c) => !c.isOcean && Math.abs(c.lat) > 66);
    expect(polarLand.length).toBe(2);

    // Full water-barrier landmass locks
    expect(getEarthLandmassIdAtLatLon(21.49, 39.69, true)).toBe(6);  // Jeddah (Arabia/Eurasia)
    expect(getEarthLandmassIdAtLatLon(21.0, 37.0, true)).toBe(8);    // Sudan Red Sea coast (Africa)
    expect(getEarthLandmassIdAtLatLon(36.81, 10.18, true)).toBe(8);  // Tunis (Africa)
    expect(getEarthLandmassIdAtLatLon(40.42, -3.70, true)).toBe(6);  // Madrid (Eurasia)
    expect(getEarthLandmassIdAtLatLon(51.51, -0.13, true)).toBe(7);  // London (British Isles)
    expect(getEarthLandmassIdAtLatLon(48.86, 2.35, true)).toBe(6);   // Paris (Continental Eurasia)
    expect(getEarthLandmassIdAtLatLon(35.68, 139.65, true)).toBe(9); // Tokyo (Japan)
    expect(getEarthLandmassIdAtLatLon(34.69, 135.50, true)).toBe(9); // Osaka (Japan)
    expect(getEarthLandmassIdAtLatLon(37.57, 126.98, true)).toBe(6); // Seoul (mainland)
    expect(getEarthLandmassIdAtLatLon(14.60, 121.48, true)).toBe(10);// Manila (Philippines)
    expect(getEarthLandmassIdAtLatLon(-6.21, 106.85, true)).toBe(11);// Jakarta (Indonesia)
    expect(getEarthLandmassIdAtLatLon(-33.87, 151.21, true)).toBe(12);// Sydney (Oceania)
    expect(getEarthLandmassIdAtLatLon(18.74, -69.68, true)).toBe(4); // Santo Domingo (Caribbean)
    expect(getEarthLandmassIdAtLatLon(72.0, -40.0, true)).toBe(5);   // Greenland
    expect(getEarthLandmassIdAtLatLon(-79.0, 105.0, true)).toBe(13); // Antarctica

    // Red Sea barrier: Jeddah NEVER claims Sudan's African coast!
    expect(findVoronoiCellAtLatLon(earth.voronoiCells, 21.49, 39.69, 6)?.name).toBe('Jeddah');
    expect(findVoronoiCellAtLatLon(earth.voronoiCells, 21.0, 37.0, 8)?.name).not.toBe('Jeddah');
    expect(findVoronoiCellAtLatLon(earth.voronoiCells, 35.68, 139.65, 9)?.name).toBe('Tokyo');
    expect(findVoronoiCellAtLatLon(earth.voronoiCells, 34.69, 135.50, 9)?.name).toBe('Osaka');
    expect(findVoronoiCellAtLatLon(earth.voronoiCells, 37.57, 126.98, 6)?.name).toBe('Seoul');
    expect(findVoronoiCellAtLatLon(earth.voronoiCells, -6.21, 106.85, 11)?.name).toBe('Jakarta');
    expect(findVoronoiCellAtLatLon(earth.voronoiCells, 18.74, -69.68, 4)?.name).toBe('Santo Domingo');

    // Every land cell matches Earth landmask & ocean overflow lands safely on land (when a land cell is open)
    const oceanCells = earth.voronoiCells.filter((c) => c.isOcean);
    expect(isEarthLandAtLatLon(23, 13)).toBe(true);
    expect(isEarthLandAtLatLon(25, -40)).toBe(false);
    const earthCopy = earth.voronoiCells.map((c) => ({ ...c }));
    const openIdx = earthCopy.findIndex((c) => !c.isOcean && !c.ownerFactionId);
    earthCopy[openIdx] = { ...earthCopy[openIdx], district: null, construction: null };
    const overflowFromOcean = findNearestValidEmptyCell(earthCopy, oceanCells[0].id);
    expect(overflowFromOcean).not.toBeNull();
    expect(overflowFromOcean?.isOcean).toBe(false);

    // No Earth cell south of -40° is labeled "Fertile Basin"
    expect(
      earth.voronoiCells.filter((c) => c.lat < -40 && /Fertile Basin/i.test(c.biome)).length
    ).toBe(0);
  });

  it('keeps Mercury vacuum-accurate with no atmospheric deposit badges and computes Beijing tile economy', () => {
    const state = createInitialGameState();
    const mercury = getBodyByName(state, 'Mercury');
    expect(mercury.pressureBar).toBe(0);
    expect(mercury.atmosphereType).toBe('Vacuum');
    expect(Object.keys(mercury.gases).length).toBe(0);
    expect(mercury.depositRichness.oxygen).toBeLessThan(0.25);
    expect(mercury.depositRichness.nobleGases).toBeLessThan(0.25);

    const moon = getBodyByName(state, 'Moon');
    expect(moon.depositRichness.oxygen).toBeLessThan(0.25);
    expect(moon.depositRichness.water).toBeGreaterThanOrEqual(0.45);
    expect(moon.depositRichness.nobleGases).toBeGreaterThanOrEqual(0.95);

    expect(formatGasFormula('N2')).toBe('N₂');
    expect(formatGasFormula('CO2')).toBe('CO₂');
    expect(formatGasFormula('O2')).toBe('O₂');

    const earth = getBodyByName(state, 'Earth');
    const beijing = earth.voronoiCells.find((c) => c.name === 'Beijing');
    expect(beijing).toBeDefined();
    const owner = beijing!.ownerFactionId
      ? state.factions.find((f) => f.id === beijing!.ownerFactionId) ?? null
      : null;
    const overview = computeTileOverview(beijing!, earth, owner, state);
    expect(overview.population).toBeGreaterThan(10_000_000);
    expect(overview.gdpBillions).toBeGreaterThan(100);
    expect(overview.hasEconomy).toBe(true);
    expect(
      Object.values(overview.effectiveOutputs).some((v) => (v ?? 0) > 0) ||
        Object.values(overview.effectiveResearch).some((v) => (v ?? 0) > 0)
    ).toBe(true);
  });

  it('builds game scale with linear distances (1 AU = 10 solar diameters) and log planet sizes (Jupiter = Sun)', () => {
    const state = createInitialGameState();
    const bp = buildSystem3DBlueprint(state.starSystem, 'game');
    const sun = bp.stars[0];
    expect(sun.visualRadius).toBeCloseTo(GAME_SUN_VISUAL_RADIUS, 3);

    const allPlanets = bp.zones.flatMap((z) => z.planets);
    const earth = allPlanets.find((p) => p.planet.role === 'Earth')!;
    const mars = allPlanets.find((p) => p.planet.role === 'Mars')!;
    const jupiter = allPlanets.find((p) => p.planet.role === 'Jupiter')!;
    expect(earth).toBeDefined();
    expect(mars).toBeDefined();
    expect(jupiter).toBeDefined();

    // Jupiter visual size matches the Sun's visual size in game scale
    expect(Math.abs(jupiter.visualRadius - sun.visualRadius)).toBeLessThan(0.02);

    // 1 AU = 10 visual solar diameters (20 visual solar radii)
    expect(Math.abs(earth.orbitRadiusScene - 20 * sun.visualRadius)).toBeLessThan(0.05);

    // Orbital distances scale strictly linearly with AU
    expect(mars.orbitRadiusScene / earth.orbitRadiusScene).toBeCloseTo(
      mars.planet.a / earth.planet.a,
      3
    );
    expect(jupiter.orbitRadiusScene / earth.orbitRadiusScene).toBeCloseTo(
      jupiter.planet.a / earth.planet.a,
      3
    );

    // Inverse AU <-> scene coordinate round-trip is exact
    const [sx, sz] = auPointToScene(3.5, -2.1, bp);
    const back = scenePointToAU(sx, sz, bp);
    expect(back.xAU).toBeCloseTo(3.5, 2);
    expect(back.zAU).toBeCloseTo(-2.1, 2);
  });

  it('keeps staged open-space ships co-orbiting at constant separation from Earth like a dummy planet', () => {
    let state = createInitialGameState();
    const earth0 = getBodyByName(state, 'Earth');
    const e0 = getBodyCoordsAU(earth0, state.bodies);
    const offsetAngle = 0.12; // ~0.12 AU ahead along Earth's orbit
    const startAngle = Math.atan2(e0.zAU, e0.xAU) + offsetAngle;
    const fleet = state.fleets.find((f) => f.factionId === 'usa')!;
    fleet.bodyId = null;
    fleet.spacePos = {
      xAU: Math.cos(startAngle) * earth0.orbitAU,
      zAU: Math.sin(startAngle) * earth0.orbitAU,
    };
    const initialDist = Math.hypot(fleet.spacePos.xAU - e0.xAU, fleet.spacePos.zAU - e0.zAU);

    for (let m = 0; m < 6; m++) state = advanceMonth(state);
    const earth6 = getBodyByName(state, 'Earth');
    const e6 = getBodyCoordsAU(earth6, state.bodies);
    const f6 = state.fleets.find((f) => f.id === fleet.id)!;
    const dist6 = Math.hypot(f6.spacePos!.xAU - e6.xAU, f6.spacePos!.zAU - e6.zAU);
    // Earth's real eccentricity (e=0.017) creates ~0.04 AU equation-of-center drift vs a circular dummy orbit
    expect(Math.abs(dist6 - initialDist)).toBeLessThan(0.06);
    // Earth & dummy planet both progressed ~180 degrees around the Sun
    expect(e6.xAU * e0.xAU + e6.zAU * e0.zAU).toBeLessThan(-0.9);

    for (let m = 0; m < 6; m++) state = advanceMonth(state);
    const earth12 = getBodyByName(state, 'Earth');
    const e12 = getBodyCoordsAU(earth12, state.bodies);
    const f12 = state.fleets.find((f) => f.id === fleet.id)!;
    const dist12 = Math.hypot(f12.spacePos!.xAU - e12.xAU, f12.spacePos!.zAU - e12.zAU);
    expect(Math.abs(dist12 - initialDist)).toBeLessThan(0.06);

    // Ordering from Earth to a dummy planet 0.15 AU ahead arrives beside Earth's new orbital position
    let moveState = createInitialGameState();
    const mEarth0 = getBodyByName(moveState, 'Earth');
    const me0 = getBodyCoordsAU(mEarth0, moveState.bodies);
    const leadAngle = Math.atan2(me0.zAU, me0.xAU) + 0.15;
    const targetDummy = {
      xAU: Math.cos(leadAngle) * mEarth0.orbitAU,
      zAU: Math.sin(leadAngle) * mEarth0.orbitAU,
    };
    const mFleet = moveState.fleets.find((f) => f.factionId === 'usa' && f.bodyId === mEarth0.id)!;
    moveState.pendingOrders.push({
      id: 'dummy-rdv',
      kind: 'move_fleet',
      factionId: 'usa',
      fleetId: mFleet.id,
      targetSpacePos: targetDummy,
    });
    for (let m = 0; m < 3; m++) moveState = advanceMonth(moveState);
    const mEarth3 = getBodyByName(moveState, 'Earth');
    const me3 = getBodyCoordsAU(mEarth3, moveState.bodies);
    const mf3 = moveState.fleets.find((f) => f.id === mFleet.id)!;
    expect(isFleetInTransit(mf3)).toBe(false);
    expect(mf3.bodyId).toBeNull();
    const dAtArrival = Math.hypot(mf3.spacePos!.xAU - me3.xAU, mf3.spacePos!.zAU - me3.zAU);
    expect(dAtArrival).toBeCloseTo(2 * mEarth3.orbitAU * Math.sin(0.15 / 2), 1);

    // Remains locked beside Earth after 3 more months (within real eccentricity equation-of-center)
    for (let m = 0; m < 3; m++) moveState = advanceMonth(moveState);
    const mEarth6 = getBodyByName(moveState, 'Earth');
    const me6 = getBodyCoordsAU(mEarth6, moveState.bodies);
    const mf6 = moveState.fleets.find((f) => f.id === mFleet.id)!;
    const dAfter3More = Math.hypot(mf6.spacePos!.xAU - me6.xAU, mf6.spacePos!.zAU - me6.zAU);
    expect(Math.abs(dAfter3More - dAtArrival)).toBeLessThan(0.06);
  });
});
