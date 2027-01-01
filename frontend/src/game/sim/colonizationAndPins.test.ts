import { describe, expect, it } from 'vitest';
import {
  advanceDailyColonization,
  DEORBIT_DAYS,
  dispatchColonizeTile,
  isColonyShip,
  previewColonizeDispatch,
  rerouteHoldingColonyShip,
} from './colonization';
import { createInitialGameState } from './initialState';
import {
  addManualSurfaceRoad,
  autoPlaceSurfacePin,
  buildPregeneratedCityPins,
  buildSurfacePinRoadNetwork,
  placeManualSurfacePin,
  removeSurfaceRoad,
  scorePinSuitability,
  surfacePinsToCityPoints,
} from './surfacePins';
import { ROAD_TYPE_DOMED_CORRIDOR, ROAD_TYPE_HIGHWAY } from '../../core/rendering/webgpu/planetGen/planetCityRoads';
import {
  CITY_FLAG_DOMED,
  CITY_FLAG_PAINT_AGRI,
  CITY_FLAG_PAINT_INDUSTRIAL,
  CITY_FLAG_PAINT_MINE,
  CITY_FLAG_PAINT_SOLAR,
  CITY_FLAG_PAINT_SUBURB,
  CITY_FLAG_SPACEPORT,
  CITY_LANDMARK_MASK,
  CITY_LANDMARK_SHIFT,
  CITY_POINT_FLOATS,
  MAX_COLONY_CITIES,
  packCityPointsStorage,
} from '../../core/rendering/webgpu/planetGen/planetCityField';
import { createFieldContext } from './planetFieldSampler';

