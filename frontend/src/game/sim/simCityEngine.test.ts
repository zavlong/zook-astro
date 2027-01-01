import { describe, expect, it } from 'vitest';
import {
  CITY_FLAG_BLUEPRINT,
  CITY_FLAG_DOME_CLIPPED,
  CITY_FLAG_DOME_SHELL,
  CITY_FLAG_UNDER_CONSTRUCTION,
  CITY_POINT_FLOATS,
  MAX_COLONY_CITIES,
  packCityPointsStorage,
  ROAD_TYPE_DIRT,
  ROAD_TYPE_DOMED_CORRIDOR,
  ROAD_TYPE_STREET,
} from '../../core/rendering/webgpu/planetGen/planetCityField';
import { DISTRICT_LIST, DISTRICTS } from './catalog';
import { runMonthlyEconomy } from './economyTick';
import { createInitialGameState } from './initialState';
import {
  advanceDailySimCityConstruction,
  applySimCityTerraformWithEscrow,
  applySpecializationModifiers,
  bulldozeSimCityAtDir,
  bulldozeSimCityPin,
  bulldozeSimCityRoad,
  bulldozeSimCityUtility,
  clearSimCityBlueprints,
  commitSimCityBlueprints,
  computeBuildingTooltipStats,
  computePinAreaKm2,
  computeSurfacePinCost,
  computeSurfaceRoadCost,
  computeTerraformCost,
  computeTileAreaDistrictRollup,
  isResidentialPinKind,
  mapPinKindToDistrict,
  moveDraftBlueprintPin,
  placeSimCityPinWithEscrow,
  placeSimCityRoadWithEscrow,
  placeSimCityUtilityWithEscrow,
  REFERENCE_DISTRICT_AREA_KM2,
  updateSimCityPinCustomization,
} from './simCityEngine';
import {
  computeTileGrowthProfile,
  doesTileRequireOxygenGrid,
  evaluateTileSpatialConnectivity,
  validateRoadPath,
} from './simCitySpatial';
import { computeTileOverview } from './tileOverview';
import { buildPlanetParamsForBody } from '../../core/rendering/webgpu/planetGen/planetParamsBuilder';
import {
  ROAD_TYPE_BRIDGE_ARCH,
  ROAD_TYPE_BRIDGE_TRUSS,
  ROAD_TYPE_BRIDGE_VIADUCT,
  ROAD_TYPE_CAUSEWAY,
  ROAD_TYPE_OXYGEN_UNDERGROUND,
  ROAD_TYPE_POWER_UNDERGROUND,
  ROAD_TYPE_TUNNEL,
} from '../../core/rendering/webgpu/planetGen/planetCityRoads';
import {
  buildPregeneratedCityPins,
  buildSurfacePinRoadNetwork,
  catmullRomSplineSphere,
  findBestAutoPinDir,
  isFloatingWaterPinKind,
  scorePinSuitability,
  snapRoadPointToHubRingOrPin,
  SURFACE_PIN_LIST,
  surfacePinsToCityPoints,
  surfaceRoadStrokeToSegments,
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
      { isDraft: false, bypassHomeworldCap: true }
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
      { isDraft: true, bypassHomeworldCap: true }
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
    let s = placeSimCityPinWithEscrow(base, player.id, earth.id, chicago.id, 'agriculture_brush', d0, 1128 / R, R, { bypassHomeworldCap: true }).state;
    s = placeSimCityPinWithEscrow(s, player.id, earth.id, chicago.id, 'agriculture_brush', d0, 1128 / R, R, { bypassHomeworldCap: true }).state;
    s = placeSimCityPinWithEscrow(s, player.id, earth.id, chicago.id, 'dome_core', d0, 440 / R, R, { isDraft: true, bypassHomeworldCap: true }).state;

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
    claimCell.isUnalignedSovereign = false;
    claimCell.ownerFactionId = player.id;
    claimCell.district = null;
    const dir = claimCell.localDir ?? claimCell.dir;
    const R = 637_100;

    // 1. Industrial Zone escrow -> construction -> alloy/polymer/money output on cell.district === null
    const placed = placeSimCityPinWithEscrow(base, player.id, earth.id, claimCell.id, 'industrial_brush', dir, 1128 / R, R, { bypassHomeworldCap: true });
    expect(placed.ok).toBe(true);
    const done = advanceDailySimCityConstruction(placed.state, 60);
    const dCell = done.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === claimCell.id)!;
    const rollup = computeTileAreaDistrictRollup(dCell, earth);
    // Unpowered isolated industrial brush on empty tile runs at 70% efficiency (No Power penalty)
    expect(rollup.industrialAreaKm2).toBeCloseTo(2.8, 1);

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

    // 2. Every grounded DistrictType (excluding macro fuel/antimatter refinery districts) maps 1:1 to a placeable SimCity pin kind
    const mappedDistricts = new Set(
      SURFACE_PIN_LIST.map((s) => mapPinKindToDistrict(s.id)).filter(Boolean)
    );
    const refineryDistricts = new Set(['electrolysis_refinery', 'organics_cracker', 'particle_accelerator']);
    for (const def of DISTRICT_LIST) {
      if (refineryDistricts.has(def.id)) continue;
      expect(mappedDistricts.has(def.id), `Missing SimCity counterpart for ${def.id}`).toBe(true);
    }
    expect(DISTRICTS.trade_exchange.label).toBe('Trade Exchange');

    // 3. Tech-gated building (`deep_mine`) rejects placement before tech unlock
    const lockedRes = placeSimCityPinWithEscrow(base, player.id, earth.id, claimCell.id, 'deep_mine', dir, 300 / R, R, { bypassHomeworldCap: true });
    expect(lockedRes.ok).toBe(false);
    expect(lockedRes.reason).toContain('technology');

    // 4. All discrete buildings emit normalized seed < 1 so built models are NEVER blue
    const chicago = earth.voronoiCells.find((c) => c.name === 'Chicago')!;
    const sTrade = placeSimCityPinWithEscrow(base, player.id, earth.id, chicago.id, 'trade_exchange', chicago.localDir ?? chicago.dir, 340 / R, R, { bypassHomeworldCap: true });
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
    const seaportInland = placeSimCityPinWithEscrow(wealthy, player.id, earth.id, inland.id, 'seaport', inland.localDir ?? inland.dir, 360 / R, R, { bypassHomeworldCap: true });
    expect(seaportInland.ok).toBe(false);
    expect(seaportInland.reason).toContain('coastal');
    const seaportCoast = placeSimCityPinWithEscrow(wealthy, player.id, earth.id, coastal.id, 'seaport', flatCoastDir, 360 / R, R, { bypassHomeworldCap: true });
    expect(seaportCoast.ok, seaportCoast.reason).toBe(true);
    const coastPts = surfacePinsToCityPoints(
      earth,
      [seaportCoast.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === coastal.id)!],
      { resolvedRadiusM: R }
    );
    expect(coastPts.some((p) => p.landmarkType === 8)).toBe(true);

    // 3. Planetary Capital limit 1 per planet + landmarkType 9
    const cap1 = placeSimCityPinWithEscrow(wealthy, player.id, earth.id, coastal.id, 'planetary_capital', flatCoastDir, 420 / R, R, { bypassHomeworldCap: true });
    expect(cap1.ok).toBe(true);
    const cap2 = placeSimCityPinWithEscrow(cap1.state, player.id, earth.id, inland.id, 'planetary_capital', inland.localDir ?? inland.dir, 420 / R, R, { bypassHomeworldCap: true });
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
    const dtRes = placeSimCityPinWithEscrow(wealthy, player.id, earth.id, coastal.id, 'downtown_seed', flatCoastDir, 560 / R, R, { bypassHomeworldCap: true });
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
    expect(isResidentialPinKind('dome_core')).toBe(false);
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
      R,
      { bypassHomeworldCap: true }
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
    expect(fStats.employmentJobs).toBe(4_000);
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
      R,
      { bypassHomeworldCap: true }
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
      R,
      { bypassHomeworldCap: true }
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

  it('auto-curves roads smoothly via centripetal Catmull-Rom, builds 3D bridges, supports Terraform & Crater Dome, adds floating water buildings, and deletes pre-existing buildings', () => {
    const base = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const wealthy: GameState = {
      ...base,
      factions: base.factions.map((f) =>
        f.id === player.id
          ? {
              ...f,
              resources: {
                ...f.resources,
                alloys: 500,
                metals: 500,
                silicates: 500,
                polymers: 500,
                electronics: 500,
                energy: 500,
                money: 1000,
              },
            }
          : f
      ),
    };
    const earth = wealthy.bodies.find((b) => b.name === 'Earth')!;
    const chicago = earth.voronoiCells.find((c) => c.name === 'Chicago')!;
    const coastal = earth.voronoiCells.find((c) => c.ownerFactionId === player.id && c.isCoastal)!;
    const inland = earth.voronoiCells.find((c) => c.ownerFactionId === player.id && !c.isCoastal && !c.isOcean)!;
    const R = 637_100;
    const norm = (v: [number, number, number]): [number, number, number] => {
      const l = Math.hypot(v[0], v[1], v[2]) || 1;
      return [v[0] / l, v[1] / l, v[2] / l];
    };

    // 1. Centripetal Catmull-Rom spline auto-curves 2-point & unequal 1:10 multi-point roads cleanly
    const a = norm([1, 0, 0]);
    const b = norm([1, 0.002, 0.002]);
    const c = norm([1, 0.02, 0.0]);
    const d = norm([1, 0.022, 0.015]);
    const twoPtCurved = catmullRomSplineSphere([a, c], 12);
    const twoPtStraightMid = norm([(a[0] + c[0]) * 0.5, (a[1] + c[1]) * 0.5, (a[2] + c[2]) * 0.5]);
    const twoPtCurvedMid = twoPtCurved[Math.floor(twoPtCurved.length / 2)];
    const bowDist = Math.hypot(
      twoPtCurvedMid[0] - twoPtStraightMid[0],
      twoPtCurvedMid[1] - twoPtStraightMid[1],
      twoPtCurvedMid[2] - twoPtStraightMid[2]
    );
    expect(bowDist).toBeGreaterThan(0.001);

    const multiCurved = catmullRomSplineSphere([a, b, c, d], 12);
    expect(multiCurved.length).toBe(3 * 12 + 1);
    for (const [idx, wp] of [
      [0, a],
      [12, b],
      [24, c],
      [36, d],
    ] as const) {
      expect(Math.hypot(multiCurved[idx][0] - wp[0], multiCurved[idx][1] - wp[1], multiCurved[idx][2] - wp[2])).toBeLessThan(1e-6);
    }

    // 2. Orthogonal road modes: Ground | Bridge | Tunnel × Road | Highway | Tube × Straight | Curved
    const bridgeStraightSegs = surfaceRoadStrokeToSegments(
      { points: [a, c], roadType: 'highway', widthM: 18, curveMode: 'straight', elevationMode: 'bridge' },
      R
    );
    expect(bridgeStraightSegs.length).toBe(1);
    expect(bridgeStraightSegs[0].roadType).toBe(ROAD_TYPE_CAUSEWAY);

    const bridgeSegs = surfaceRoadStrokeToSegments(
      { points: [a, b, c], roadType: 'arterial', widthM: 11, curveMode: 'curved', elevationMode: 'bridge' },
      R
    );
    expect(bridgeSegs.length).toBe(24);
    expect(bridgeSegs.every((s) => s.roadType === ROAD_TYPE_CAUSEWAY)).toBe(true);

    const tunnelSegs = surfaceRoadStrokeToSegments(
      { points: [a, c], roadType: 'highway', widthM: 18, curveMode: 'straight', elevationMode: 'tunnel' },
      R
    );
    expect(tunnelSegs.length).toBe(1);
    expect(tunnelSegs[0].roadType).toBe(ROAD_TYPE_TUNNEL);

    const startMoney = wealthy.factions.find((f) => f.isPlayer)!.resources.money;
    const bridgeRes = placeSimCityRoadWithEscrow(wealthy, player.id, earth.id, chicago.id, [a, c], {
      roadType: 'highway',
      widthM: 18,
      resolvedRadiusM: R,
      curveMode: 'curved',
      elevationMode: 'bridge',
    });
    expect(bridgeRes.ok).toBe(true);
    const bStroke = bridgeRes.state.bodies.find((bb) => bb.id === earth.id)!.voronoiCells.find((cc) => cc.id === chicago.id)!.surfaceRoads![0];
    expect(bStroke.curveMode).toBe('curved');
    expect(bStroke.elevationMode).toBe('bridge');
    const bridgeCostMoney = startMoney - bridgeRes.state.factions.find((f) => f.isPlayer)!.resources.money;
    expect(bridgeCostMoney).toBeGreaterThan(0);
    const bridgeRefunded = bulldozeSimCityRoad(bridgeRes.state, player.id, earth.id, chicago.id, bStroke.id);
    expect(bridgeRefunded.factions.find((f) => f.isPlayer)!.resources.money).toBeCloseTo(startMoney, 1);

    const tunnelRes = placeSimCityRoadWithEscrow(wealthy, player.id, earth.id, chicago.id, [a, c], {
      roadType: 'highway',
      widthM: 18,
      resolvedRadiusM: R,
      curveMode: 'straight',
      elevationMode: 'tunnel',
    });
    expect(tunnelRes.ok).toBe(true);
    const tStroke = tunnelRes.state.bodies.find((bb) => bb.id === earth.id)!.voronoiCells.find((cc) => cc.id === chicago.id)!.surfaceRoads![0];
    expect(tStroke.elevationMode).toBe('tunnel');
    const tunnelCostMoney = startMoney - tunnelRes.state.factions.find((f) => f.isPlayer)!.resources.money;
    expect(tunnelCostMoney).toBeGreaterThan(bridgeCostMoney);
    const tunnelRefunded = bulldozeSimCityRoad(tunnelRes.state, player.id, earth.id, chicago.id, tStroke.id);
    expect(tunnelRefunded.factions.find((f) => f.isPlayer)!.resources.money).toBeCloseTo(startMoney, 1);

    // 3. Manual Terraform escrow + flatness boost + bulldoze 100% refund
    const tDir = chicago.localDir ?? chicago.dir;
    const tRad = 480 / R;
    const tCost = computeTerraformCost(tRad, R);
    const tRes = applySimCityTerraformWithEscrow(wealthy, player.id, earth.id, chicago.id, tDir, tRad, R);
    expect(tRes.ok).toBe(true);
    expect(tRes.state.factions.find((f) => f.isPlayer)!.resources.energy).toBeCloseTo(500 - (tCost.energy ?? 0), 1);
    const tCell = tRes.state.bodies.find((bb) => bb.id === earth.id)!.voronoiCells.find((cc) => cc.id === chicago.id)!;
    expect(tCell.terrainFlattens).toHaveLength(1);
    const flatEval = scorePinSuitability(tDir, 'dome_core', tCell, earth);
    expect(flatEval.suitable).toBe(true);
    expect(flatEval.reason).toBe('Flattened pad');
    const tErased = bulldozeSimCityAtDir(tRes.state, player.id, earth.id, chicago.id, tDir, tRad);
    expect(tErased.factions.find((f) => f.isPlayer)!.resources.energy).toBeCloseTo(500, 1);

    // 4. University physics specialization (+60% / -15%) & Hydroponic agriculture rule
    const rInputs: Record<string, number> = {};
    const rOutputs: Record<string, number> = {};
    const rResearch: Record<string, number> = { physics: 2, materials: 2, engineering: 2 };
    applySpecializationModifiers('university', 'default', 'physics', rInputs, rOutputs, rResearch);
    expect(rResearch.physics).toBeCloseTo(3.2, 2);
    expect(rResearch.materials).toBeCloseTo(1.7, 2);

    const mars = wealthy.bodies.find((bb) => bb.name === 'Mars')!;
    const marsIce = mars.voronoiCells.find((cc) => cc.isIce) ?? mars.voronoiCells[0];
    const marsField = createFieldContext(mars, wealthy.seed);
    const hydroEval = scorePinSuitability(
      marsIce.localDir ?? marsIce.dir,
      'agriculture_brush',
      marsIce,
      mars,
      marsField,
      { subVariant: 'hydroponic' }
    );
    if (marsIce.isIce) {
      expect(hydroEval.suitable).toBe(true);
      expect(hydroEval.reason).toContain('hydroponic');
    }

    // 5. Crater Dome upkeep discount
    const craterEval = scorePinSuitability(tDir, 'dome_core', chicago, earth, undefined, { subVariant: 'crater_dome' });
    const normalDomeEval = scorePinSuitability(tDir, 'dome_core', chicago, earth);
    expect(craterEval.suitable).toBe(true);
    expect(craterEval.deltaUpkeep).toBeLessThanOrEqual(normalDomeEval.deltaUpkeep);

    // 6. Floating water buildings: buildings NOT districts, coastal/ocean allowed, inland blocked, landmark 12..16, economy + refund
    const floatKinds = ['floating_farm', 'floating_residence', 'floating_factory', 'oil_rig', 'tidal_platform'] as const;
    for (const fk of floatKinds) {
      expect(fk in DISTRICTS).toBe(false);
      expect(mapPinKindToDistrict(fk)).toBeNull();
      expect(isFloatingWaterPinKind(fk)).toBe(true);
      expect(isResidentialPinKind(fk)).toBe(fk === 'floating_residence');
      const inlandEval = scorePinSuitability(inland.localDir ?? inland.dir, fk, inland, earth);
      expect(inlandEval.suitable).toBe(false);
      const coastEval = scorePinSuitability(coastal.localDir ?? coastal.dir, fk, coastal, earth);
      expect(coastEval.suitable).toBe(true);
    }

    const oilRes = placeSimCityPinWithEscrow(
      wealthy,
      player.id,
      earth.id,
      coastal.id,
      'oil_rig',
      coastal.localDir ?? coastal.dir,
      175 / R,
      R,
      { bypassHomeworldCap: true }
    );
    expect(oilRes.ok, oilRes.reason).toBe(true);
    const habRes = placeSimCityPinWithEscrow(
      oilRes.state,
      player.id,
      earth.id,
      coastal.id,
      'floating_residence',
      coastal.localDir ?? coastal.dir,
      215 / R,
      R,
      { bypassHomeworldCap: true }
    );
    expect(habRes.ok, habRes.reason).toBe(true);
    const cAfterFloat = {
      ...habRes.state.bodies.find((bb) => bb.id === earth.id)!.voronoiCells.find((cc) => cc.id === coastal.id)!,
    };
    cAfterFloat.surfacePins = cAfterFloat.surfacePins!.map((p) => ({ ...p, constructionDaysRemaining: 0 }));
    const floatPts = surfacePinsToCityPoints(earth, [cAfterFloat], { resolvedRadiusM: R });
    expect(floatPts.some((p) => p.landmarkType === 15 && p.isFloating)).toBe(true);
    expect(floatPts.some((p) => p.landmarkType === 13 && p.isFloating)).toBe(true);

    const baseCoastOv = computeTileOverview(coastal, earth, player, wealthy);
    const floatCoastOv = computeTileOverview(cAfterFloat, earth, player, habRes.state);
    const oilPinForBonus = cAfterFloat.surfacePins!.find((p) => p.kind === 'oil_rig')!;
    const expectedGas = 3.8 * (1 + (oilPinForBonus.sitingBonusPct ?? 0) / 100);
    expect((floatCoastOv.effectiveOutputs.gas ?? 0) - (baseCoastOv.effectiveOutputs.gas ?? 0)).toBeCloseTo(expectedGas, 1);
    expect(floatCoastOv.population).toBeGreaterThan(baseCoastOv.population);

    const oilPin = cAfterFloat.surfacePins!.find((p) => p.kind === 'oil_rig')!;
    const afterOilBulldoze = bulldozeSimCityPin(habRes.state, player.id, earth.id, coastal.id, oilPin.id);
    expect(afterOilBulldoze.factions.find((f) => f.isPlayer)!.resources.alloys).toBeCloseTo(
      habRes.state.factions.find((f) => f.isPlayer)!.resources.alloys + (oilPin.paidCost?.alloys ?? 0),
      1
    );

    // 7. Deleting pre-existing (pregenerated) buildings persists in deletedPregenIds without shifting IDs & clears/refunds district
    const pregenBefore = buildPregeneratedCityPins(earth, chicago, wealthy.seed, R);
    expect(pregenBefore.length).toBeGreaterThan(1);
    const firstPregen = pregenBefore[0];
    const secondPregen = pregenBefore[1];
    const delRes = bulldozeSimCityPin(wealthy, player.id, earth.id, chicago.id, firstPregen.id);
    const chicagoAfterDel = delRes.bodies.find((bb) => bb.id === earth.id)!.voronoiCells.find((cc) => cc.id === chicago.id)!;
    expect(chicagoAfterDel.deletedPregenIds).toContain(firstPregen.id);
    const pregenAfter = buildPregeneratedCityPins(earth, chicagoAfterDel, delRes.seed, R);
    expect(pregenAfter.some((p) => p.id === firstPregen.id)).toBe(false);
    const secondAfter = pregenAfter.find((p) => p.id === secondPregen.id);
    expect(secondAfter).toBeDefined();
    expect(secondAfter!.localDir).toEqual(secondPregen.localDir);

    const pregenDistrictPin = pregenAfter.find((p) => p.districtType && chicagoAfterDel.district === p.districtType);
    if (pregenDistrictPin && pregenDistrictPin.districtType) {
      const alloysBefore = delRes.factions.find((f) => f.isPlayer)!.resources.alloys;
      const distRefund = DISTRICTS[pregenDistrictPin.districtType].cost.alloys ?? 0;
      const delDistState = bulldozeSimCityAtDir(
        delRes,
        player.id,
        earth.id,
        chicago.id,
        pregenDistrictPin.localDir,
        250 / R
      );
      const cAfterDist = delDistState.bodies.find((bb) => bb.id === earth.id)!.voronoiCells.find((cc) => cc.id === chicago.id)!;
      expect(cAfterDist.district).toBeNull();
      expect(cAfterDist.deletedPregenIds).toContain(pregenDistrictPin.id);
      expect(delDistState.factions.find((f) => f.isPlayer)!.resources.alloys).toBeCloseTo(alloysBefore + distRefund, 1);
    }
  });

  it('Phase 3: organic growth, road/power/O2 connectivity, slope/water validation, habitability locks & siting bonuses', () => {
    const base = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const wealthy: GameState = {
      ...base,
      factions: base.factions.map((f) =>
        f.id === player.id
          ? {
              ...f,
              resources: {
                ...f.resources,
                alloys: 500,
                metals: 500,
                silicates: 500,
                polymers: 500,
                electronics: 500,
                energy: 500,
                money: 1000,
              },
            }
          : f
      ),
    };
    const earth = wealthy.bodies.find((b) => b.name === 'Earth')!;
    const chicago = earth.voronoiCells.find((c) => c.name === 'Chicago')!;
    const mars = wealthy.bodies.find((b) => b.name === 'Mars')!;
    const marsLand = mars.voronoiCells.find((c) => !c.isOcean && !c.isIce) ?? mars.voronoiCells[0];
    const R = 637_100;

    // 1. Organic growth: Earth starts mature; off-world starts as Frontier Outpost and grows with pop/GDP/tech
    const earthGrowth = computeTileGrowthProfile(chicago, earth, player, wealthy, {
      population: 8_300_000,
      gdpBillions: 320,
    });
    expect(earthGrowth.effectiveTechLevel).toBeGreaterThanOrEqual(0.72);
    expect(earthGrowth.hubRadiusScale).toBe(1.0);

    const marsStart = computeTileGrowthProfile(marsLand, mars, { ...player, unlockedTechs: [] }, wealthy, {
      population: 25_000,
      gdpBillions: 1,
    });
    expect(marsStart.stageLabel).toBe('Frontier Outpost');
    expect(marsStart.effectiveTechLevel).toBeLessThan(0.30);
    expect(marsStart.hubRadiusScale).toBeLessThan(0.70);

    const highTechPlayer = {
      ...player,
      unlockedTechs: Array.from({ length: 14 }, (_, i) => `t${i}` as any),
    };
    const marsMature = computeTileGrowthProfile(marsLand, mars, highTechPlayer, wealthy, {
      population: 6_000_000,
      gdpBillions: 280,
    });
    expect(marsMature.stageLabel).toBe('Skyscraper Metropolis');
    expect(marsMature.effectiveTechLevel).toBeGreaterThan(0.75);
    expect(marsMature.hubRadiusScale).toBeGreaterThan(0.95);

    // 2. Oxygen grid requirement & habitability lock on open-air farming
    expect(doesTileRequireOxygenGrid(chicago, earth)).toBe(false);
    expect(doesTileRequireOxygenGrid(marsLand, mars)).toBe(true);

    const marsDir = marsLand.localDir ?? marsLand.dir;
    const marsField = createFieldContext(mars, wealthy.seed);
    const openAirFarmMars = scorePinSuitability(marsDir, 'agriculture_brush', marsLand, mars, marsField, {
      subVariant: 'open_air',
    });
    expect(openAirFarmMars.suitable).toBe(false);
    expect(openAirFarmMars.reason).toContain('Hydroponic');

    const hydroFarmMars = scorePinSuitability(marsDir, 'agriculture_brush', marsLand, mars, marsField, {
      subVariant: 'hydroponic',
    });
    expect(hydroFarmMars.suitable).toBe(true);

    // 3. Road connectivity (isolated = ~50%, connected = 100%) + Power/O2 grids on Mars + refund on bulldoze
    const norm = (v: [number, number, number]): [number, number, number] => {
      const l = Math.hypot(v[0], v[1], v[2]) || 1;
      return [v[0] / l, v[1] / l, v[2] / l];
    };
    const offDir = norm([marsDir[0] + 0.008, marsDir[1] + 0.002, marsDir[2]]);
    const marsClaimed = {
      ...mars,
      voronoiCells: mars.voronoiCells.map((c) =>
        c.id === marsLand.id
          ? {
              ...c,
              ownerFactionId: player.id,
              localStockpile: {
                ...player.resources,
                alloys: 500,
                polymers: 500,
                electronics: 500,
                energy: 500,
                silicates: 500,
                metals: 500,
                money: 500,
              },
              surfacePins: [],
              surfaceRoads: [],
              surfaceUtilities: [],
            }
          : c
      ),
    };
    let sMars: GameState = {
      ...wealthy,
      bodies: wealthy.bodies.map((b) => (b.id === mars.id ? marsClaimed : b)),
    };
    const domePlaced = placeSimCityPinWithEscrow(sMars, player.id, mars.id, marsLand.id, 'dome_core', marsDir, 440 / R, R);
    expect(domePlaced.ok, domePlaced.reason).toBe(true);
    const uniPlaced = placeSimCityPinWithEscrow(domePlaced.state, player.id, mars.id, marsLand.id, 'alloy_foundry', offDir, 220 / R, R);
    expect(uniPlaced.ok, uniPlaced.reason).toBe(true);

    const mBody1 = uniPlaced.state.bodies.find((b) => b.id === mars.id)!;
    const mCell1 = mBody1.voronoiCells.find((c) => c.id === marsLand.id)!;
    const uniPin = mCell1.surfacePins!.find((p) => p.kind === 'alloy_foundry')!;
    const isoConn = evaluateTileSpatialConnectivity(mCell1, mBody1, [], R).byPinId[uniPin.id];
    expect(isoConn.roadConnected).toBe(false);
    expect(isoConn.powerConnected).toBe(false);
    expect(isoConn.oxygenConnected).toBe(false);
    expect(isoConn.badges).toEqual(expect.arrayContaining(['Unconnected', 'No Power', 'No O₂']));
    expect(isoConn.connectivityMult).toBeLessThanOrEqual(0.5);

    // Connect with road (bridge bypasses slope) + power line + O2 pipe
    const rAdd = placeSimCityRoadWithEscrow(uniPlaced.state, player.id, mars.id, marsLand.id, [marsDir, offDir], {
      roadType: 'arterial',
      widthM: 11,
      resolvedRadiusM: R,
      elevationMode: 'bridge',
    });
    expect(rAdd.ok, rAdd.reason).toBe(true);
    const pStart = rAdd.state.factions.find((f) => f.isPlayer)!.resources.money;
    const pAdd = placeSimCityUtilityWithEscrow(rAdd.state, player.id, mars.id, marsLand.id, [marsDir, offDir], {
      kind: 'power_line',
      resolvedRadiusM: R,
    });
    expect(pAdd.ok, pAdd.reason).toBe(true);
    const oAdd = placeSimCityUtilityWithEscrow(pAdd.state, player.id, mars.id, marsLand.id, [marsDir, offDir], {
      kind: 'oxygen_pipe',
      resolvedRadiusM: R,
    });
    expect(oAdd.ok, oAdd.reason).toBe(true);

    const mBody2 = oAdd.state.bodies.find((b) => b.id === mars.id)!;
    const mCell2 = mBody2.voronoiCells.find((c) => c.id === marsLand.id)!;
    const fullConn = evaluateTileSpatialConnectivity(mCell2, mBody2, [], R).byPinId[uniPin.id];
    expect(fullConn.roadConnected).toBe(true);
    expect(fullConn.powerConnected).toBe(true);
    expect(fullConn.oxygenConnected).toBe(true);
    expect(fullConn.connectivityMult).toBe(1.0);
    expect(fullConn.badges).toHaveLength(0);

    // Bulldozing utility line refunds 100%
    const oLine = mCell2.surfaceUtilities!.find((u) => u.kind === 'oxygen_pipe')!;
    const afterO2Del = bulldozeSimCityUtility(oAdd.state, player.id, mars.id, marsLand.id, oLine.id);
    const pLine = afterO2Del.bodies.find((b) => b.id === mars.id)!.voronoiCells.find((c) => c.id === marsLand.id)!.surfaceUtilities![0];
    const afterPowDel = bulldozeSimCityUtility(afterO2Del, player.id, mars.id, marsLand.id, pLine.id);
    expect(afterPowDel.factions.find((f) => f.isPlayer)!.resources.money).toBeCloseTo(pStart, 1);

    // 4. Bridge & Tunnel always pass road validation
    expect(validateRoadPath([marsDir, offDir], 'highway', 'bridge', marsLand, mars, marsField).valid).toBe(true);
    expect(validateRoadPath([marsDir, offDir], 'highway', 'tunnel', marsLand, mars, marsField).valid).toBe(true);

    // 5. Siting bonus (+10%..+35%) on high-ore mining rig
    const richOreCell = { ...marsLand, potentials: { ...marsLand.potentials!, ore: 0.92 } };
    const oreEval = scorePinSuitability(marsDir, 'deep_mine', richOreCell, mars, marsField);
    expect(oreEval.suitable).toBe(true);
    expect(oreEval.sitingBonusPct).toBeGreaterThanOrEqual(10);
    expect(oreEval.sitingBonusPct).toBeLessThanOrEqual(35);

    // 6. Underground Power & O₂ lines: higher cost, underground road types, still connect & 100% refund
    const surfCost = pAdd.paidCost?.money ?? 0;
    const ugPow = placeSimCityUtilityWithEscrow(rAdd.state, player.id, mars.id, marsLand.id, [marsDir, offDir], {
      kind: 'power_line',
      resolvedRadiusM: R,
      underground: true,
    });
    expect(ugPow.ok, ugPow.reason).toBe(true);
    expect((ugPow.paidCost?.money ?? 0)).toBeGreaterThan(surfCost);
    const ugO2 = placeSimCityUtilityWithEscrow(ugPow.state, player.id, mars.id, marsLand.id, [marsDir, offDir], {
      kind: 'oxygen_pipe',
      resolvedRadiusM: R,
      underground: true,
    });
    expect(ugO2.ok, ugO2.reason).toBe(true);
    const ugBody = ugO2.state.bodies.find((b) => b.id === mars.id)!;
    const ugCell = ugBody.voronoiCells.find((c) => c.id === marsLand.id)!;
    const ugConn = evaluateTileSpatialConnectivity(ugCell, ugBody, [], R).byPinId[uniPin.id];
    expect(ugConn.powerConnected).toBe(true);
    expect(ugConn.oxygenConnected).toBe(true);
    const ugNet = buildSurfacePinRoadNetwork(ugBody, ugCell, [], R, 2028, null);
    expect(ugNet.roadSegments.some((s) => s.roadType === ROAD_TYPE_POWER_UNDERGROUND)).toBe(true);
    expect(ugNet.roadSegments.some((s) => s.roadType === ROAD_TYPE_OXYGEN_UNDERGROUND)).toBe(true);
    const ugPowLine = ugCell.surfaceUtilities!.find((u) => u.kind === 'power_line')!;
    const ugRefunded = bulldozeSimCityUtility(ugPow.state, player.id, mars.id, marsLand.id, ugPowLine.id);
    expect(ugRefunded.factions.find((f) => f.isPlayer)!.resources.money).toBeCloseTo(pStart, 1);

    // 7. All 4 bridge styles store & convert cleanly to distinct road types
    const styleToType = [
      ['cable_stayed', ROAD_TYPE_CAUSEWAY],
      ['arch', ROAD_TYPE_BRIDGE_ARCH],
      ['viaduct', ROAD_TYPE_BRIDGE_VIADUCT],
      ['truss', ROAD_TYPE_BRIDGE_TRUSS],
    ] as const;
    for (const [bStyle, expectedType] of styleToType) {
      const bRes = placeSimCityRoadWithEscrow(sMars, player.id, mars.id, marsLand.id, [marsDir, offDir], {
        roadType: 'highway',
        widthM: 18,
        resolvedRadiusM: R,
        elevationMode: 'bridge',
        bridgeStyle: bStyle,
      });
      expect(bRes.ok, bRes.reason).toBe(true);
      const bBody = bRes.state.bodies.find((b) => b.id === mars.id)!;
      const bCell = bBody.voronoiCells.find((c) => c.id === marsLand.id)!;
      expect(bCell.surfaceRoads?.[0].bridgeStyle).toBe(bStyle);
      const bNet = buildSurfacePinRoadNetwork(bBody, bCell, [], R, 2028, null);
      expect(bNet.roadSegments.some((seg) => seg.roadType === expectedType)).toBe(true);
    }

    // 8. Terraform raise, lower, and level modes store metadata & allow stacking raise/lower
    const tRaise1 = applySimCityTerraformWithEscrow(sMars, player.id, mars.id, marsLand.id, marsDir, 400 / R, R, {
      mode: 'raise',
      targetHeightM: 35,
    });
    expect(tRaise1.ok, tRaise1.reason).toBe(true);
    const tRaise2 = applySimCityTerraformWithEscrow(tRaise1.state, player.id, mars.id, marsLand.id, marsDir, 400 / R, R, {
      mode: 'raise',
      targetHeightM: 35,
    });
    expect(tRaise2.ok, tRaise2.reason).toBe(true);
    const tLower = applySimCityTerraformWithEscrow(tRaise2.state, player.id, mars.id, marsLand.id, marsDir, 400 / R, R, {
      mode: 'lower',
      targetHeightM: 35,
    });
    expect(tLower.ok, tLower.reason).toBe(true);
    const tLevel = applySimCityTerraformWithEscrow(tLower.state, player.id, mars.id, marsLand.id, marsDir, 400 / R, R, {
      mode: 'level',
      targetHeightM: 120,
    });
    expect(tLevel.ok, tLevel.reason).toBe(true);
    const tCell = tLevel.state.bodies.find((b) => b.id === mars.id)!.voronoiCells.find((c) => c.id === marsLand.id)!;
    expect(tCell.terrainFlattens?.map((p) => p.mode)).toEqual(['raise', 'raise', 'lower', 'level']);
    expect(tCell.terrainFlattens?.[3].targetHeightM).toBe(120);
    const tLevelDup = applySimCityTerraformWithEscrow(tLevel.state, player.id, mars.id, marsLand.id, marsDir, 400 / R, R, {
      mode: 'level',
      targetHeightM: 120,
    });
    expect(tLevelDup.ok).toBe(false);

    // 9. Standalone Pressurized Dome shell decoupled from inner city
    const soloDomeRes = placeSimCityPinWithEscrow(sMars, player.id, mars.id, marsLand.id, 'dome_core', marsDir, 520 / R, R);
    expect(soloDomeRes.ok, soloDomeRes.reason).toBe(true);
    const soloWithCity = placeSimCityPinWithEscrow(soloDomeRes.state, player.id, mars.id, marsLand.id, 'downtown_seed', marsDir, 420 / R, R);
    expect(soloWithCity.ok, soloWithCity.reason).toBe(true);
    const dBody = soloWithCity.state.bodies.find((b) => b.id === mars.id)!;
    const dCell = dBody.voronoiCells.find((c) => c.id === marsLand.id)!;
    const dCityPts = surfacePinsToCityPoints(dBody, [dCell], { resolvedRadiusM: R });
    const domePt = dCityPts.find((pt) => pt.isDomeShell);
    const cityPt = dCityPts.find((pt) => !pt.isDomeShell);
    expect(domePt?.isDomeShell).toBe(true);
    expect(cityPt?.isDomed).toBe(false);
    const packedDome = new Float32Array(MAX_COLONY_CITIES * CITY_POINT_FLOATS);
    packCityPointsStorage(dCityPts, packedDome);
    expect((Math.round(packedDome[6]) & CITY_FLAG_DOME_SHELL) !== 0).toBe(true);
    // Open-air agriculture unlocked inside a standalone Pressurized Dome on Mars
    const insideAgriEval = scorePinSuitability(marsDir, 'agriculture_brush', dCell, dBody, marsField);
    expect(insideAgriEval.suitable).toBe(true);
    expect(insideAgriEval.reason).toMatch(/dome/i);

    // 10. Scalable Dome & Civic Core costs scale with enclosed area + dome-edge clipping flag & ring road clamp
    expect(computeSurfacePinCost('dome_core', 3.0).alloys ?? 0).toBeGreaterThan(
      computeSurfacePinCost('dome_core', 0.4).alloys ?? 0
    );
    expect(computeSurfacePinCost('downtown_seed', 2.5).money ?? 0).toBeGreaterThan(
      computeSurfacePinCost('downtown_seed', 0.4).money ?? 0
    );
    expect(cityPt?.isDomeClipped).toBe(true);
    const cityIdx = dCityPts.findIndex((pt) => !pt.isDomeShell);
    expect((Math.round(packedDome[cityIdx * CITY_POINT_FLOATS + 6]) & CITY_FLAG_DOME_CLIPPED) !== 0).toBe(true);
    const clippedNet = buildSurfacePinRoadNetwork(dBody, dCell, dCityPts, R, 2028, null);
    const domePtR = domePt!.coreRadius;
    for (const seg of clippedNet.roadSegments) {
      for (const pt of [seg.a, seg.b]) {
        const dot = Math.max(-1, Math.min(1, pt[0] * domePt!.dir[0] + pt[1] * domePt!.dir[1] + pt[2] * domePt!.dir[2]));
        expect(Math.acos(dot)).toBeLessThanOrEqual(domePtR);
      }
    }

    // 11. Floating farm & habitat only auto-dome under bad atmospheres (open-air on Earth oceans)
    const oceanEarth = earth.voronoiCells.find((c) => c.isOcean)!;
    const earthWaterPinCell = {
      ...oceanEarth,
      surfacePins: [
        {
          id: 'ff-1', cellId: oceanEarth.id, factionId: player.id, kind: 'floating_farm' as const,
          localDir: oceanEarth.localDir ?? oceanEarth.dir, lat: oceanEarth.lat, lon: oceanEarth.lon,
          radiusRad: 190 / R, isManual: true, locked: true, deltaMW: -2, deltaPopCap: 0, deltaUpkeep: 1,
        },
        {
          id: 'fh-1', cellId: oceanEarth.id, factionId: player.id, kind: 'floating_residence' as const,
          localDir: oceanEarth.localDir ?? oceanEarth.dir, lat: oceanEarth.lat, lon: oceanEarth.lon,
          radiusRad: 190 / R, isManual: true, locked: true, deltaMW: -3, deltaPopCap: 180_000, deltaUpkeep: 1,
        },
      ],
    };
    const earthPts = surfacePinsToCityPoints(earth, [earthWaterPinCell], { resolvedRadiusM: R });
    expect(earthPts.every((p) => p.isDomed === false)).toBe(true);
    const badAtmoBody = { ...earth, pressureBar: 0.15, isHomeworld: false, gases: { co2: 0.95, o2: 0.01 } };
    const badAtmoPts = surfacePinsToCityPoints(badAtmoBody, [earthWaterPinCell], { resolvedRadiusM: R });
    expect(badAtmoPts.every((p) => p.isDomed === true)).toBe(true);
  });

  it('customizes existing player and pregenerated buildings via updateSimCityPinCustomization', () => {
    const base = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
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
            }
          : f
      ),
    };
    const earth = wealthy.bodies.find((b) => b.name === 'Earth')!;
    const chicago = earth.voronoiCells.find((c) => c.name === 'Chicago')!;
    const R = 637_100;
    const dir = chicago.localDir ?? chicago.dir;

    // 1. Place a player University, then customize label, specialization, densityCap, archTheme, radiusRad
    const placed = placeSimCityPinWithEscrow(
      wealthy,
      player.id,
      earth.id,
      chicago.id,
      'university',
      dir,
      360 / R,
      R,
      { bypassHomeworldCap: true }
    );
    expect(placed.ok, placed.reason).toBe(true);
    const pBody = placed.state.bodies.find((b) => b.id === earth.id)!;
    const pCell = pBody.voronoiCells.find((c) => c.id === chicago.id)!;
    const uniPin = pCell.surfacePins![0];
    const baseStats = computeBuildingTooltipStats(uniPin, pCell, pBody, player, placed.state);

    const newRadiusRad = 600 / R;
    const customized = updateSimCityPinCustomization(placed.state, earth.id, chicago.id, uniPin.id, {
      label: 'Midwest Physics Institute',
      specialization: 'physics',
      densityCap: 'high',
      archTheme: 7,
      subVariant: 'surface_dome',
      radiusRad: newRadiusRad,
      resolvedRadiusM: R,
    });
    const cBody = customized.bodies.find((b) => b.id === earth.id)!;
    const cCell = cBody.voronoiCells.find((c) => c.id === chicago.id)!;
    const cUni = cCell.surfacePins!.find((p) => p.id === uniPin.id)!;
    expect(cUni.label).toBe('Midwest Physics Institute');
    expect(cUni.specialization).toBe('physics');
    expect(cUni.densityCap).toBe('high');
    expect(cUni.archTheme).toBe(7);
    expect(cUni.subVariant).toBe('surface_dome');
    expect(cUni.radiusRad).toBeCloseTo(newRadiusRad, 6);
    expect(cUni.areaKm2).toBeCloseTo(computePinAreaKm2(newRadiusRad, R), 2);
    const cStats = computeBuildingTooltipStats(cUni, cCell, cBody, player, customized);
    expect(cStats.title).toBe('Midwest Physics Institute');
    expect(cStats.research.physics ?? 0).toBeGreaterThan(baseStats.research.physics ?? 0);

    // 2. Customize a pregenerated building: materializes under the same id & suppresses duplicate
    const pregenList = buildPregeneratedCityPins(cBody, cCell, customized.seed, R);
    expect(pregenList.length).toBeGreaterThan(0);
    const targetPregen = pregenList[0];
    const pregenCustom = updateSimCityPinCustomization(
      customized,
      earth.id,
      chicago.id,
      targetPregen.id,
      {
        label: 'Renamed Metro Core',
        archTheme: 1,
        densityCap: 'high',
        resolvedRadiusM: R,
      }
    );
    const pcBody = pregenCustom.bodies.find((b) => b.id === earth.id)!;
    const pcCell = pcBody.voronoiCells.find((c) => c.id === chicago.id)!;
    const matPin = pcCell.surfacePins!.find((p) => p.id === targetPregen.id);
    expect(matPin).toBeDefined();
    expect(matPin?.label).toBe('Renamed Metro Core');
    expect(matPin?.archTheme).toBe(1);
    expect(matPin?.densityCap).toBe('high');
    expect(pcCell.deletedPregenIds).toContain(targetPregen.id);
    const remainingPregen = buildPregeneratedCityPins(pcBody, pcCell, pregenCustom.seed, R);
    expect(remainingPregen.some((p) => p.id === targetPregen.id)).toBe(false);
  });

  it('maps dirt, narrow, and pressurized tube roads cleanly and scales costs dirt < narrow < arterial < highway', () => {
    const a: [number, number, number] = [1, 0, 0];
    const b: [number, number, number] = [0.99999, 0.00447, 0];
    const R = 340_000;

    const dirtSegs = surfaceRoadStrokeToSegments({ points: [a, b], roadType: 'dirt', widthM: 7 }, R);
    const narrowSegs = surfaceRoadStrokeToSegments({ points: [a, b], roadType: 'narrow', widthM: 6.5 }, R);
    const tubeSegs = surfaceRoadStrokeToSegments({ points: [a, b], roadType: 'corridor', widthM: 14 }, R);

    expect(dirtSegs.every((s) => s.roadType === ROAD_TYPE_DIRT)).toBe(true);
    expect(narrowSegs.every((s) => s.roadType === ROAD_TYPE_STREET)).toBe(true);
    expect(tubeSegs.length).toBe(1);
    expect(tubeSegs[0].roadType).toBe(ROAD_TYPE_DOMED_CORRIDOR);

    const cDirt = computeSurfaceRoadCost([a, b], 'dirt', R).cost.money ?? 0;
    const cNarrow = computeSurfaceRoadCost([a, b], 'narrow', R).cost.money ?? 0;
    const cArt = computeSurfaceRoadCost([a, b], 'arterial', R).cost.money ?? 0;
    const cHwy = computeSurfaceRoadCost([a, b], 'highway', R).cost.money ?? 0;
    expect(cDirt).toBeLessThan(cNarrow);
    expect(cNarrow).toBeLessThan(cArt);
    expect(cArt).toBeLessThan(cHwy);
  });
});
