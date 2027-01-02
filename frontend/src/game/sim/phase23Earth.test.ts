import { describe, expect, it } from 'vitest';
import { generateAiOrders } from './aiPlanner';
import { evaluateSpaceportAndUtilityHealth } from './colonyDemographics';
import { computeShipDesignStats } from './designerCatalog';
import { computeResourceFlowBreakdown, runMonthlyEconomy, updateHomeworldDepletion } from './economyTick';
import { createInitialGameState } from './initialState';
import {
  getOrBuildPlanetLogisticsNetwork,
  invalidatePlanetLogisticsCache,
  recomputeEmpireResourcesFromLocalStockpiles,
  SPACEPORT_TIER_SPECS,
  syncVirtualOrbitalShuttleTransfers,
} from './localLogistics';
import {
  buildSpaceElevatorOnTile,
  evaluateEarthStarvationStatus,
  evaluateSpaceElevatorBuild,
  hasActiveSpaceElevator,
  isEquatorialElevatorTile,
} from './spaceElevator';
import {
  annexEarthSovereignTile,
  evaluateEarthAnnexation,
  evaluateTileSphere,
  investInEarthSphere,
  undermineEarthSphereRival,
} from './sphereOfInfluence';
import { advanceMonth } from './tickEngine';
import { evaluateTradeRoute } from './tradeRoutes';

