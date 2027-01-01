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
  computeBuildingTooltipStats,
  computePinAreaKm2,
  computeSurfacePinCost,
  computeTileAreaDistrictRollup,
  isResidentialPinKind,
  mapPinKindToDistrict,
  moveDraftBlueprintPin,
  placeSimCityPinWithEscrow,
  placeSimCityRoadWithEscrow,
  REFERENCE_DISTRICT_AREA_KM2,
} from './simCityEngine';
import { computeTileOverview } from './tileOverview';
import { buildPlanetParamsForBody } from '../../core/rendering/webgpu/planetGen/planetParamsBuilder';
import {
  buildSurfacePinRoadNetwork,
  findBestAutoPinDir,
  snapRoadPointToHubRingOrPin,
  SURFACE_PIN_LIST,
  surfacePinsToCityPoints,
} from './surfacePins';
import { createFieldContext } from './planetFieldSampler';
import type { GameState } from './types';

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

  it('supports crater suppression, seaport, planetary capital, extreme habitats, outer-hexagon road snapping & building tooltips', () => {
    const base = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    const R = 6_371_000 / 10;

    // 1. Atmospheric crater suppression (Earth == 0, Mars/airless > 0.5)
    const earthZone = base.starSystem.zones[earth.sourceZoneIdx];
    const earthPlanet = earthZone.bodies[earth.sourceBodyIdx] as any;
    const earthParams = buildPlanetParamsForBody(earthPlanet, null, earthZone, base.starSystem.hierarchy.stars);
    expect(earthParams.craterDensity).toBe(0);

    const mars = base.bodies.find((b) => b.name === 'Mars');
    if (mars) {
      const mZone = base.starSystem.zones[mars.sourceZoneIdx];
      const mPlanet = mZone.bodies[mars.sourceBodyIdx] as any;
      const mParams = buildPlanetParamsForBody(mPlanet, null, mZone, base.starSystem.hierarchy.stars);
      expect(mParams.craterDensity).toBeGreaterThan(0.5);
    }

    // 2. Seaport coastal/ocean rule + landmarkType 8
    const wealthy: GameState = {
      ...base,
      factions: base.factions.map((f) =>
        f.id === player.id
          ? {
              ...f,
              resources: {
                ...f.resources,
                alloys: 500,
                electronics: 500,
                polymers: 500,
                money: 500,
                silicates: 500,
                energy: 500,
              },
              unlockedTechs: [...f.unlockedTechs, 'extreme_habitats'],
            }
          : f
      ),
    };
    const inland = earth.voronoiCells.find((c) => c.ownerFactionId === player.id && !c.isCoastal && !c.isOcean)!;
    const coastal = earth.voronoiCells.find((c) => c.ownerFactionId === player.id && c.isCoastal && !c.isOcean)!;
    const ctx = createFieldContext(earth, wealthy.seed);
    const flatCoastDir = findBestAutoPinDir(coastal, earth, 'seaport', [], ctx, R).dir;
    const seaportInland = placeSimCityPinWithEscrow(wealthy, player.id, earth.id, inland.id, 'seaport', inland.localDir ?? inland.dir, 360 / R, R);
    expect(seaportInland.ok).toBe(false);
    expect(seaportInland.reason).toContain('coastal');
    const seaportCoast = placeSimCityPinWithEscrow(wealthy, player.id, earth.id, coastal.id, 'seaport', flatCoastDir, 360 / R, R);
    expect(seaportCoast.ok, seaportCoast.reason).toBe(true);
    const coastPts = surfacePinsToCityPoints(
      earth,
      [seaportCoast.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === coastal.id)!],
      { resolvedRadiusM: R }
    );
    expect(coastPts.some((p) => p.landmarkType === 8)).toBe(true);

    // 3. Planetary Capital limit 1 per planet + landmarkType 9
    const cap1 = placeSimCityPinWithEscrow(wealthy, player.id, earth.id, coastal.id, 'planetary_capital', flatCoastDir, 420 / R, R);
    expect(cap1.ok).toBe(true);
    const cap2 = placeSimCityPinWithEscrow(cap1.state, player.id, earth.id, inland.id, 'planetary_capital', inland.localDir ?? inland.dir, 420 / R, R);
    expect(cap2.ok).toBe(false);
    expect(cap2.reason).toContain('Limit: 1');
    const capPts = surfacePinsToCityPoints(
      earth,
      [cap1.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === coastal.id)!],
      { resolvedRadiusM: R }
    );
    expect(capPts.some((p) => p.landmarkType === 9)).toBe(true);

    // 4. Marine & Polar Habitats unlocks ocean claiming + floating/domed emissions
    const ocean = earth.voronoiCells.find((c) => c.isOcean)!;
    const oceanOwned = { ...ocean, ownerFactionId: player.id };
    const oceanPts = surfacePinsToCityPoints(
      earth,
      [
        {
          ...oceanOwned,
          surfacePins: [
            {
              id: 'pin-fl-1',
              cellId: ocean.id,
              factionId: player.id,
              kind: 'seaport',
              localDir: ocean.localDir ?? ocean.dir,
              lat: ocean.lat,
              lon: ocean.lon,
              radiusRad: 360 / R,
              isManual: true,
              locked: true,
              deltaMW: -8,
              deltaPopCap: 120_000,
              deltaUpkeep: 2,
            },
          ],
        },
      ],
      { resolvedRadiusM: R }
    );
    expect(oceanPts[0].isFloating).toBe(true);

    // 5. Road snapping to downtown snaps flush to outer HEXAGON ring road (6 sides), NOT center
    const dtRes = placeSimCityPinWithEscrow(wealthy, player.id, earth.id, coastal.id, 'downtown_seed', flatCoastDir, 560 / R, R);
    expect(dtRes.ok, dtRes.reason).toBe(true);
    const dtCell = dtRes.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === coastal.id)!;
    const dtSites = surfacePinsToCityPoints(earth, [dtCell], { resolvedRadiusM: R });
    const net = buildSurfacePinRoadNetwork(earth, dtCell, dtSites, R, 2028, null);
    expect(net.roadSegments.length).toBe(6);
    const snap = snapRoadPointToHubRingOrPin(flatCoastDir, net.citySites, net.roadSegments, dtCell.surfacePins ?? [], [], R);
    expect(snap.snappedLabel).toContain('Ring Road');
    const distFromCenter = Math.acos(
      Math.max(-1, Math.min(1, snap.dir[0] * flatCoastDir[0] + snap.dir[1] * flatCoastDir[1] + snap.dir[2] * flatCoastDir[2]))
    );
    expect(distFromCenter).toBeGreaterThan(300 / R);

    // 6. Building tooltip stats are strictly per-building (NOT city totals), pop only for residential kinds
    const constructingStats = computeBuildingTooltipStats(dtCell.surfacePins![0], dtCell, earth, player, dtRes.state);
    expect(constructingStats.status).toBe('Constructing');
    expect(constructingStats.tracksPopulation).toBe(true);
    expect(constructingStats.employmentJobs).toBeGreaterThan(0);
    const builtPin = { ...dtCell.surfacePins![0], constructionDaysRemaining: 0 };
    const builtStats = computeBuildingTooltipStats(builtPin, dtCell, earth, player, dtRes.state);
    expect(builtStats.status).toBe('Built');
    expect(builtStats.gdpBillions).toBeGreaterThan(0);
    expect(builtStats.population).toBeGreaterThan(0);

    // Pregenerated non-residential Spaceport shows strictly its own jobs & GDP, NO population
    expect(isResidentialPinKind('spaceport')).toBe(false);
    expect(isResidentialPinKind('residential_brush')).toBe(true);
    expect(isResidentialPinKind('dome_core')).toBe(true);
    expect(isResidentialPinKind('downtown_seed')).toBe(true);
    const pregenSp = {
      ...builtPin,
      id: 'pregen-dist-houston',
      kind: 'spaceport' as const,
      districtType: 'spaceport' as const,
      label: 'Spaceport',
    };
    const baseOverview = computeTileOverview(coastal, earth, player, wealthy);
    const pregenSpStats = computeBuildingTooltipStats(pregenSp, coastal, earth, player, wealthy, baseOverview);
    expect(pregenSpStats.tracksPopulation).toBe(false);
    expect(pregenSpStats.population).toBe(0);
    expect(pregenSpStats.employmentJobs).toBe(18_000);
    expect(pregenSpStats.gdpBillions).toBeLessThan(30);

    // Player Spaceport GDP matches exact delta added to City Stats total
    const spPlace = placeSimCityPinWithEscrow(wealthy, player.id, earth.id, coastal.id, 'spaceport', flatCoastDir, 360 / R, R);
    expect(spPlace.ok, spPlace.reason).toBe(true);
    const spCellBuilt = {
      ...spPlace.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === coastal.id)!,
    };
    spCellBuilt.surfacePins = spCellBuilt.surfacePins!.map((p) => ({ ...p, constructionDaysRemaining: 0 }));
    const afterOverview = computeTileOverview(spCellBuilt, earth, player, spPlace.state);
    const playerSpStats = computeBuildingTooltipStats(spCellBuilt.surfacePins![0], spCellBuilt, earth, player, spPlace.state, afterOverview);
    expect(afterOverview.gdpBillions - baseOverview.gdpBillions).toBeCloseTo(playerSpStats.gdpBillions, 1);
    expect(afterOverview.population).toBe(baseOverview.population);

    // 7. Nuclear Fission (starting) and Fusion (late tech) power plants are BUILDINGS, NOT districts
    expect('fission_plant' in DISTRICTS).toBe(false);
    expect('fusion_plant' in DISTRICTS).toBe(false);
    expect(mapPinKindToDistrict('fission_plant')).toBeNull();
    expect(mapPinKindToDistrict('fusion_plant')).toBeNull();
    expect(isResidentialPinKind('fission_plant')).toBe(false);
    expect(isResidentialPinKind('fusion_plant')).toBe(false);

    const wealthyWithActinides: GameState = {
      ...wealthy,
      factions: wealthy.factions.map((f) =>
        f.id === player.id ? { ...f, resources: { ...f.resources, actinides: 100 } } : f
      ),
    };
    const fissionRes = placeSimCityPinWithEscrow(
      wealthyWithActinides,
      player.id,
      earth.id,
      coastal.id,
      'fission_plant',
      flatCoastDir,
      360 / R,
      R
    );
    expect(fissionRes.ok, fissionRes.reason).toBe(true);
    const fCellBuilt = {
      ...fissionRes.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === coastal.id)!,
    };
    fCellBuilt.surfacePins = fCellBuilt.surfacePins!.map((p) => ({ ...p, constructionDaysRemaining: 0 }));
    const fPts = surfacePinsToCityPoints(earth, [fCellBuilt], { resolvedRadiusM: R });
    expect(fPts.some((p) => p.landmarkType === 10)).toBe(true);
    const fOverview = computeTileOverview(fCellBuilt, earth, player, fissionRes.state);
    expect((fOverview.effectiveOutputs.energy ?? 0) - (baseOverview.effectiveOutputs.energy ?? 0)).toBeCloseTo(22, 1);
    const fStats = computeBuildingTooltipStats(fCellBuilt.surfacePins![0], fCellBuilt, earth, player, fissionRes.state, fOverview);
    expect(fStats.tracksPopulation).toBe(false);
    expect(fStats.population).toBe(0);
    expect(fStats.employmentJobs).toBe(4_500);
    expect(fStats.outputs.energy).toBeGreaterThan(20);

    // Fusion plant rejected without fusion_torch_drives, allowed once unlocked
    const fusionLocked = placeSimCityPinWithEscrow(
      wealthyWithActinides,
      player.id,
      earth.id,
      coastal.id,
      'fusion_plant',
      flatCoastDir,
      390 / R,
      R
    );
    expect(fusionLocked.ok).toBe(false);
    const withFusionTech: GameState = {
      ...wealthyWithActinides,
      factions: wealthyWithActinides.factions.map((f) =>
        f.id === player.id ? { ...f, unlockedTechs: [...f.unlockedTechs, 'fusion_torch_drives'] } : f
      ),
    };
    const fusionRes = placeSimCityPinWithEscrow(
      withFusionTech,
      player.id,
      earth.id,
      coastal.id,
      'fusion_plant',
      flatCoastDir,
      390 / R,
      R
    );
    expect(fusionRes.ok, fusionRes.reason).toBe(true);
    const fuCellBuilt = {
      ...fusionRes.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === coastal.id)!,
    };
    fuCellBuilt.surfacePins = fuCellBuilt.surfacePins!.map((p) => ({ ...p, constructionDaysRemaining: 0 }));
    const fuPts = surfacePinsToCityPoints(earth, [fuCellBuilt], { resolvedRadiusM: R });
    expect(fuPts.some((p) => p.landmarkType === 11)).toBe(true);
    const fuOverview = computeTileOverview(fuCellBuilt, earth, player, fusionRes.state);
    expect((fuOverview.effectiveOutputs.energy ?? 0) - (baseOverview.effectiveOutputs.energy ?? 0)).toBeCloseTo(65, 1);
  });
});
