import { describe, expect, it } from 'vitest';
import {
  CITY_FLAG_DOME_SHELL,
  CITY_FLAG_HOLOGRAM_BAD,
  CITY_FLAG_HOLOGRAM_OK,
  CITY_FLAG_SPACEPORT,
  CITY_POINT_FLOATS,
  MAX_COLONY_CITIES,
  packCityPointsStorage,
} from '../../core/rendering/webgpu/planetGen/planetCityField';
import { createInitialGameState } from './initialState';
import {
  computeDomeAtmosphere,
  computeDomeMetrics,
  computeDomeVolumeM3,
  computeEffectiveHabitabilityForPin,
  computeSphericalCapVolumeM3,
  DOME_HABITABILITY_FLOOR,
  evaluateDomeHostilityAndTech,
  findAvailableDomeForAutoQueue,
  isTileUninhabitableForOpenAir,
  requiresPressurizedDomeOnHostileTile,
} from './domeMechanics';
import { computeShipDesignStats, computeShipPassengerCapacity } from './designerCatalog';
import { advanceDailyColonization, dispatchColonizeTile } from './colonization';
import { getOrBuildTileSurfaceGraph } from './simCitySpatial';
import {
  applySpecializationModifiers,
  computeBuildingTooltipStats,
  placeSimCityPinWithEscrow,
  POWER_PLANT_BUILDING_SPECS,
  upgradeCivicCoreWithEscrow,
} from './simCityEngine';
import {
  computeCivicCoreVisualProfile,
  computeTileStaffingAndMigration,
  computeUninhabitableDomePopCap,
  isTileCappedAtInitialOutpost,
} from './colonyProgression';
import { computeTileOverview } from './tileOverview';
import { scorePinSuitability, surfacePinsToCityPoints } from './surfacePins';
import type { GameState } from './types';

function makeWealthyState(): GameState {
  const base = createInitialGameState({ seed: 2028, tickMode: 'wego' });
  return {
    ...base,
    factions: base.factions.map((f) =>
      f.isPlayer
        ? {
            ...f,
            resources: {
              ...f.resources,
              money: 2000,
              alloys: 2000,
              polymers: 2000,
              electronics: 2000,
              energy: 2000,
              silicates: 2000,
              metals: 2000,
              oxygen: 2000,
            },
          }
        : f
    ),
  };
}