describe('Phase 2 & 3 — Spheres of Influence, Annexation, Equatorial Space Elevator & Starvation Loop', () => {
  it('models Victoria 2-style Sphere Leader (<=50%) vs Runner-Up half-benefit (<=25%), Invest, Undermine & dividends', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const usa = state.factions.find((f) => f.id === 'usa')!;
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    const jakarta = earth.voronoiCells.find((c) => c.name === 'Jakarta')!;

    // Seeded: CHN 25 (leader), JPN 15 (below threshold -> 0%)
    const initSphere = evaluateTileSphere(jakarta);
    expect(initSphere.leaderId).toBe('chn');
    expect(initSphere.leaderBenefitFrac).toBeCloseTo(0.125, 3);
    expect(initSphere.runnerUpId).toBeNull();
    expect(initSphere.runnerUpBenefitFrac).toBe(0);

    // USA invests twice -> hits 50 (overtakes CHN 19 -> erodes CHN below 20!)
    let s = investInEarthSphere(state, usa.id, earth.id, jakarta.id).state;
    const jAfter1 = s.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === jakarta.id)!;
    expect(jAfter1.influenceByFaction!.usa).toBe(25);
    const sp1 = evaluateTileSphere(jAfter1);
    expect(sp1.leaderId).toBe('usa');
    expect(sp1.leaderBenefitFrac).toBeCloseTo(0.125, 3);

    // Pump USA to 100 and CHN to 80 to confirm scaled half-benefit (0.20) & strict 50%/25% caps
    jAfter1.influenceByFaction = { usa: 100, chn: 80 };
    const capped80 = evaluateTileSphere(jAfter1);
    expect(capped80.leaderId).toBe('usa');
    expect(capped80.leaderBenefitFrac).toBe(0.50);
    expect(capped80.runnerUpId).toBe('chn');
    expect(capped80.runnerUpBenefitFrac).toBe(0.20);

    jAfter1.influenceByFaction = { usa: 100, chn: 100 };
    const capped100 = evaluateTileSphere(jAfter1);
    expect(capped100.leaderBenefitFrac).toBe(0.50);
    expect(capped100.runnerUpBenefitFrac).toBe(0.25);
    jAfter1.influenceByFaction = { usa: 100, chn: 80 };

    // Undermine drops rival CHN by -25
    const under = undermineEarthSphereRival(s, usa.id, earth.id, jakarta.id, 'chn');
    expect(under.ok).toBe(true);
    const jUnder = under.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === jakarta.id)!;
    expect(jUnder.influenceByFaction!.chn).toBe(55);

    // Breakdown popover & monthly economy both reflect Sphere of Influence dividends
    const bd = computeResourceFlowBreakdown(under.state, usa.id, earth.id);
    const hasSphereIncome = Object.values(bd).some((r) =>
      r.incomes.some((item) => item.source === 'Sphere of Influence')
    );
    expect(hasSphereIncome).toBe(true);
  });

  it('enforces orbital military-presence annexation gate and rival trust penalty', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const usa = state.factions.find((f) => f.id === 'usa')!;
    const eu = state.factions.find((f) => f.id === 'eu')!;
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    const denver = earth.voronoiCells.find((c) => c.name === 'Denver')!;
    usa.resources.money = 200;
    usa.resources.population = 60;

    // Starting USA shuttle (ATK 6) + lander (ATK 4) === ATK 10, so strip one to verify gate
    const weakState = {
      ...state,
      fleets: state.fleets.filter((f) => f.id !== 'fl-init-usa-2'),
    };
    const denied = evaluateEarthAnnexation(weakState, usa.id, earth.id, denver.id);
    expect(denied.allowed).toBe(false);
    expect(denied.hasMilitaryPresence).toBe(false);
    expect(annexEarthSovereignTile(weakState, usa.id, earth.id, denver.id).ok).toBe(false);

    // With full stationed fleet (ATK 10 >= 10), annexation succeeds and drops rival trust
    const preTrust = usa.diplomacy[eu.id].trust;
    const annexed = annexEarthSovereignTile(state, usa.id, earth.id, denver.id);
    expect(annexed.ok, annexed.reason).toBe(true);
    const denverAfter = annexed.state.bodies
      .find((b) => b.id === earth.id)!
      .voronoiCells.find((c) => c.id === denver.id)!;
    expect(denverAfter.ownerFactionId).toBe(usa.id);
    expect(denverAfter.isUnalignedSovereign).toBe(false);
    expect(annexed.state.factions.find((f) => f.id === usa.id)!.diplomacy[eu.id].trust).toBe(
      Math.max(0, preTrust - 18)
    );
  });

  it('generates deterministic AI sphere_invest orders on Earth sovereign tiles', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const orders = generateAiOrders(state, { turnIndex: 3 });
    expect(orders.some((o) => o.kind === 'sphere_invest')).toBe(true);
  });

  it('enforces equatorial Space Elevator gate (|lat| <= 12°), Sphere-led build, ~80% launch cost cut & massive throughput', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const usa = state.factions.find((f) => f.id === 'usa')!;
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    const bogota = earth.voronoiCells.find((c) => c.name === 'Bogotá')!;
    const houston = earth.voronoiCells.find((c) => c.name === 'Houston')!;

    expect(isEquatorialElevatorTile(bogota)).toBe(true);
    expect(isEquatorialElevatorTile(houston)).toBe(false);

    // Non-equatorial Houston is blocked
    const hEv = evaluateSpaceElevatorBuild(state, usa.id, earth, houston);
    expect(hEv.allowed).toBe(false);
    expect(hEv.reason).toContain('Equatorial only');

    // Fund USA primary depot & unlock zero_g_drydocks, become Sphere Leader on Bogotá
    usa.unlockedTechs.push('zero_g_drydocks');
    houston.localStockpile!.alloys = 200;
    houston.localStockpile!.polymers = 200;
    houston.localStockpile!.electronics = 200;
    houston.localStockpile!.money = 400;
    usa.resources.alloys = 200;
    usa.resources.polymers = 200;
    usa.resources.electronics = 200;
    usa.resources.money = 400;

    // Not Sphere leader yet -> blocked
    bogota.influenceByFaction = { usa: 10 };
    expect(evaluateSpaceElevatorBuild(state, usa.id, earth, bogota).allowed).toBe(false);

    // Become Sphere leader -> build succeeds & completes after 6 months
    bogota.influenceByFaction = { usa: 45 };
    const built = buildSpaceElevatorOnTile(state, usa.id, earth.id, bogota.id);
    expect(built.ok, built.reason).toBe(true);

    // Compare Earth -> Moon chemical shuttle fuel burn BEFORE vs AFTER Space Elevator
    const moon = built.state.bodies.find((b) => b.name === 'Moon')!;
    const moonCell = moon.voronoiCells.find((c) => !c.isOcean)!;
    moonCell.ownerFactionId = usa.id;
    moonCell.district = 'landing_pad';
    const chemShuttle = computeShipDesignStats(
      'shuttle',
      { propulsion: 'hydrox_bell', power: 'pv_wing', cargo: 'payload_pod', sensors: 'optical_mast', weapons: 'whipple_plate' },
      'ChemShuttle',
      'des-elev-test'
    );
    built.state.shipDesigns.push(chemShuttle);
    const route = {
      factionId: usa.id,
      origin: { bodyId: earth.id, cellId: houston.id, kind: 'tile' as const },
      destination: { bodyId: moon.id, cellId: moonCell.id, kind: 'tile' as const },
      resources: ['electronics' as const],
      preferredDesignId: chemShuttle.id,
      assignedFleetIds: [],
    };
    const beforeElev = evaluateTradeRoute(route, built.state);

    // Advance 6 months to bring Space Elevator online
    let online = built.state;
    for (let m = 0; m < 6; m++) online = advanceMonth(online, { skipSpatialStep: true });
    const onlineEarth = online.bodies.find((b) => b.id === earth.id)!;
    const onlineHouston = onlineEarth.voronoiCells.find((c) => c.id === houston.id)!;
    const onlineUsa = online.factions.find((f) => f.id === usa.id)!;
    expect(hasActiveSpaceElevator(onlineEarth, usa.id)).toBe(true);

    invalidatePlanetLogisticsCache(onlineEarth.id);
    const net = getOrBuildPlanetLogisticsNetwork(onlineEarth, usa.id, online);
    const hComp = net.cellToComp.get(onlineHouston.id)!;
    expect(hComp.spaceportTier).toBe(4);
    expect(hComp.cargoThroughputPerMo).toBe(SPACEPORT_TIER_SPECS[4].cargoThroughputPerMo);
    expect(hComp.launchOverheadMult).toBeCloseTo(0.20, 2);

    const paxHealth = evaluateSpaceportAndUtilityHealth(onlineHouston, onlineEarth, onlineUsa, online);
    expect(paxHealth.spaceportThroughputCap).toBeGreaterThanOrEqual(150_000);

    const afterElev = evaluateTradeRoute(route, online);
    expect(afterElev.originSpaceportTier).toBe(4);
    // ~80% reduction in launch fuel burn!
    expect(afterElev.roundTripFuelBurnUnits).toBeLessThan(beforeElev.roundTripFuelBurnUnits * 0.35);
  });

  it('triggers Earth strategic starvation across Act I->II depletion and rescues Earth fabs via orbital imports', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const usa = state.factions.find((f) => f.id === 'usa')!;
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    const houston = earth.voronoiCells.find((c) => c.name === 'Houston')!;

    // Fast-forward depletion curve to 2028 -> lanthanides & actinides severely depleted
    state.month = 28 * 12;
    updateHomeworldDepletion(state, []);
    expect(state.homeworldDepletion.lanthanideReserveFrac).toBeLessThanOrEqual(0.20);
    expect(state.homeworldDepletion.actinideReserveFrac).toBeLessThanOrEqual(0.45);

    // Drain Earth's local lanthanides stock to trigger starvation alert
    for (const c of earth.voronoiCells) {
      if (c.ownerFactionId === usa.id && c.localStockpile) c.localStockpile.lanthanides = 0.2;
    }
    recomputeEmpireResourcesFromLocalStockpiles(state);
    runMonthlyEconomy(state);
    const alert = evaluateEarthStarvationStatus(state, usa.id);
    expect(alert.warningLevel).toBe('starving');
    expect(alert.starvingResources.some((r) => r.resource === 'lanthanides')).toBe(true);

    // Deliver off-world lanthanide import to Earth's Orbital Station -> virtual shuttle drops it straight to Earth!
    earth.orbitalStockpiles = earth.orbitalStockpiles ?? {};
    earth.orbitalStockpiles[usa.id] = {
      ...(earth.orbitalStockpiles[usa.id] ?? {}),
      lanthanides: 55,
      energy: 20,
    } as any;
    const preLan = earth.voronoiCells
      .filter((c) => c.ownerFactionId === usa.id)
      .reduce((s, c) => s + (c.localStockpile?.lanthanides ?? 0), 0);
    const moved = syncVirtualOrbitalShuttleTransfers(state, 30);
    expect(moved).toBeGreaterThan(20);
    const postLan = earth.voronoiCells
      .filter((c) => c.ownerFactionId === usa.id)
      .reduce((s, c) => s + (c.localStockpile?.lanthanides ?? 0), 0);
    expect(postLan).toBeGreaterThan(preLan + 20);
    void houston;
  });
});