describe('physical colonization & unified SurfacePin model', () => {
  it('deploys an orbiting Colony Ship with short de-orbit timer and spawns Outpost SurfacePin on arrival', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const mars = base.bodies.find((b) => b.name === 'Mars')!;
    const targetCell = mars.voronoiCells.find((c) => !c.isOcean && !c.ownerFactionId)!;
    const lander = base.fleets.find((f) => f.factionId === player.id && isColonyShip(f.shipClass))!;
    // Place lander directly in orbit around Mars
    lander.bodyId = mars.id;
    lander.targetBodyId = null;
    lander.colonizeMission = null;
    player.resources.population = 200;
    player.resources.money = 500;

    const dispatched = dispatchColonizeTile(base, player.id, mars.id, targetCell.id, {
      simTimeMonths: base.month,
    });
    expect(dispatched.mode).toBe('deorbit');
    expect(dispatched.etaDays).toBe(DEORBIT_DAYS);

    const pendingCell = dispatched.state.bodies
      .find((b) => b.id === mars.id)!
      .voronoiCells.find((c) => c.id === targetCell.id)!;
    expect(pendingCell.pendingClaim?.isDeorbiting).toBe(true);
    expect(pendingCell.pendingClaim?.etaDays).toBe(DEORBIT_DAYS);

    // Day 1: still de-orbiting
    const d1 = advanceDailyColonization(dispatched.state, base.month + 1 / 30.4375, 1);
    expect(d1.state.bodies.find((b) => b.id === mars.id)!.voronoiCells.find((c) => c.id === targetCell.id)!.ownerFactionId).toBeNull();

    // Day 2: lands, claims tile, deploys separate dome_core shell + starter downtown_seed city inside it, consumes Colony Ship
    const d2 = advanceDailyColonization(d1.state, base.month + 2 / 30.4375, 1);
    const landedCell = d2.state.bodies.find((b) => b.id === mars.id)!.voronoiCells.find((c) => c.id === targetCell.id)!;
    expect(landedCell.ownerFactionId).toBe(player.id);
    expect(landedCell.pendingClaim).toBeNull();
    expect(landedCell.surfacePins?.length).toBeGreaterThanOrEqual(2);
    expect(landedCell.surfacePins![0].kind).toBe('dome_core');
    expect(landedCell.surfacePins![1].kind).toBe('downtown_seed');
    expect(d2.state.fleets.some((f) => f.id === lander.id)).toBe(false);
  });

  it('puts a second Colony Ship into Holding Orbit on race loss and allows rerouting to an adjacent unclaimed tile', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const rival = base.factions.find((f) => !f.isPlayer)!;
    const mars = base.bodies.find((b) => b.name === 'Mars')!;
    const targetCell = mars.voronoiCells.find((c) => !c.isOcean && !c.ownerFactionId)!;
    const altCell = mars.voronoiCells.find((c) => c.id !== targetCell.id && !c.isOcean && !c.ownerFactionId)!;
    const lander = base.fleets.find((f) => f.factionId === player.id && isColonyShip(f.shipClass))!;
    lander.bodyId = mars.id;
    lander.targetBodyId = null;
    player.resources.population = 200;
    player.resources.money = 500;

    const dispatched = dispatchColonizeTile(base, player.id, mars.id, targetCell.id, {
      simTimeMonths: base.month,
    }).state;

    // Rival claims the tile first before player's lander finishes de-orbit!
    dispatched.bodies.find((b) => b.id === mars.id)!.voronoiCells.find((c) => c.id === targetCell.id)!.ownerFactionId = rival.id;

    const res = advanceDailyColonization(dispatched, base.month + DEORBIT_DAYS / 30.4375, DEORBIT_DAYS);
    const holdingShip = res.state.fleets.find((f) => f.id === lander.id)!;
    expect(holdingShip).toBeDefined();
    expect(holdingShip.colonizeMission?.holdingOrbit).toBe(true);
    expect(holdingShip.colonizeMission?.blockedCellName).toBe(targetCell.name);

    // Reroute holding-orbit ship to an adjacent unclaimed tile
    const rerouted = rerouteHoldingColonyShip(res.state, lander.id, altCell.id, base.month + 0.1);
    const rCell = rerouted.bodies.find((b) => b.id === mars.id)!.voronoiCells.find((c) => c.id === altCell.id)!;
    expect(rCell.pendingClaim?.fleetId).toBe(lander.id);
    expect(rCell.pendingClaim?.isDeorbiting).toBe(true);
  });

  it('auto-queues a Colony Ship with autoColonizeTarget when establishing an off-world foothold without an idle Colony Ship', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const mars = base.bodies.find((b) => b.name === 'Mars')!;
    const target = mars.voronoiCells.find((c) => !c.isOcean && !c.ownerFactionId)!;
    // Remove player's existing colony ships so builder path triggers on a new planet (0 owned tiles)
    base.fleets = base.fleets.filter((f) => !(f.factionId === player.id && isColonyShip(f.shipClass)));
    player.resources.population = 500;
    player.resources.money = 500;
    player.resources.alloys = 500;
    player.resources.electronics = 500;
    player.resources.polymers = 500;

    const res = dispatchColonizeTile(base, player.id, mars.id, target.id);
    expect(res.mode).toBe('build_ship');
    expect(res.state.shipQueue.some((q) => q.autoColonizeTarget?.cellId === target.id)).toBe(true);
    const pending = res.state.bodies.find((b) => b.id === mars.id)!.voronoiCells.find((c) => c.id === target.id)!.pendingClaim;
    expect(pending?.buildingShipQueueId).toBeDefined();
  });

  it('uses local expansion without requiring or building a Colony Ship when the faction already has a colony on that planet', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    const denver = earth.voronoiCells.find((c) => c.name === 'Denver')!;
    // Remove all player colony ships — local Earth expansion should still work!
    base.fleets = base.fleets.filter((f) => !(f.factionId === player.id && isColonyShip(f.shipClass)));
    player.resources.population = 500;
    player.resources.money = 500;

    const preview = previewColonizeDispatch(base, player.id, earth, denver);
    expect(preview.mode).toBe('local_expand');
    expect(preview.label).toBe('Claim Tile');

    const res = dispatchColonizeTile(base, player.id, earth.id, denver.id);
    expect(res.mode).toBe('local_expand');
    expect(res.state.shipQueue.length).toBe(base.shipQueue.length);
    expect(
      res.state.pendingOrders.some(
        (o) => o.kind === 'claim_tile' && o.bodyId === earth.id && o.cellId === denver.id
      )
    ).toBe(true);
    const updatedDenver = res.state.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === denver.id)!;
    expect(updatedDenver.pendingClaim).toBeFalsy();

    // Once the player owns 1 tile on Mars, adjacent unclaimed Mars tiles also expand locally
    const mars = base.bodies.find((b) => b.name === 'Mars')!;
    const foothold = mars.voronoiCells.find((c) => !c.isOcean && !c.ownerFactionId && c.neighbors.some((n) => {
      const nc = mars.voronoiCells[n];
      return nc && !nc.isOcean && !nc.ownerFactionId;
    }))!;
    foothold.ownerFactionId = player.id;
    const adjacentMars = foothold.neighbors
      .map((n) => mars.voronoiCells[n])
      .find((nc) => nc && !nc.isOcean && !nc.ownerFactionId)!;
    const marsPreview = previewColonizeDispatch(base, player.id, mars, adjacentMars);
    expect(marsPreview.mode).toBe('local_expand');

    // Non-adjacent Mars tile can be colonized via a second Colony Ship (dispatch or build_ship)
    const distantMars = mars.voronoiCells.find(
      (c) => !c.isOcean && !c.ownerFactionId && c.id !== foothold.id && !foothold.neighbors.includes(c.siteIndex)
    )!;
    const distantPreview = previewColonizeDispatch(base, player.id, mars, distantMars);
    expect(['dispatch', 'deorbit', 'build_ship']).toContain(distantPreview.mode);
    const distantRes = dispatchColonizeTile(base, player.id, mars.id, distantMars.id);
    expect(['dispatch', 'deorbit', 'build_ship']).toContain(distantRes.mode);
    const updatedDistant = distantRes.state.bodies
      .find((b) => b.id === mars.id)!
      .voronoiCells.find((c) => c.id === distantMars.id)!;
    expect(updatedDistant.pendingClaim).toBeTruthy();

    // Non-adjacent inland Earth tile remains blocked by land adjacency rules
    const inlandEarth = earth.voronoiCells.find(
      (c) =>
        !c.isOcean &&
        !c.isCoastal &&
        !c.ownerFactionId &&
        c.neighbors.every((n) => earth.voronoiCells[n]?.ownerFactionId !== player.id) &&
        c.neighbors.some((n) => !earth.voronoiCells[n]?.isOcean)
    );
    if (inlandEarth) {
      expect(previewColonizeDispatch(base, player.id, earth, inlandEarth).mode).toBe('blocked');
    }
  });

  it('preserves locked manual SurfacePins during auto-expansion and scores suitability accurately', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    const chicago = earth.voronoiCells.find((c) => c.name === 'Chicago')!;
    const ocean = earth.voronoiCells.find((c) => c.isOcean)!;
    const ctx = createFieldContext(earth, base.seed);

    // Ocean is blocked for surface hubs
    const oceanEval = scorePinSuitability(ocean.localDir ?? ocean.dir, 'dome_core', ocean, earth, ctx);
    expect(oceanEval.suitable).toBe(false);

    // Manual pin is tagged isManual: true, locked: true
    const withManual = placeManualSurfacePin(
      base,
      player.id,
      earth.id,
      chicago.id,
      'spaceport',
      chicago.localDir ?? chicago.dir
    );
    const chiMan = withManual.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!;
    expect(chiMan.surfacePins).toHaveLength(1);
    const manPin = chiMan.surfacePins![0];
    expect(manPin.isManual).toBe(true);
    expect(manPin.locked).toBe(true);

    // Auto-expand places a new pin WITHOUT removing or overwriting the manual pin
    const withAuto = autoPlaceSurfacePin(withManual, player.id, earth.id, chicago.id, 'solar_brush');
    const chiBoth = withAuto.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!;
    expect(chiBoth.surfacePins).toHaveLength(2);
    expect(chiBoth.surfacePins!.find((p) => p.id === manPin.id)).toMatchObject({
      kind: 'spaceport',
      isManual: true,
      locked: true,
    });
    const autoPin = chiBoth.surfacePins!.find((p) => p.id !== manPin.id)!;
    expect(autoPin.isManual).toBe(false);
    expect(autoPin.deltaMW).toBeGreaterThan(0);

    // Converts cleanly into CityPoint[] for TerrainViewportCanvas
    const pts = surfacePinsToCityPoints(earth, [chiBoth]);
    expect(pts).toHaveLength(2);
    expect(pts.some((p) => p.hasSpaceport)).toBe(true);
  });

  it('packs dome, spaceport, and rural biome paint flags at real Stage 5 angular radii', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    const chicago = earth.voronoiCells.find((c) => c.name === 'Chicago')!;
    const dir = chicago.localDir ?? chicago.dir;

    let s = base;
    s = placeManualSurfacePin(s, player.id, earth.id, chicago.id, 'dome_core', dir);
    s = placeManualSurfacePin(s, player.id, earth.id, chicago.id, 'spaceport', dir);
    s = placeManualSurfacePin(s, player.id, earth.id, chicago.id, 'agriculture_brush', dir, 0.002);
    s = placeManualSurfacePin(s, player.id, earth.id, chicago.id, 'solar_brush', dir, 0.002);
    s = placeManualSurfacePin(s, player.id, earth.id, chicago.id, 'mining_rig', dir, 0.002);
    s = placeManualSurfacePin(s, player.id, earth.id, chicago.id, 'residential_brush', dir, 0.002);
    s = placeManualSurfacePin(s, player.id, earth.id, chicago.id, 'industrial_brush', dir, 0.002);
    s = placeManualSurfacePin(s, player.id, earth.id, chicago.id, 'university', dir, 0.002);

    const updatedCell = s.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!;
    const pts = surfacePinsToCityPoints(earth, [updatedCell]);
    expect(pts).toHaveLength(8);
    for (const pt of pts) {
      expect(pt.suburbRadius).toBeGreaterThan(0);
      expect(pt.suburbRadius).toBeLessThan(0.01);
      expect(pt.seed).toBeGreaterThanOrEqual(0);
      expect(pt.seed).toBeLessThan(1);
    }

    const buf = new Float32Array(MAX_COLONY_CITIES * CITY_POINT_FLOATS);
    const count = packCityPointsStorage(pts, buf, 0);
    expect(count).toBe(8);

    const flagsAt = (idx: number) => buf[idx * CITY_POINT_FLOATS + 6];
    expect(flagsAt(0) & CITY_FLAG_DOMED).toBeTruthy();
    expect(flagsAt(1) & CITY_FLAG_SPACEPORT).toBeTruthy();
    expect(flagsAt(2) & CITY_FLAG_PAINT_AGRI).toBeTruthy();
    expect(flagsAt(3) & CITY_FLAG_PAINT_SOLAR).toBeTruthy();
    expect(flagsAt(4) & CITY_FLAG_PAINT_MINE).toBeTruthy();
    expect(flagsAt(5) & CITY_FLAG_PAINT_SUBURB).toBeTruthy();
    expect(flagsAt(6) & CITY_FLAG_PAINT_INDUSTRIAL).toBeTruthy();
    expect((flagsAt(7) & CITY_LANDMARK_MASK) >> CITY_LANDMARK_SHIFT).toBe(1);
  });

  it('only emits inter-pin roads drawn manually with the Road tool (supports live preview, highway, domed corridor & delete)', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    const chicago = earth.voronoiCells.find((c) => c.name === 'Chicago')!;
    const d0 = chicago.localDir ?? chicago.dir;
    const d1: [number, number, number] = [d0[0] + 0.004, d0[1], d0[2] + 0.002];
    const d2: [number, number, number] = [d0[0] - 0.003, d0[1], d0[2] + 0.004];

    let s = base;
    s = placeManualSurfacePin(s, player.id, earth.id, chicago.id, 'dome_core', d0);
    s = placeManualSurfacePin(s, player.id, earth.id, chicago.id, 'spaceport', d1);
    s = placeManualSurfacePin(s, player.id, earth.id, chicago.id, 'agriculture_brush', d2, 0.002);

    const chiNoRoads = s.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!;
    const earthSites = surfacePinsToCityPoints(earth, [chiNoRoads], { resolvedRadiusM: 637_100 });
    const autoNet = buildSurfacePinRoadNetwork(earth, chiNoRoads, earthSites, 637_100, 2000);
    expect(autoNet.interCityRoadCount).toBe(0);
    // Default local roads stay strictly on the single innermost perimeter polygon (zero outer rings or spokes)
    for (const seg of autoNet.roadSegments) {
      const angFromSomeHub = Math.min(
        ...earthSites.map((hub) => {
          const da = Math.acos(
            Math.max(-1, Math.min(1, seg.a[0] * hub.dir[0] + seg.a[1] * hub.dir[1] + seg.a[2] * hub.dir[2]))
          );
          const db = Math.acos(
            Math.max(-1, Math.min(1, seg.b[0] * hub.dir[0] + seg.b[1] * hub.dir[1] + seg.b[2] * hub.dir[2]))
          );
          return Math.max(da, db);
        })
      );
      expect(angFromSomeHub).toBeLessThanOrEqual((520 / 637_100) * 1.08);
    }

    // Live preview road while drawing shows up in interCityRoadCount
    const prevNet = buildSurfacePinRoadNetwork(earth, chiNoRoads, earthSites, 637_100, 2000, {
      points: [d0, d1],
      roadType: 'highway',
      widthM: 18,
    });
    expect(prevNet.interCityRoadCount).toBeGreaterThan(0);
    expect(prevNet.roadSegments[0].roadType).toBe(ROAD_TYPE_HIGHWAY);

    // Commit manual road stroke connecting Dome -> Spaceport -> Agri
    s = addManualSurfaceRoad(s, player.id, earth.id, chicago.id, [d0, d1, d2], {
      roadType: 'highway',
      widthM: 18,
    });
    const chiWithRoad = s.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!;
    expect(chiWithRoad.surfaceRoads).toHaveLength(1);
    const drawnNet = buildSurfacePinRoadNetwork(earth, chiWithRoad, earthSites, 637_100, 2000);
    expect(drawnNet.interCityRoadCount).toBeGreaterThan(0);
    expect(drawnNet.roadSegments[0].roadType).toBe(ROAD_TYPE_HIGHWAY);

    // Corridor road type maps to ROAD_TYPE_DOMED_CORRIDOR (e.g. Mars)
    const mars = base.bodies.find((b) => b.name === 'Mars')!;
    const marsCell = mars.voronoiCells.find((c) => !c.isOcean)!;
    const sMars = addManualSurfaceRoad(base, player.id, mars.id, marsCell.id, [d0, d1], {
      roadType: 'corridor',
      widthM: 15,
    });
    const marsWithRoad = sMars.bodies.find((b) => b.id === mars.id)!.voronoiCells.find((c) => c.id === marsCell.id)!;
    const marsSites = surfacePinsToCityPoints(mars, [chiNoRoads], { resolvedRadiusM: 339_000 });
    const marsNet = buildSurfacePinRoadNetwork(mars, marsWithRoad, marsSites, 339_000, 2000);
    expect(marsNet.interCityRoadCount).toBeGreaterThan(0);
    expect(marsNet.roadSegments[0].roadType).toBe(ROAD_TYPE_DOMED_CORRIDOR);

    // Removing the manual road restores interCityRoadCount to 0
    const sCleared = removeSurfaceRoad(s, earth.id, chicago.id, chiWithRoad.surfaceRoads![0].id);
    const chiCleared = sCleared.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!;
    expect(buildSurfacePinRoadNetwork(earth, chiCleared, earthSites, 637_100, 2000).interCityRoadCount).toBe(0);
  });

  it('generates viewable pregenerated Earth cities (owned, rival, unclaimed) using local auto-placement rules without overlapping manual pins', () => {
    const base = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = base.factions.find((f) => f.isPlayer)!;
    const earth = base.bodies.find((b) => b.name === 'Earth')!;
    const R = 637_100;
    const maxSpreadRad = 2600 / R;

    const dot = (a: readonly [number, number, number], b: readonly [number, number, number]) =>
      Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));

    // Starting empire cities (Chicago, Houston, Tokyo) + unclaimed Earth cities (Denver, Sydney, Cairo)
    for (const name of ['Chicago', 'Houston', 'Tokyo', 'Denver', 'Sydney', 'Cairo']) {
      const cell = earth.voronoiCells.find((c) => c.name === name)!;
      expect(cell, name).toBeDefined();
      const pregen = buildPregeneratedCityPins(earth, cell, base.seed, R);
      expect(pregen.length, `${name} pregen count`).toBeGreaterThanOrEqual(2);
      expect(pregen.some((p) => p.kind === 'downtown_seed'), `${name} downtown`).toBe(true);
      expect(pregen.some((p) => p.kind === 'residential_brush'), `${name} residential`).toBe(true);

      const center = cell.localDir ?? cell.dir;
      for (const p of pregen) {
        expect(p.isManual).toBe(false);
        expect(p.locked).toBe(false);
        expect(Math.acos(dot(center, p.localDir))).toBeLessThanOrEqual(maxSpreadRad);
      }
      // Macro starting districts appear as exact matching pins
      if (name === 'Chicago') expect(pregen.some((p) => p.kind === 'alloy_foundry')).toBe(true);
      if (name === 'Houston') expect(pregen.some((p) => p.kind === 'spaceport')).toBe(true);
      if (name === 'Tokyo') expect(pregen.some((p) => p.kind === 'university')).toBe(true);

      // surfacePinsToCityPoints with includePregeneratedCities emits valid normalized seeds & landmarks
      const pts = surfacePinsToCityPoints(earth, [cell], {
        resolvedRadiusM: R,
        includePregeneratedCities: true,
        worldSeed: base.seed,
      });
      expect(pts.length).toBeGreaterThanOrEqual(pregen.length);
      for (const pt of pts) {
        expect(pt.seed).toBeGreaterThanOrEqual(0);
        expect(pt.seed).toBeLessThan(1);
      }
      if (name === 'Chicago') expect(pts.some((pt) => pt.landmarkType === 4)).toBe(true);
      if (name === 'Tokyo') expect(pts.some((pt) => pt.landmarkType === 1)).toBe(true);
      if (name === 'Houston') expect(pts.some((pt) => pt.hasSpaceport)).toBe(true);
    }

    // Manual player pin placed at center prevents pregenerated downtown_seed overlap
    const chicago = earth.voronoiCells.find((c) => c.name === 'Chicago')!;
    const withMan = placeManualSurfacePin(
      base,
      player.id,
      earth.id,
      chicago.id,
      'downtown_seed',
      chicago.localDir ?? chicago.dir,
      580 / R
    );
    const chiMan = withMan.bodies.find((b) => b.id === earth.id)!.voronoiCells.find((c) => c.id === chicago.id)!;
    const pregenAfterMan = buildPregeneratedCityPins(earth, chiMan, base.seed, R);
    expect(pregenAfterMan.some((p) => p.kind === 'downtown_seed')).toBe(false);
    // And cell.surfacePins itself was NEVER mutated with pregen pins
    expect(chiMan.surfacePins).toHaveLength(1);
  });
});