describe('Pressurized Dome Mechanics, SurfaceGraph & Colony Seeding / Forced Migration', () => {
  it('computes spherical cap & flat-top crater dome volumes accurately', () => {
    const r = 500;
    const hAbove = 150;
    const hBelow = 80;
    const expectedAbove = ((Math.PI * hAbove) / 6) * (3 * r * r + hAbove * hAbove);
    const expectedBelow = ((Math.PI * hBelow) / 6) * (3 * r * r + hBelow * hBelow);

    expect(computeSphericalCapVolumeM3(r, hAbove)).toBeCloseTo(expectedAbove, 1);
    expect(computeDomeVolumeM3(r, hAbove, false, hBelow)).toBeCloseTo(expectedAbove, 1);
    expect(computeDomeVolumeM3(r, hAbove, true, hBelow)).toBeCloseTo(expectedAbove + expectedBelow, 1);
  });

  it('derives static internal dome pressure, ppO2, ppN2 and continuous upkeep from homeworld baseline', () => {
    const state = makeWealthyState();
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const cell = mars.voronoiCells.find((c) => !c.isOcean)!;

    const atmo = computeDomeAtmosphere(cell, mars, state);
    expect(atmo.domePressureAtm).toBeGreaterThanOrEqual(atmo.homeworldPpO2Atm * 0.99);
    expect(atmo.domePressureAtm).toBeLessThanOrEqual(5 * atmo.homeworldPressureAtm);
    expect(atmo.domePpO2Atm).toBeGreaterThan(0.14);
    expect(atmo.domePpN2Atm).toBeCloseTo(Math.max(0, atmo.domePressureAtm - atmo.domePpO2Atm), 3);

    const R = 338_950;
    const small = computeDomeMetrics({ radiusRad: 260 / R, subVariant: 'surface_dome', domeHeightM: 90 }, cell, mars, state, R);
    const large = computeDomeMetrics({ radiusRad: 780 / R, subVariant: 'surface_dome', domeHeightM: 220 }, cell, mars, state, R);
    expect(large.volumeM3).toBeGreaterThan(small.volumeM3 * 5);
    expect(large.energyUpkeepPerMo).toBeGreaterThan(small.energyUpkeepPerMo * 5);
    expect(large.oxygenUpkeepPerMo).toBeGreaterThan(small.oxygenUpkeepPerMo * 5);

    // Flat-top crater dome includes bowl depth & applies insulation efficiency
    const crater = computeDomeMetrics(
      { radiusRad: 480 / R, subVariant: 'crater_dome', domeHeightM: 120, craterDepthM: 90 },
      cell,
      mars,
      state,
      R
    );
    expect(crater.isCraterDome).toBe(true);
    expect(crater.volumeM3).toBeGreaterThan(
      computeDomeMetrics({ radiusRad: 480 / R, subVariant: 'surface_dome', domeHeightM: 120 }, cell, mars, state, R).volumeM3
    );

    // Smooth tech curve allows starting tech on Mars/mild regimes
    const marsHost = evaluateDomeHostilityAndTech(cell, mars, state, []);
    expect(marsHost.unlocked).toBe(true);
  });

  it('enforces Requires Pressurized Dome outside domes and 50% habitability floor inside active domes', () => {
    const state = makeWealthyState();
    const player = state.factions.find((f) => f.isPlayer)!;
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const cell = {
      ...mars.voronoiCells.find((c) => !c.isOcean)!,
      ownerFactionId: player.id,
      habitability: 0.15,
      surfacePins: [],
      localStockpile: { ...player.resources },
    };
    mars.voronoiCells = mars.voronoiCells.map((c) => (c.id === cell.id ? cell : c));
    const dir = cell.localDir ?? cell.dir;
    const R = 338_950;

    expect(isTileUninhabitableForOpenAir(cell, mars)).toBe(true);
    expect(requiresPressurizedDomeOnHostileTile('downtown_seed')).toBe(true);
    // Section 8: Initial Outpost (T1) is the ONLY residential building allowed directly in vacuum without a dome!
    expect(requiresPressurizedDomeOnHostileTile('downtown_seed', 'default', { civicTier: 1 })).toBe(false);
    expect(requiresPressurizedDomeOnHostileTile('university')).toBe(true);
    expect(requiresPressurizedDomeOnHostileTile('mining_rig')).toBe(false);
    expect(requiresPressurizedDomeOnHostileTile('solar_brush')).toBe(false);

    // Outside dome: non-industrial rejected with exact message
    const blocked = scorePinSuitability(dir, 'university', cell, mars);
    expect(blocked.suitable).toBe(false);
    expect(blocked.reason).toBe('Requires Pressurized Dome');

    // Industrial allowed outside dome
    const mineOk = scorePinSuitability(dir, 'mining_rig', cell, mars);
    expect(mineOk.suitable).toBe(true);

    // Place an active Pressurized Dome
    const placedDome = placeSimCityPinWithEscrow(state, player.id, mars.id, cell.id, 'dome_core', dir, 520 / R, R, {
      subVariant: 'surface_dome',
      domeColorHex: '#34d399',
      domeHeightM: 180,
    });
    expect(placedDome.ok, placedDome.reason).toBe(true);
    const dBody = placedDome.state.bodies.find((b) => b.id === mars.id)!;
    const dCell = dBody.voronoiCells.find((c) => c.id === cell.id)!;
    expect(findAvailableDomeForAutoQueue(dCell, R)).not.toBeNull();

    // Inside dome: non-industrial allowed & gets 50% habitability floor
    const insideEval = scorePinSuitability(dir, 'university', dCell, dBody);
    expect(insideEval.suitable).toBe(true);
    expect(insideEval.reason).toContain('50%');

    const uniPlaced = placeSimCityPinWithEscrow(placedDome.state, player.id, mars.id, cell.id, 'university', dir, 300 / R, R);
    expect(uniPlaced.ok, uniPlaced.reason).toBe(true);
    const uBody = uniPlaced.state.bodies.find((b) => b.id === mars.id)!;
    const uCell = uBody.voronoiCells.find((c) => c.id === cell.id)!;
    const uniPin = uCell.surfacePins!.find((p) => p.kind === 'university')!;
    const domePin = uCell.surfacePins!.find((p) => p.kind === 'dome_core')!;
    expect(computeEffectiveHabitabilityForPin(uniPin, uCell, uBody)).toBeCloseTo(DOME_HABITABILITY_FLOOR, 2);

    // Combined dome tooltip exposes pressure, gas mix, continuous upkeep & enclosed contents
    const domeStats = computeBuildingTooltipStats(domePin, uCell, uBody, player, uniPlaced.state);
    expect(domeStats.domeMetrics).toBeDefined();
    expect(domeStats.domeContents?.some((c) => c.id === uniPin.id)).toBe(true);

    // Dome tint, height, flat-top & hologram flags pack cleanly into 64B GPU CityPoint storage
    const pts = surfacePinsToCityPoints(uBody, [uCell], { resolvedRadiusM: R });
    const domePt = pts.find((p) => p.isDomeShell)!;
    expect(domePt.domeColorHex).toBe('#34d399');
    expect(domePt.domeHeightM).toBe(180);
    const buf = new Float32Array(MAX_COLONY_CITIES * CITY_POINT_FLOATS);
    packCityPointsStorage(
      [
        domePt,
        { ...domePt, buildState: 'hologram_ok' },
        { ...domePt, buildState: 'hologram_bad' },
      ],
      buf
    );
    expect((Math.round(buf[6]) & CITY_FLAG_DOME_SHELL) !== 0).toBe(true);
    expect((Math.round(buf[CITY_POINT_FLOATS + 6]) & CITY_FLAG_HOLOGRAM_OK) !== 0).toBe(true);
    expect((Math.round(buf[CITY_POINT_FLOATS * 2 + 6]) & CITY_FLAG_HOLOGRAM_BAD) !== 0).toBe(true);
  });

  it('caches event-driven Union-Find SurfaceGraph until dirty version increments', () => {
    const state = makeWealthyState();
    const earth = state.bodies.find((b) => b.name === 'Earth')!;
    const cell = earth.voronoiCells.find((c) => !c.isOcean)!;
    const g1 = getOrBuildTileSurfaceGraph(cell, earth, [], 637_100);
    const g2 = getOrBuildTileSurfaceGraph(cell, earth, [], 637_100);
    expect(g2).toBe(g1);

    const dirtyCell = { ...cell, surfaceGraphVersion: (cell.surfaceGraphVersion ?? 0) + 1 };
    const g3 = getOrBuildTileSurfaceGraph(dirtyCell, earth, [], 637_100);
    expect(g3).not.toBe(g1);
  });

  it('seeds colony population/prefabs and expends ship on founding, then reuses ship on forced migration', () => {
    const state = makeWealthyState();
    const player = state.factions.find((f) => f.isPlayer)!;
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const target = mars.voronoiCells.find((c) => !c.isOcean && !c.ownerFactionId)!;

    // 1. Ship Designer capacity scales with habitation modules
    const light = computeShipDesignStats(
      'lander',
      { propulsion: 'chem_bell', power: 'pv_wing', cargo: 'payload_pod', sensors: 'optical_mast', weapons: 'whipple_plate' },
      'Light Lander',
      'design-light'
    );
    const heavy = computeShipDesignStats(
      'colony_ark',
      { propulsion: 'ntr_core', power: 'fission_bus', cargo: 'arcology_cryo_pod', sensors: 'deep_relay', weapons: 'whipple_plate' },
      'Heavy Ark',
      'design-heavy'
    );
    expect(heavy.passengerCapacity!).toBeGreaterThan(light.passengerCapacity! * 5);
    expect(heavy.prefabModules).toContain('agriculture_brush');
    expect(computeShipPassengerCapacity('probe').passengerCapacity).toBe(0);

    // 2. Colony Ship founding expends ship, sets population = passengerCapacity, bootstrap flag & deploys prefabs
    const shipFound = {
      id: 'fl-col-1',
      name: 'Arcology Ark I',
      factionId: player.id,
      shipClass: 'colony_ark' as const,
      bodyId: mars.id,
      spacePos: null,
      targetBodyId: null,
      targetSpacePos: null,
      waypoints: [],
      speedAUPerMonth: 0.4,
      hull: 100,
      maxHull: 100,
      attack: 0,
      defense: 10,
      canEnterAtmosphere: true,
      isFtl: false,
      passengerCapacity: 112_000,
      prefabModules: ['solar_brush' as const, 'agriculture_brush' as const],
    };
    const withShip: GameState = { ...state, fleets: [...state.fleets, shipFound] };
    const dispatched = dispatchColonizeTile(withShip, player.id, mars.id, target.id, {
      preferredFleetId: shipFound.id,
      simTimeMonths: 0,
    });
    expect(dispatched.mode).toBe('deorbit');
    const landed = advanceDailyColonization(dispatched.state, 1, 5);
    const lCell = landed.state.bodies.find((b) => b.id === mars.id)!.voronoiCells.find((c) => c.id === target.id)!;
    expect(lCell.ownerFactionId).toBe(player.id);
    expect(lCell.population).toBe(112_000);
    expect(lCell.bootstrapMonthsRemaining).toBe(6);
    expect(landed.state.fleets.some((f) => f.id === shipFound.id)).toBe(false); // Ship expended!
    // Section 8: Minimal starter kit ONLY (Initial Outpost + small power plant + O2 generator on Mars; NO dome or extra prefabs!)
    const starterKinds = (lCell.surfacePins ?? []).map((p) => p.kind).sort();
    expect(starterKinds).toEqual(['downtown_seed', 'oxygen_plant', 'solar_brush']);
    const outpost = lCell.surfacePins!.find((p) => p.kind === 'downtown_seed')!;
    expect(outpost.civicTier).toBe(1);
    expect(outpost.label).toBe('Initial Outpost');

    // 3. Forced migration to already-owned tile transfers colonists & REUSES ship!
    const shipMig = { ...shipFound, id: 'fl-mig-1', passengerCapacity: 40_000 };
    const withMigShip: GameState = { ...landed.state, fleets: [...landed.state.fleets, shipMig] };
    const migDisp = dispatchColonizeTile(withMigShip, player.id, mars.id, target.id, {
      preferredFleetId: shipMig.id,
      simTimeMonths: 1,
    });
    expect(migDisp.mode).toBe('deorbit');
    const migDone = advanceDailyColonization(migDisp.state, 2, 5);
    const mCell = migDone.state.bodies.find((b) => b.id === mars.id)!.voronoiCells.find((c) => c.id === target.id)!;
    expect(mCell.population).toBe(152_000);
    expect(migDone.state.fleets.some((f) => f.id === shipMig.id)).toBe(true); // Ship SURVIVES!
  });

  it('places oxygen_plant outside Mars domes as an O2 source (landmark 17) and never flags dome_core as spaceport', () => {
    const state = makeWealthyState();
    const player = state.factions.find((f) => f.isPlayer)!;
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const cell = mars.voronoiCells.find((c) => !c.isOcean)!;
    cell.ownerFactionId = player.id;
    cell.localStockpile = { ...player.resources };

    expect(requiresPressurizedDomeOnHostileTile('oxygen_plant')).toBe(false);
    expect(POWER_PLANT_BUILDING_SPECS.oxygen_plant?.outputs.oxygen).toBeGreaterThanOrEqual(8.5);
    const outs: Record<string, number> = { oxygen: 8.5 };
    applySpecializationModifiers('oxygen_plant', 'default', 'oxygen', {}, outs, {});
    expect(outs.oxygen).toBeCloseTo(11.5, 1);

    const o2Placed = placeSimCityPinWithEscrow(
      state,
      player.id,
      mars.id,
      cell.id,
      'oxygen_plant',
      cell.localDir!,
      0.02,
      340_000
    );
    expect(o2Placed.ok).toBe(true);

    const domePlaced = placeSimCityPinWithEscrow(
      o2Placed.state,
      player.id,
      mars.id,
      cell.id,
      'dome_core',
      cell.localDir!,
      0.002,
      340_000,
      { domeHeightM: 180 }
    );
    expect(domePlaced.ok).toBe(true);

    const dMars = domePlaced.state.bodies.find((b) => b.id === mars.id)!;
    const dCell = dMars.voronoiCells.find((c) => c.id === cell.id)!;
    const o2Pin = dCell.surfacePins!.find((p) => p.kind === 'oxygen_plant')!;
    const graph = getOrBuildTileSurfaceGraph(dCell, dMars, dCell.surfacePins!, 340_000);
    expect(graph.connectivity.byPinId[o2Pin.id]?.oxygenConnected).toBe(true);

    const pts = surfacePinsToCityPoints(dMars, [dCell], { resolvedRadiusM: 340_000 });
    const o2Pt = pts.find((p) => p.landmarkType === 17);
    const domePt = pts.find((p) => p.isDomeShell);
    expect(o2Pt).toBeDefined();
    expect(domePt).toBeDefined();
    expect(domePt!.hasSpaceport).toBeFalsy();

    const buf = new Float32Array(MAX_COLONY_CITIES * CITY_POINT_FLOATS);
    packCityPointsStorage(pts, buf);
    const domeIdx = pts.indexOf(domePt!);
    const domeFlags = buf[domeIdx * CITY_POINT_FLOATS + 6];
    expect((domeFlags & CITY_FLAG_DOME_SHELL) !== 0).toBe(true);
    expect((domeFlags & CITY_FLAG_SPACEPORT) === 0).toBe(true);
    expect(buf[domeIdx * CITY_POINT_FLOATS + 11]).toBe(180);
  });

  it('enforces Section 8 Civic Core pop-gated tiers, Initial Outpost zero growth, dome popCap, and unstaffed zero-output upkeep', () => {
    const state = makeWealthyState();
    const player = state.factions.find((f) => f.isPlayer)!;
    const marsIdx = state.bodies.findIndex((b) => b.name === 'Mars');
    const mars = state.bodies[marsIdx];
    const cellIdx = mars.voronoiCells.findIndex((c) => !c.isOcean);
    const baseCell = mars.voronoiCells[cellIdx];
    const dir = baseCell.localDir ?? baseCell.dir;
    const R = 338_950;

    // Seed small Initial Outpost directly on Mars without a dome (4K pop)
    const seededCell = {
      ...baseCell,
      ownerFactionId: player.id,
      habitability: 0.15,
      population: 4_000,
      localStockpile: { ...player.resources },
      surfacePins: [
        {
          id: 'outpost-1',
          cellId: baseCell.id,
          factionId: player.id,
          kind: 'downtown_seed' as const,
          civicTier: 1 as const,
          label: 'Initial Outpost',
          localDir: dir,
          lat: baseCell.lat,
          lon: baseCell.lon,
          radiusRad: 180 / R,
          isManual: false,
          locked: false,
          deltaMW: -4,
          deltaPopCap: 25_000,
          deltaUpkeep: 1.2,
        },
      ],
    };
    const s1: GameState = {
      ...state,
      bodies: state.bodies.map((b, bi) =>
        bi !== marsIdx ? b : { ...b, voronoiCells: b.voronoiCells.map((c, ci) => (ci !== cellIdx ? c : seededCell)) }
      ),
    };
    const b1 = s1.bodies[marsIdx];
    const c1 = b1.voronoiCells[cellIdx];

    // 1. Zero natural growth while capped at Initial Outpost & renders as Modular Outpost Base (landmark 18, no generic cube cluster)
    expect(isTileCappedAtInitialOutpost(c1, b1)).toBe(true);
    const t1Pts = surfacePinsToCityPoints(b1, [c1]);
    expect(t1Pts.length).toBeGreaterThanOrEqual(1);
    expect(t1Pts[0].landmarkType).toBe(18);
    expect(t1Pts[0].coreRadius).toBe(0);
    const ov1 = computeTileOverview(c1, b1, player, s1);
    expect(ov1.popGrowthRatePct).toBe(0);
    expect(ov1.isOutpostCapped).toBe(true);
    expect(ov1.isDomePopCapped).toBe(true);
    expect(ov1.popCap).toBe(computeUninhabitableDomePopCap(c1, b1, s1, Math.max(120_000, (b1.radiusEarth || 1) * 637_100)));

    // 2. Visual radius scales continuously with population within tier
    const profSmall = computeCivicCoreVisualProfile(c1.surfacePins![0], c1, b1, 4_000);
    const profLarger = computeCivicCoreVisualProfile(c1.surfacePins![0], c1, b1, 20_000);
    expect(profLarger.visualRadiusM).toBeGreaterThan(profSmall.visualRadiusM);

    // 3. Upgrade rejected while pop < 25K
    const upgFailPop = upgradeCivicCoreWithEscrow(s1, player.id, b1.id, c1.id, 'outpost-1');
    expect(upgFailPop.ok).toBe(false);
    expect(upgFailPop.reason).toContain('25,000');

    // 4. Add unstaffed Alloy Foundry (built) -> full upkeep charged, 0% output, openJobs drives migrationPull!
    const foundryPin = {
      id: 'foundry-1',
      cellId: baseCell.id,
      factionId: player.id,
      kind: 'alloy_foundry' as const,
      localDir: dir,
      lat: baseCell.lat,
      lon: baseCell.lon,
      radiusRad: 300 / R,
      isManual: true,
      locked: true,
      deltaMW: -12,
      deltaPopCap: 0,
      deltaUpkeep: 2.5,
      constructionDaysRemaining: 0,
    };
    const sUnstaffed: GameState = {
      ...s1,
      bodies: s1.bodies.map((b, bi) =>
        bi !== marsIdx
          ? b
          : {
              ...b,
              voronoiCells: b.voronoiCells.map((c, ci) =>
                ci !== cellIdx ? c : { ...c, surfacePins: [...seededCell.surfacePins, foundryPin] }
              ),
            }
      ),
    };
    const bu = sUnstaffed.bodies[marsIdx];
    const cu = bu.voronoiCells[cellIdx];
    const staff = computeTileStaffingAndMigration(cu, bu, 4_000, 100_000);
    expect(staff.byPinId['foundry-1'].staffingRatio).toBeLessThan(1);
    expect(staff.openJobs).toBeGreaterThan(0);
    expect(staff.migrationPull).toBeGreaterThan(0);

    // With pop = 1_000 (workforce = 650, all consumed by Initial Outpost 1,500 jobs), foundry is strictly 0% staffed!
    const zeroStaff = computeTileStaffingAndMigration(cu, bu, 1_000, 100_000);
    expect(zeroStaff.byPinId['foundry-1'].staffingRatio).toBe(0);
    const sZero: GameState = {
      ...sUnstaffed,
      bodies: sUnstaffed.bodies.map((b, bi) =>
        bi !== marsIdx
          ? b
          : {
              ...b,
              voronoiCells: b.voronoiCells.map((c, ci) => (ci !== cellIdx ? c : { ...c, population: 1_000 })),
            }
      ),
    };
    const fStats = computeBuildingTooltipStats(foundryPin, sZero.bodies[marsIdx].voronoiCells[cellIdx], sZero.bodies[marsIdx], player, sZero, {
      population: 1_000,
      gdpBillions: 1,
    });
    expect(fStats.staffingPct).toBe(0);
    expect(fStats.inputs.energy ?? 0).toBeGreaterThan(0);
    expect(fStats.outputs.alloys ?? 0).toBe(0);

    // 5. Larger dome strictly increases dome popCap & unlocks T1 -> T2 upgrade once pop >= 25K!
    const smallDome = placeSimCityPinWithEscrow(s1, player.id, b1.id, c1.id, 'dome_core', dir, 300 / R, R, { domeHeightM: 120 });
    expect(smallDome.ok).toBe(true);
    const sdBuilt: GameState = {
      ...smallDome.state,
      bodies: smallDome.state.bodies.map((b, bi) =>
        bi !== marsIdx
          ? b
          : {
              ...b,
              voronoiCells: b.voronoiCells.map((c, ci) =>
                ci !== cellIdx
                  ? c
                  : {
                      ...c,
                      population: 30_000,
                      surfacePins: c.surfacePins!.map((p) => ({ ...p, constructionDaysRemaining: 0 })),
                    }
              ),
            }
      ),
    };
    const sdOv = computeTileOverview(sdBuilt.bodies[marsIdx].voronoiCells[cellIdx], sdBuilt.bodies[marsIdx], player, sdBuilt);
    expect(sdOv.popCap).toBeGreaterThan(ov1.popCap);
    expect(sdOv.popGrowthRatePct).toBeGreaterThan(0);
    const upgOk = upgradeCivicCoreWithEscrow(sdBuilt, player.id, b1.id, c1.id, 'outpost-1');
    expect(upgOk.ok, upgOk.reason).toBe(true);
    const upgradedPin = upgOk.state.bodies[marsIdx].voronoiCells[cellIdx].surfacePins!.find((p) => p.id === 'outpost-1')!;
    expect(upgradedPin.civicTier).toBe(2);
    expect(upgradedPin.label).toBe('Colonial Administration');
    const t2Pts = surfacePinsToCityPoints(
      upgOk.state.bodies[marsIdx],
      [upgOk.state.bodies[marsIdx].voronoiCells[cellIdx]]
    );
    const t2Civic = t2Pts.find((pt) => pt.name === 'Colonial Administration')!;
    expect(t2Civic.landmarkType ?? 0).toBe(0);
    expect(t2Civic.coreRadius).toBeGreaterThan(0);
  });
});
