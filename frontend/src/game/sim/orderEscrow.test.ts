import { describe, expect, it } from 'vitest';
import { DAYS_PER_MONTH } from '../../sim/propulsion';
import {
  computeTileClaimCost,
  DISTRICTS,
  ORBITAL_MODULES,
  RESEARCH_FIELDS,
  SHIP_CLASSES,
} from './catalog';
import {
  computeResearchFlowBreakdown,
  computeResourceFlowBreakdown,
} from './economyTick';
import { createInitialGameState } from './initialState';
import {
  cancelOrderWithRefund,
  destroyDistrictWithRefund,
  queueOrderWithUpfrontCost,
  renameTile,
  replaceDistrictWithRefund,
} from './orderEscrow';
import { createGameSimRunner, stepDayOnRunner, updateContinuous } from './simLoop';
import { advanceMonth } from './tickEngine';
import { computeTileOverview } from './tileOverview';
import { evaluateTileClaimReachability } from './tileReachability';
import { habitabilityToHex, resourceModeTileHex } from './tileTerrainData';

describe('orderEscrow (immediate upfront costs, refunds, destroy/replace & daily ship launches)', () => {
  it('deducts claim_tile, build_district, build_orbital, and build_ship immediately and avoids double-charging on turn tick', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    earth.isHomeworld = false; // Test legacy escrow/claim flow on habitable non-homeworld body
    const unclaimed = earth.voronoiCells.find(
      (c) => !c.isOcean && c.ownerFactionId === null && evaluateTileClaimReachability(earth, c, player.id).allowed
    )!;
    const ownedEmpty = earth.voronoiCells.find(
      (c) => !c.isOcean && c.ownerFactionId === player.id && !c.district && !c.construction
    ) ?? (() => {
      const c = earth.voronoiCells.find((x) => !x.isOcean && x.ownerFactionId === player.id)!;
      c.district = null;
      c.construction = null;
      return c;
    })();
    const emptyOrbit = earth.orbitalZone.slots.find((s) => !s.ownerFactionId && !s.construction)!;

    // Ensure ample resources so all orders succeed
    player.resources.population = 500;
    player.resources.money = 500;
    player.resources.alloys = 500;
    player.resources.electronics = 500;
    player.resources.polymers = 500;
    player.resources.silicates = 500;
    player.resources.metals = 500;
    player.resources.water = 500;
    player.resources.lanthanides = 500;

    const claimCost = computeTileClaimCost(earth, unclaimed, player);
    const startPop = player.resources.population;
    const startMoney = player.resources.money;
    const startAlloys = player.resources.alloys;

    let s = queueOrderWithUpfrontCost(
      base,
      player.id,
      { kind: 'claim_tile', bodyId: earth.id, cellId: unclaimed.id },
      'ord-claim'
    );
    const pAfterClaim = s.factions.find((f) => f.isPlayer)!;
    expect(pAfterClaim.resources.population).toBeCloseTo(startPop - (claimCost.population ?? 0), 2);
    expect(pAfterClaim.resources.money).toBeCloseTo(startMoney - (claimCost.money ?? 0), 2);

    const distCost = DISTRICTS.energy.cost;
    s = queueOrderWithUpfrontCost(
      s,
      player.id,
      { kind: 'build_district', bodyId: earth.id, cellId: ownedEmpty.id, district: 'energy' },
      'ord-dist'
    );
    const orbCost = ORBITAL_MODULES.propellant_depot.cost;
    s = queueOrderWithUpfrontCost(
      s,
      player.id,
      { kind: 'build_orbital', bodyId: earth.id, slotIndex: emptyOrbit.slotIndex, module: 'propellant_depot' },
      'ord-orb'
    );
    const shipCost = SHIP_CLASSES.probe.cost;
    s = queueOrderWithUpfrontCost(
      s,
      player.id,
      { kind: 'build_ship', bodyId: earth.id, shipClass: 'probe' },
      'ord-ship'
    );

    const pQueued = s.factions.find((f) => f.isPlayer)!;
    const expectedAlloysSpent =
      (distCost.alloys ?? 0) + (orbCost.alloys ?? 0) + (shipCost.alloys ?? 0);
    expect(pQueued.resources.alloys).toBeCloseTo(startAlloys - expectedAlloysSpent, 2);

    // Advance month — netFlow changes alloys slightly, but ZERO second deduction occurs!
    const preNet = pQueued.netFlow.alloys ?? 0;
    const afterTick = advanceMonth(s);
    const pAfterTick = afterTick.factions.find((f) => f.isPlayer)!;
    const earthAfter = afterTick.bodies.find((b) => b.name === 'Earth')!;
    expect(earthAfter.voronoiCells.find((c) => c.id === unclaimed.id)!.ownerFactionId).toBe(player.id);
    expect(earthAfter.voronoiCells.find((c) => c.id === ownedEmpty.id)!.construction?.item).toBe('energy');
    expect(afterTick.shipQueue.length + afterTick.fleets.length).toBeGreaterThan(base.fleets.length);
    // Double-charging would drop alloys by another full expectedAlloysSpent (~50+).
    expect(Math.abs(pAfterTick.resources.alloys - (pQueued.resources.alloys + preNet))).toBeLessThan(expectedAlloysSpent * 0.5);
  });

  it('launches WEGO move_fleet and build_ship orders on exact daily ticks without waiting for month-end', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    const mars = base.bodies.find((b) => b.name === 'Mars')!;
    const shuttle = base.fleets.find((f) => f.factionId === player.id && f.shipClass === 'shuttle') ?? base.fleets.find((f) => f.factionId === player.id)!;
    player.resources.alloys = 500;
    player.resources.electronics = 500;
    player.resources.polymers = 500;

    // 1. Queue build_ship in WEGO -> enters shipQueue immediately with daily countdown
    let s = queueOrderWithUpfrontCost(base, player.id, {
      kind: 'build_ship',
      bodyId: earth.id,
      shipClass: 'probe',
    });
    expect(s.shipQueue).toHaveLength(1);
    const totalDays = s.shipQueue[0].daysRemaining!;
    expect(totalDays).toBeGreaterThanOrEqual(25);

    // 2. Queue move_fleet to Mars in WEGO
    s = queueOrderWithUpfrontCost(s, player.id, {
      kind: 'move_fleet',
      fleetId: shuttle.id,
      targetBodyId: mars.id,
      arrivalMode: 'orbit',
    });
    expect(s.pendingOrders.some((o) => o.kind === 'move_fleet')).toBe(true);

    // Step 1 day -> ship launches IMMEDIATELY without advancing the full month!
    const runner = createGameSimRunner(s);
    const day1 = stepDayOnRunner(runner);
    expect(day1.crossedMonth).toBe(false);
    expect(day1.state.month).toBe(base.month);
    expect(day1.state.pendingOrders.some((o) => o.kind === 'move_fleet')).toBe(false);
    const launchedShuttle = day1.state.fleets.find((f) => f.id === shuttle.id)!;
    expect(launchedShuttle.targetBodyId).toBe(mars.id);

    // Continue stepping days -> probe commissions on its exact completion day
    let commissioned = false;
    for (let d = 2; d <= totalDays + 5; d++) {
      const res = stepDayOnRunner(runner);
      if (res.shipsLaunchedCount > 0) {
        commissioned = true;
        break;
      }
    }
    expect(commissioned).toBe(true);
    expect(runner.state.shipQueue).toHaveLength(0);
    expect(runner.state.fleets.length).toBeGreaterThan(base.fleets.length);
  });

  it('refunds exact resources on cancel and on rejected pre-paid orders', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    earth.isHomeworld = false; // Test cancel/reject refund flow without Earth sovereign lock
    const unclaimed = earth.voronoiCells.find(
      (c) => !c.isOcean && c.ownerFactionId === null && evaluateTileClaimReachability(earth, c, player.id).allowed
    )!;
    const startMoney = player.resources.money;
    const startPop = player.resources.population;

    const queued = queueOrderWithUpfrontCost(
      base,
      player.id,
      { kind: 'claim_tile', bodyId: earth.id, cellId: unclaimed.id },
      'ord-cancel'
    );
    expect(queued.factions.find((f) => f.isPlayer)!.resources.money).toBeLessThan(startMoney);

    const cancelled = cancelOrderWithRefund(queued, 'ord-cancel');
    expect(cancelled.pendingOrders).toHaveLength(0);
    expect(cancelled.factions.find((f) => f.isPlayer)!.resources.money).toBeCloseTo(startMoney, 2);
    expect(cancelled.factions.find((f) => f.isPlayer)!.resources.population).toBeCloseTo(startPop, 2);

    // Rejecting a pre-paid claim (already claimed by rival before tick) refunds paidCost
    const paid = queueOrderWithUpfrontCost(
      base,
      player.id,
      { kind: 'claim_tile', bodyId: earth.id, cellId: unclaimed.id },
      'ord-reject'
    );
    const rival = paid.factions.find((f) => !f.isPlayer)!;
    paid.bodies.find((b) => b.name === 'Earth')!.voronoiCells.find((c) => c.id === unclaimed.id)!.ownerFactionId = rival.id;
    const afterMoneyBeforeTick = paid.factions.find((f) => f.isPlayer)!.resources.money;
    const afterTick = advanceMonth(paid);
    const afterMoneyAfterTick = afterTick.factions.find((f) => f.isPlayer)!.resources.money;
    expect(afterMoneyAfterTick).toBeGreaterThan(afterMoneyBeforeTick);
  });

  it('destroys and replaces owned districts with full initial build-cost refund', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    earth.isHomeworld = false; // Test destroy/replace refund flow without Earth terrestrial cap
    const built = earth.voronoiCells.find(
      (c) => c.ownerFactionId === player.id && c.district === 'energy'
    ) ?? earth.voronoiCells.find((c) => c.ownerFactionId === player.id && c.district !== null)!;
    const oldCost = DISTRICTS[built.district!].cost;
    player.resources.alloys = 200;
    player.resources.electronics = 200;
    player.resources.polymers = 200;
    player.resources.metals = 200;
    player.resources.silicates = 200;

    const destroyed = destroyDistrictWithRefund(base, player.id, earth.id, built.id);
    const afterDestroyCell = destroyed.bodies.find((b) => b.name === 'Earth')!.voronoiCells.find((c) => c.id === built.id)!;
    expect(afterDestroyCell.district).toBeNull();
    expect(afterDestroyCell.ownerFactionId).toBe(player.id);
    expect(destroyed.factions.find((f) => f.isPlayer)!.resources.alloys).toBeCloseTo(
      200 + (oldCost.alloys ?? 0),
      2
    );

    const replaced = replaceDistrictWithRefund(
      base,
      player.id,
      earth.id,
      built.id,
      'extraction',
      'ord-replace'
    );
    const netAlloys = 200 + (oldCost.alloys ?? 0) - (DISTRICTS.extraction.cost.alloys ?? 0);
    expect(replaced.factions.find((f) => f.isPlayer)!.resources.alloys).toBeCloseTo(netAlloys, 2);
    expect(replaced.pendingOrders.some((o) => o.id === 'ord-replace' && o.kind === 'build_district')).toBe(true);
  });

  it('fast-tracks RTwP build_ship onto shipQueue and launches on exact daily ticks', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'rtwp' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    player.resources.alloys = 500;
    player.resources.electronics = 500;
    player.resources.polymers = 500;

    const queued = queueOrderWithUpfrontCost(base, player.id, {
      kind: 'build_ship',
      bodyId: earth.id,
      shipClass: 'probe',
    });
    expect(queued.pendingOrders).toHaveLength(0);
    expect(queued.shipQueue).toHaveLength(1);
    const totalDays = queued.shipQueue[0].daysRemaining!;
    expect(totalDays).toBeGreaterThanOrEqual(25);

    const fleetsBefore = queued.fleets.length;
    const runner = createGameSimRunner(queued);
    let launched = false;
    let launchDay = 0;
    for (let d = 1; d <= totalDays + 5; d++) {
      const res = updateContinuous(runner, base.month + d / DAYS_PER_MONTH, 1 / DAYS_PER_MONTH);
      if (res.shipsLaunchedCount > 0) {
        launched = true;
        launchDay = d;
        break;
      }
    }
    expect(launched).toBe(true);
    expect(launchDay).toBeGreaterThanOrEqual(totalDays - 1);
    expect(runner.state.fleets.length).toBe(fleetsBefore + 1);
    expect(runner.state.shipQueue).toHaveLength(0);
  });

  it('computes tile-scale regional pop, GDP, and urban % (not city-only figures)', () => {
    const state = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const earth = state.bodies.find((b) => b.name === 'Earth')!;
    const nyCell = earth.voronoiCells.find((c) => c.name === 'New York')!;
    const delhiCell = earth.voronoiCells.find((c) => c.name === 'Delhi')!;
    const nyOwner = state.factions.find((f) => f.id === nyCell.ownerFactionId) ?? null;
    const delhiOwner = state.factions.find((f) => f.id === delhiCell.ownerFactionId) ?? null;

    const ny = computeTileOverview(nyCell, earth, nyOwner, state);
    const delhi = computeTileOverview(delhiCell, earth, delhiOwner, state);

    expect(ny.population).toBeGreaterThan(35_000_000);
    expect(ny.gdpBillions).toBeGreaterThan(1_200);
    expect(ny.urbanPct).toBeGreaterThanOrEqual(75);
    expect(ny.urbanPct).toBeLessThanOrEqual(92);
    expect(ny.urbanLabel).toBe(`${ny.urbanPct}%`);

    expect(delhi.population).toBeGreaterThan(45_000_000);
    expect(delhi.urbanPct).toBeLessThan(45);
  });

  it('groups resource and research breakdowns strictly by tile/module type and matches advanceMonth', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;

    // Give USA a second University / Research Hub so grouping shows ×2
    const secondTile = earth.voronoiCells.find((c) => c.name === 'Denver')!;
    secondTile.ownerFactionId = player.id;
    secondTile.district = 'urban_research';

    const state = advanceMonth(base);
    const pAfter = state.factions.find((f) => f.isPlayer)!;
    const bd = computeResourceFlowBreakdown(state, pAfter.id);
    const rbd = computeResearchFlowBreakdown(state, pAfter.id);

    // No individual city names allowed in any income or expense row
    const forbiddenCities = ['New York', 'Houston', 'Chicago', 'Los Angeles', 'Atlanta', 'Denver'];
    for (const row of [...bd.money.incomes, ...bd.energy.incomes, ...bd.energy.expenses]) {
      for (const city of forbiddenCities) {
        expect(row.source).not.toContain(city);
      }
    }

    const uniMoney = bd.money.incomes.find((r) => r.source === 'University / Research Hub');
    expect(uniMoney).toBeDefined();
    expect(uniMoney!.detail).toBe('×2');
    expect(bd.money.incomes.some((r) => r.source === 'National Baseline')).toBe(true);
    expect(bd.energy.expenses.length).toBeGreaterThan(0);
    expect(bd.energy.net).toBeCloseTo(bd.energy.totalIncome - bd.energy.totalExpense, 2);
    expect(bd.money.net).toBeCloseTo(bd.money.totalIncome - bd.money.totalExpense, 2);

    // Research breakdowns match faction.researchPerMonth for all 5 fields
    for (const field of RESEARCH_FIELDS) {
      expect(rbd[field].totalExpense).toBe(0);
      expect(rbd[field].totalIncome).toBeCloseTo(pAfter.researchPerMonth[field], 1);
      expect(rbd[field].net).toBeCloseTo(rbd[field].totalIncome, 2);
    }
    const uniPhys = rbd.physics.incomes.find((r) => r.source === 'University / Research Hub');
    expect(uniPhys?.detail).toBe('×2');
  });

  it('enforces adjacent or sea-only tile claim reachability across Earth and off-world bodies', () => {
    const state = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const usa = state.factions.find((f) => f.id === 'usa')!;
    const earth = state.bodies.find((b) => b.name === 'Earth')!;
    earth.isHomeworld = false; // Test landmass/coastal sea-only geometry independently of Phase 1 Earth sovereignty
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    usa.resources.population = 500;
    usa.resources.money = 1000;

    const denver = earth.voronoiCells.find((c) => c.name === 'Denver')!;
    const bogota = earth.voronoiCells.find((c) => c.name === 'Bogotá')!;
    const mexico = earth.voronoiCells.find((c) => c.name === 'Mexico City')!;
    const novosibirsk = earth.voronoiCells.find((c) => c.name === 'Novosibirsk')!;
    const santoDomingo = earth.voronoiCells.find((c) => c.name === 'Santo Domingo')!;
    const casablanca = earth.voronoiCells.find((c) => c.name === 'Casablanca')!;
    const london = earth.voronoiCells.find((c) => c.name === 'London')!;

    // USA starts with adjacent North American cities
    expect(evaluateTileClaimReachability(earth, denver, usa.id)).toMatchObject({ allowed: true, mode: 'adjacent' });
    expect(evaluateTileClaimReachability(earth, mexico, usa.id)).toMatchObject({ allowed: true, mode: 'adjacent' });

    // Bogotá is reachable by land via Mexico City (Panama isthmus) -> BLOCKED!
    expect(evaluateTileClaimReachability(earth, bogota, usa.id).allowed).toBe(false);
    const blockedQueue = queueOrderWithUpfrontCost(state, usa.id, {
      kind: 'claim_tile',
      bodyId: earth.id,
      cellId: bogota.id,
    });
    expect(blockedQueue.pendingOrders).toHaveLength(0);
    expect(blockedQueue.factions.find((f) => f.id === usa.id)!.resources.money).toBe(1000);

    // Novosibirsk is landlocked on Eurasia -> BLOCKED!
    expect(evaluateTileClaimReachability(earth, novosibirsk, usa.id).allowed).toBe(false);

    // Overseas coastal tiles (Santo Domingo / Casablanca) -> ALLOWED by sea!
    // Already-claimed London (EU) -> BLOCKED!
    expect(evaluateTileClaimReachability(earth, santoDomingo, usa.id)).toMatchObject({ allowed: true, mode: 'sea_only' });
    expect(evaluateTileClaimReachability(earth, casablanca, usa.id)).toMatchObject({ allowed: true, mode: 'sea_only' });
    expect(evaluateTileClaimReachability(earth, london, usa.id).allowed).toBe(false);

    // Once USA claims Mexico City, Bogotá becomes directly adjacent -> ALLOWED!
    mexico.ownerFactionId = usa.id;
    expect(evaluateTileClaimReachability(earth, bogota, usa.id)).toMatchObject({ allowed: true, mode: 'adjacent' });

    // Mars (no ocean): first claim is a foothold, second must be adjacent
    const m0 = mars.voronoiCells.find((c) => !c.isOcean)!;
    expect(evaluateTileClaimReachability(mars, m0, usa.id)).toMatchObject({ allowed: true, mode: 'foothold' });
    m0.ownerFactionId = usa.id;
    const adjMars = mars.voronoiCells.find((c) => c.siteIndex !== m0.siteIndex && m0.neighbors.includes(c.siteIndex))!;
    const farMars = mars.voronoiCells.find((c) => c.siteIndex !== m0.siteIndex && !m0.neighbors.includes(c.siteIndex));
    expect(evaluateTileClaimReachability(mars, adjMars, usa.id)).toMatchObject({ allowed: true, mode: 'adjacent' });
    if (farMars) {
      expect(evaluateTileClaimReachability(mars, farMars, usa.id).allowed).toBe(false);
    }
  });

  it('renames tiles cleanly while preserving baseName and authentic regional Pop/GDP', () => {
    const state = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const earth = state.bodies.find((b) => b.name === 'Earth')!;
    const nyBefore = earth.voronoiCells.find((c) => c.name === 'New York')!;
    const ovBefore = computeTileOverview(nyBefore, earth, state.factions[0], state);

    // Blank names are ignored
    expect(renameTile(state, earth.id, nyBefore.id, '   ')).toBe(state);

    const renamed = renameTile(state, earth.id, nyBefore.id, '  New Amsterdam  ');
    const earthAfter = renamed.bodies.find((b) => b.name === 'Earth')!;
    const nyAfter = earthAfter.voronoiCells.find((c) => c.id === nyBefore.id)!;
    expect(nyAfter.name).toBe('New Amsterdam');
    expect(nyAfter.baseName).toBe('New York');

    const ovAfter = computeTileOverview(nyAfter, earthAfter, renamed.factions[0], renamed);
    expect(ovAfter.population).toBe(ovBefore.population);
    expect(ovAfter.gdpBillions).toBe(ovBefore.gdpBillions);
  });

  it('assigns every tile resource distribution summing to 100% and valid habitability scores', () => {
    const state = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const earth = state.bodies.find((b) => b.name === 'Earth')!;
    earth.isHomeworld = false; // Test landmass/coastal sea-only geometry independently of Phase 1 Earth sovereignty
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const moon = state.bodies.find((b) => b.name === 'Moon')!;

    for (const body of [earth, mars, moon]) {
      for (const cell of body.voronoiCells) {
        const ov = computeTileOverview(cell, body, null, state);
        expect(ov.resourceDistribution.length).toBeGreaterThanOrEqual(3);
        const pctSum = ov.resourceDistribution.reduce((s, e) => s + e.pct, 0);
        expect(pctSum).toBe(100);
        expect(ov.habitabilityPct).toBeGreaterThanOrEqual(0);
        expect(ov.habitabilityPct).toBeLessThanOrEqual(100);
        expect(habitabilityToHex(ov.habitabilityPct / 100)).toMatch(/^#[0-9a-f]{6}$/i);
        expect(resourceModeTileHex(cell, body, 'dominant').hex).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }

    const ny = computeTileOverview(earth.voronoiCells.find((c) => c.name === 'New York')!, earth, null, state);
    const ant = computeTileOverview(earth.voronoiCells.find((c) => c.name === 'Antarctic Frontier')!, earth, null, state);
    const marsTile = computeTileOverview(mars.voronoiCells[0], mars, null, state);
    const moonTile = computeTileOverview(moon.voronoiCells[0], moon, null, state);
    expect(ny.habitabilityPct).toBeGreaterThan(ant.habitabilityPct);
    expect(ny.habitabilityPct).toBeGreaterThan(marsTile.habitabilityPct);
    expect(marsTile.habitabilityPct).toBeGreaterThanOrEqual(moonTile.habitabilityPct);
  });
});
