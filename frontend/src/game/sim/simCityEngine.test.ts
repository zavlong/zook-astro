import { describe, expect, it } from 'vitest';
import {
  CITY_FLAG_BLUEPRINT,
  CITY_FLAG_UNDER_CONSTRUCTION,
  CITY_POINT_FLOATS,
  MAX_COLONY_CITIES,
  packCityPointsStorage,
} from '../../core/rendering/webgpu/planetGen/planetCityField';
import { DISTRICT_LIST, DISTRICTS } from './catalog';
import { runMonthlyEconomy } from './economyTick';
import { createInitialGameState } from './initialState';
import {
  advanceDailySimCityConstruction,
  bulldozeSimCityPin,
  bulldozeSimCityRoad,
  clearSimCityBlueprints,
  commitSimCityBlueprints,
  computePinAreaKm2,
  computeSurfacePinCost,
  computeTileAreaDistrictRollup,
  mapPinKindToDistrict,
  moveDraftBlueprintPin,
  placeSimCityPinWithEscrow,
  placeSimCityRoadWithEscrow,
  REFERENCE_DISTRICT_AREA_KM2,
} from './simCityEngine';
import { SURFACE_PIN_LIST, surfacePinsToCityPoints } from './surfacePins';

describe('SimCity Phase 1 — area-measured districts, escrow, blueprints, construction & bulldoze', () => {
  it('escrows area-scaled costs immediately, starts construction timers, and refunds 100% on bulldoze', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    player.resources.alloys = 200;
    player.resources.polymers = 200;
    player.resources.energy = 200;
    player.resources.silicates = 200;
    player.resources.money = 300;
    const startAlloys = player.resources.alloys;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    const chicago = earth.voronoiCells.find((c) => c.name === 'Chicago')!;
    const dir = chicago.localDir ?? chicago.dir;
    const R = 637_100;
    const rad = 1350 / R;
    const expectedArea = computePinAreaKm2(rad, R);
    const expectedCost = computeSurfacePinCost('agriculture_brush', expectedArea);

    const placed = placeSimCityPinWithEscrow(
      base,
      player.id,
      earth.id,
      chicago.id,
      'agriculture_brush',
      dir,
      rad,
      R,
      { isDraft: false }
    );
    expect(placed.ok).toBe(true);
    const pAfter = placed.state.factions.find((f) => f.isPlayer)!;
    expect(pAfter.resources.alloys).toBeCloseTo(startAlloys - (expectedCost.alloys ?? 0), 1);

    const pin = placed.state.bodies
      .find((b) => b.id === earth.id)!
      .voronoiCells.find((c) => c.id === chicago.id)!
      .surfacePins![0];
    expect(pin.areaKm2).toBeCloseTo(expectedArea, 2);
    expect(pin.constructionDaysRemaining).toBeGreaterThan(0);

    // Bulldoze refunds 100%
    const bulldozed = bulldozeSimCityPin(placed.state, player.id, earth.id, chicago.id, pin.id);
    expect(bulldozed.factions.find((f) => f.isPlayer)!.resources.alloys).toBeCloseTo(startAlloys, 1);
    expect(
      bulldozed.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!.surfacePins
    ).toHaveLength(0);
  });

  it('supports Shift draft blueprints at 0 cost, relocating drafts, atomic commit, clear, and road refund', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    player.resources.alloys = 200;
    player.resources.electronics = 200;
    player.resources.polymers = 200;
    player.resources.silicates = 200;
    player.resources.energy = 200;
    player.resources.money = 300;
    const startMoney = player.resources.money;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    const chicago = earth.voronoiCells.find((c) => c.name === 'Chicago')!;
    const d0 = chicago.localDir ?? chicago.dir;
    const d1: [number, number, number] = [d0[0] + 0.002, d0[1], d0[2] + 0.001];
    const R = 637_100;

    // Draft pin costs 0
    const draftRes = placeSimCityPinWithEscrow(
      base,
      player.id,
      earth.id,
      chicago.id,
      'dome_core',
      d0,
      440 / R,
      R,
      { isDraft: true }
    );
    expect(draftRes.ok).toBe(true);
    expect(draftRes.state.factions.find((f) => f.isPlayer)!.resources.money).toBe(startMoney);
    const draftPin = draftRes.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!.surfacePins![0];
    expect(draftPin.isDraft).toBe(true);

    // Relocate draft pin
    const moved = moveDraftBlueprintPin(draftRes.state, earth.id, chicago.id, draftPin.id, d1);
    const movedPin = moved.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!.surfacePins![0];
    expect(movedPin.localDir).not.toEqual(draftPin.localDir);

    // Add draft road
    const withRoad = placeSimCityRoadWithEscrow(moved, player.id, earth.id, chicago.id, [d0, d1], {
      roadType: 'highway',
      widthM: 18,
      resolvedRadiusM: R,
      isDraft: true,
    });
    expect(withRoad.ok).toBe(true);
    expect(withRoad.state.factions.find((f) => f.isPlayer)!.resources.money).toBe(startMoney);

    // Commit blueprints atomically
    const committed = commitSimCityBlueprints(withRoad.state, player.id, earth.id, chicago.id, R);
    expect(committed.ok).toBe(true);
    const cCell = committed.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!;
    expect(cCell.surfacePins![0].isDraft).toBe(false);
    expect(cCell.surfaceRoads![0].isDraft).toBe(false);
    expect(committed.state.factions.find((f) => f.isPlayer)!.resources.money).toBeLessThan(startMoney);

    // Bulldoze road refunds its exact paid cost
    const preRoadRefund = committed.state.factions.find((f) => f.isPlayer)!.resources.money;
    const roadPaid = cCell.surfaceRoads![0].paidCost?.money ?? 0;
    const afterRoadBulldoze = bulldozeSimCityRoad(
      committed.state,
      player.id,
      earth.id,
      chicago.id,
      cCell.surfaceRoads![0].id
    );
    expect(afterRoadBulldoze.factions.find((f) => f.isPlayer)!.resources.money).toBeCloseTo(
      preRoadRefund + roadPaid,
      1
    );

    // Clear removes draft pins only
    const extraDraft = placeSimCityPinWithEscrow(
      afterRoadBulldoze,
      player.id,
      earth.id,
      chicago.id,
      'spaceport',
      d0,
      360 / R,
      R,
      { isDraft: true }
    ).state;
    const cleared = clearSimCityBlueprints(extraDraft, earth.id, chicago.id);
    const finalPins = cleared.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!.surfacePins!;
    expect(finalPins).toHaveLength(1);
    expect(finalPins[0].isDraft).toBe(false);
  });

  it('scales economy yields proportionally by completed areaKm2 and packs construction/blueprint flags', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    player.resources.alloys = 500;
    player.resources.polymers = 500;
    player.resources.energy = 500;
    player.resources.water = 500;
    player.resources.ammonia = 500;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    const chicago = earth.voronoiCells.find((c) => c.name === 'Chicago')!;
    const d0 = chicago.localDir ?? chicago.dir;
    const R = 637_100;

    // Place 2 agri brush areas (total ~8 km²) + 1 draft dome
    let s = placeSimCityPinWithEscrow(base, player.id, earth.id, chicago.id, 'agriculture_brush', d0, 1128 / R, R).state;
    s = placeSimCityPinWithEscrow(s, player.id, earth.id, chicago.id, 'agriculture_brush', d0, 1128 / R, R).state;
    s = placeSimCityPinWithEscrow(s, player.id, earth.id, chicago.id, 'dome_core', d0, 440 / R, R, { isDraft: true }).state;

    const preCell = s.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!;
    const preRollup = computeTileAreaDistrictRollup(preCell, earth);
    expect(preRollup.totalDistrictAreaKm2).toBe(0); // still under construction
    expect(preRollup.constructingCount).toBe(2);
    expect(preRollup.draftCount).toBe(1);

    // Pack flags verify constructing & blueprint bits
    const pts = surfacePinsToCityPoints(earth, [preCell], { resolvedRadiusM: R });
    const buf = new Float32Array(MAX_COLONY_CITIES * CITY_POINT_FLOATS);
    packCityPointsStorage(pts, buf, 0);
    expect(buf[6] & CITY_FLAG_UNDER_CONSTRUCTION).toBeTruthy();
    expect(buf[2 * CITY_POINT_FLOATS + 6] & CITY_FLAG_BLUEPRINT).toBeTruthy();

    // Advance 60 days so construction completes
    const done = advanceDailySimCityConstruction(s, 60);
    expect(done.completedCount).toBe(2);
    const doneCell = done.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!;
    const doneRollup = computeTileAreaDistrictRollup(doneCell, earth);
    expect(doneRollup.byDistrict.agriculture!.areaKm2).toBeCloseTo(8.0, 0);
    expect(doneRollup.byDistrict.agriculture!.areaFactor).toBeCloseTo(8.0 / REFERENCE_DISTRICT_AREA_KM2, 0);

    // Compare monthly economy food yield with vs without completed 8 km² farmland
    const sBaseEco = structuredClone(base);
    sBaseEco.factions.find((f) => f.isPlayer)!.resources.water = 500;
    sBaseEco.factions.find((f) => f.isPlayer)!.resources.ammonia = 500;
    runMonthlyEconomy(sBaseEco);
    const sDoneEco = structuredClone(done.state);
    runMonthlyEconomy(sDoneEco);
    expect(sDoneEco.factions.find((f) => f.isPlayer)!.netFlow.food).toBeGreaterThan(
      sBaseEco.factions.find((f) => f.isPlayer)!.netFlow.food + 8
    );
  });

  it('supports Industrial Zone km² economy even on empty claimed tiles and maps every Tile View building 1:1', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    player.resources.metals = 500;
    player.resources.silicates = 500;
    player.resources.organics = 500;
    player.resources.energy = 500;
    player.resources.alloys = 500;
    player.resources.electronics = 500;
    player.resources.polymers = 500;
    player.resources.money = 500;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    const claimCell = earth.voronoiCells.find((c) => !c.isOcean && !c.ownerFactionId)!;
    claimCell.ownerFactionId = player.id;
    claimCell.district = null;
    const dir = claimCell.localDir ?? claimCell.dir;
    const R = 637_100;

    // 1. Industrial Zone escrow -> construction -> alloy/polymer/money output on cell.district === null
    const placed = placeSimCityPinWithEscrow(base, player.id, earth.id, claimCell.id, 'industrial_brush', dir, 1128 / R, R);
    expect(placed.ok).toBe(true);
    const done = advanceDailySimCityConstruction(placed.state, 60);
    const dCell = done.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === claimCell.id)!;
    const rollup = computeTileAreaDistrictRollup(dCell, earth);
    expect(rollup.industrialAreaKm2).toBeCloseTo(4.0, 0);

    const sBaseEco = structuredClone(base);
    runMonthlyEconomy(sBaseEco);
    const sDoneEco = structuredClone(done.state);
    runMonthlyEconomy(sDoneEco);
    expect(sDoneEco.factions.find((f) => f.isPlayer)!.netFlow.alloys).toBeGreaterThan(
      sBaseEco.factions.find((f) => f.isPlayer)!.netFlow.alloys + 1
    );
    expect(sDoneEco.factions.find((f) => f.isPlayer)!.netFlow.polymers).toBeGreaterThan(
      sBaseEco.factions.find((f) => f.isPlayer)!.netFlow.polymers + 1
    );

    // 2. Every DistrictType in DISTRICTS maps 1:1 to a placeable SimCity pin kind
    const mappedDistricts = new Set(
      SURFACE_PIN_LIST.map((s) => mapPinKindToDistrict(s.id)).filter(Boolean)
    );
    for (const def of DISTRICT_LIST) {
      expect(mappedDistricts.has(def.id), `Missing SimCity counterpart for ${def.id}`).toBe(true);
    }
    expect(DISTRICTS.trade_exchange.label).toBe('Trade Exchange');

    // 3. Tech-gated building (`deep_mine`) rejects placement before tech unlock
    const lockedRes = placeSimCityPinWithEscrow(base, player.id, earth.id, claimCell.id, 'deep_mine', dir, 300 / R, R);
    expect(lockedRes.ok).toBe(false);
    expect(lockedRes.reason).toContain('technology');

    // 4. All discrete buildings emit normalized seed < 1 so built models are NEVER blue
    const chicago = earth.voronoiCells.find((c) => c.name === 'Chicago')!;
    const sTrade = placeSimCityPinWithEscrow(base, player.id, earth.id, chicago.id, 'trade_exchange', chicago.localDir ?? chicago.dir, 340 / R, R);
    expect(sTrade.ok).toBe(true);
    const pts = surfacePinsToCityPoints(
      earth,
      [sTrade.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!]
    );
    expect(pts[0].landmarkType).toBe(3);
    expect(pts[0].seed).toBeLessThan(1.0);
  });
});
