import { describe, expect, it } from 'vitest';
import {
  advanceMonthlyDemographics,
  computeAttritionMonthly,
  computeColonyPopUpkeep,
  computeNaturalGrowthMonthly,
  computeOffworldInvestmentBonus,
  computeOffworldResearchBonus,
  computeOffworldSpaceportExportDividend,
  formatPopDeltaTooltip,
} from './colonyDemographics';
import { createInitialGameState } from './initialState';
import {
  ROAD_TYPE_TILE_BORDER,
  ROAD_TYPE_TILE_BORDER_ACTIVE,
} from '../../core/rendering/webgpu/planetGen/planetCityField';
import { buildVoronoiTileBorderSegments, findVoronoiCellAtUnitDir } from './voronoiBoundaries';
import type { GameState, SurfacePin } from './types';

function makeBaseState(): GameState {
  return createInitialGameState({ seed: 2028, tickMode: 'wego' });
}

function makePin(
  id: string,
  cellId: string,
  factionId: string,
  kind: SurfacePin['kind'],
  localDir: [number, number, number],
  extra: Partial<SurfacePin> = {}
): SurfacePin {
  return {
    id,
    cellId,
    factionId,
    kind,
    localDir,
    lat: 0,
    lon: 0,
    radiusRad: 0.004,
    isManual: true,
    locked: true,
    deltaMW: 0,
    deltaPopCap: 0,
    deltaUpkeep: 0,
    constructionDaysRemaining: 0,
    ...extra,
  };
}

describe('Three-Term Demographics, Two-Tier Pool Migration, Attrition, ROI & Voronoi Borders', () => {
  it('formats exact 3-term population tooltip string', () => {
    const str = formatPopDeltaTooltip({
      netMonthly: 1200,
      naturalMonthly: 450,
      migrationMonthly: 900,
      attritionMonthly: 150,
      localMigrationMonthly: 300,
      interplanetaryMigrationMonthly: 600,
      spaceportConnected: true,
      spaceportThroughputCap: 12_000,
      lacksPower: false,
      lacksOxygen: false,
      bootstrapProtected: false,
      migrationPull: 40,
      openJobs: 5000,
    });
    expect(str).toBe('Net/mo: +1.2K (Natural: +450, Migration: +900, Attrition: -150)');
  });

  it('locks natural growth at 0 on Initial Outpost, then applies logistic damping and GDP/capita taper', () => {
    const state = makeBaseState();
    const player = state.factions.find((f) => f.isPlayer)!;
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const cell = mars.voronoiCells.find((c) => !c.isOcean)!;
    const dir = cell.localDir ?? cell.dir;

    const outpostCell = {
      ...cell,
      ownerFactionId: player.id,
      habitability: 0.2,
      population: 10_000,
      surfacePins: [makePin('out-1', cell.id, player.id, 'downtown_seed', dir, { civicTier: 1 })],
    };
    expect(computeNaturalGrowthMonthly(outpostCell, mars, 10_000, 100_000, 5)).toBe(0);

    // Unlock via dome + T2
    const domedCell = {
      ...outpostCell,
      habitability: 0.2,
      surfacePins: [
        makePin('out-1', cell.id, player.id, 'downtown_seed', dir, { civicTier: 2 }),
        makePin('dm-1', cell.id, player.id, 'dome_core', dir, { radiusRad: 0.015 }),
      ],
    };
    const lowPop = computeNaturalGrowthMonthly(domedCell, mars, 200_000, 500_000, 1);
    const nearCap = computeNaturalGrowthMonthly(domedCell, mars, 490_000, 500_000, 1);
    const highGdpPerCap = computeNaturalGrowthMonthly(domedCell, mars, 200_000, 500_000, 200);
    expect(lowPop).toBeGreaterThan(0);
    expect(nearCap).toBeLessThan(lowPop);
    expect(highGdpPerCap).toBeLessThan(lowPop);
  });

  it('conserves zero-sum intra-planet pool migration weighted by openJobs', () => {
    const base = makeBaseState();
    const player = base.factions.find((f) => f.isPlayer)!;
    const marsIdx = base.bodies.findIndex((b) => b.name === 'Mars');
    const mars = base.bodies[marsIdx];
    const landCells = mars.voronoiCells.filter((c) => !c.isOcean);
    const cSrc = landCells[0];
    const cDst = landCells[1];
    const dSrc = cSrc.localDir ?? cSrc.dir;
    const dDst = cDst.localDir ?? cDst.dir;

    const srcPop = 900_000;
    const dstPop = 50_000;
    const state: GameState = {
      ...base,
      bodies: base.bodies.map((b, bi) =>
        bi !== marsIdx
          ? b
          : {
              ...b,
              voronoiCells: b.voronoiCells.map((c) => {
                if (c.id === cSrc.id) {
                  return {
                    ...c,
                    ownerFactionId: player.id,
                    habitability: 0.65,
                    buildableLand: 0.3,
                    areaFrac: 0.02,
                    population: srcPop,
                    bootstrapMonthsRemaining: 0,
                    surfacePins: [
                      makePin('p-s1', c.id, player.id, 'downtown_seed', dSrc, { civicTier: 2 }),
                      makePin('p-s2', c.id, player.id, 'solar_brush', dSrc),
                      makePin('p-s3', c.id, player.id, 'oxygen_plant', dSrc),
                    ],
                  };
                }
                if (c.id === cDst.id) {
                  return {
                    ...c,
                    ownerFactionId: player.id,
                    habitability: 0.72,
                    buildableLand: 0.85,
                    areaFrac: 0.02,
                    population: dstPop,
                    bootstrapMonthsRemaining: 0,
                    surfacePins: [
                      makePin('p-d1', c.id, player.id, 'downtown_seed', dDst, { civicTier: 2 }),
                      makePin('p-dm', c.id, player.id, 'dome_core', dDst, { radiusRad: 0.015 }),
                      makePin('p-d2', c.id, player.id, 'alloy_foundry', dDst),
                      makePin('p-d3', c.id, player.id, 'electronics_fab', dDst),
                      makePin('p-d4', c.id, player.id, 'solar_brush', dDst),
                      makePin('p-d5', c.id, player.id, 'oxygen_plant', dDst),
                    ],
                  };
                }
                return c;
              }),
            }
      ),
    };

    advanceMonthlyDemographics(state);
    const afterSrc = state.bodies[marsIdx].voronoiCells.find((c) => c.id === cSrc.id)!;
    const afterDst = state.bodies[marsIdx].voronoiCells.find((c) => c.id === cDst.id)!;
    expect(afterSrc.popDeltaLastMonth!.localMigrationMonthly).toBeLessThan(0);
    expect(afterDst.popDeltaLastMonth!.localMigrationMonthly).toBeGreaterThan(0);
    // Strict zero-sum conservation
    expect(
      afterSrc.popDeltaLastMonth!.localMigrationMonthly +
        afterDst.popDeltaLastMonth!.localMigrationMonthly
    ).toBe(0);
  });

  it('gates interplanetary Empire Pool strictly on connected Spaceports and enforces throughput cap', () => {
    const base = makeBaseState();
    const player = base.factions.find((f) => f.isPlayer)!;
    const earthIdx = base.bodies.findIndex((b) => b.isHomeworld);
    const marsIdx = base.bodies.findIndex((b) => b.name === 'Mars');
    const eCell = base.bodies[earthIdx].voronoiCells.find((c) => c.ownerFactionId === player.id && !c.isOcean)!;
    const mCell = base.bodies[marsIdx].voronoiCells.find((c) => !c.isOcean)!;
    const eDir = eCell.localDir ?? eCell.dir;
    const mDir = mCell.localDir ?? mCell.dir;

    // 1. Without Spaceport on Mars -> 0 interplanetary migration
    const noPort: GameState = {
      ...base,
      bodies: base.bodies.map((b, bi) => {
        if (bi === earthIdx) {
          return {
            ...b,
            voronoiCells: b.voronoiCells.map((c) =>
              c.id !== eCell.id
                ? c
                : {
                    ...c,
                    district: 'spaceport',
                    population: 40_000_000,
                    surfacePins: [makePin('ep-1', c.id, player.id, 'spaceport', eDir)],
                  }
            ),
          };
        }
        if (bi === marsIdx) {
          return {
            ...b,
            voronoiCells: b.voronoiCells.map((c) =>
              c.id !== mCell.id
                ? c
                : {
                    ...c,
                    ownerFactionId: player.id,
                    habitability: 0.7,
                    population: 40_000,
                    surfacePins: [
                      makePin('mp-1', c.id, player.id, 'downtown_seed', mDir, { civicTier: 2 }),
                      makePin('mp-dm', c.id, player.id, 'dome_core', mDir, { radiusRad: 0.015 }),
                      makePin('mp-2', c.id, player.id, 'alloy_foundry', mDir),
                      makePin('mp-3', c.id, player.id, 'solar_brush', mDir),
                      makePin('mp-4', c.id, player.id, 'oxygen_plant', mDir),
                    ],
                  }
            ),
          };
        }
        return b;
      }),
    };
    advanceMonthlyDemographics(noPort);
    const mAfterNoPort = noPort.bodies[marsIdx].voronoiCells.find((c) => c.id === mCell.id)!;
    expect(mAfterNoPort.popDeltaLastMonth!.spaceportConnected).toBe(false);
    expect(mAfterNoPort.popDeltaLastMonth!.interplanetaryMigrationMonthly).toBe(0);

    // 2. With connected Spaceport on Mars -> positive interplanetary inflow, <= throughput cap
    const withPort: GameState = {
      ...noPort,
      bodies: noPort.bodies.map((b, bi) =>
        bi !== marsIdx
          ? b
          : {
              ...b,
              voronoiCells: b.voronoiCells.map((c) =>
                c.id !== mCell.id
                  ? c
                  : {
                      ...c,
                      popDeltaLastMonth: undefined,
                      surfacePins: [
                        ...(c.surfacePins ?? []),
                        makePin('mp-port', c.id, player.id, 'spaceport', mDir),
                      ],
                    }
              ),
            }
      ),
    };
    advanceMonthlyDemographics(withPort);
    const mAfterPort = withPort.bodies[marsIdx].voronoiCells.find((c) => c.id === mCell.id)!;
    const eAfterPort = withPort.bodies[earthIdx].voronoiCells.find((c) => c.id === eCell.id)!;
    expect(mAfterPort.popDeltaLastMonth!.spaceportConnected).toBe(true);
    expect(mAfterPort.popDeltaLastMonth!.interplanetaryMigrationMonthly).toBeGreaterThan(0);
    expect(eAfterPort.popDeltaLastMonth!.interplanetaryMigrationMonthly).toBeLessThan(0);
    expect(mAfterPort.popDeltaLastMonth!.interplanetaryMigrationMonthly).toBeLessThanOrEqual(
      mAfterPort.popDeltaLastMonth!.spaceportThroughputCap
    );
    // Strict empire-wide zero-sum conservation across ALL Spaceport-connected tiles
    let empireMigSum = 0;
    for (const b of withPort.bodies) {
      for (const c of b.voronoiCells) {
        if (c.ownerFactionId === player.id && c.popDeltaLastMonth) {
          empireMigSum += c.popDeltaLastMonth.interplanetaryMigrationMonthly;
        }
      }
    }
    expect(empireMigSum).toBe(0);
  });

  it('applies steady attrition when unpowered/no-O2 after bootstrap expires, and 0 during bootstrap', () => {
    expect(computeAttritionMonthly(20_000, true, true, true)).toBe(0);
    const powerOnly = computeAttritionMonthly(20_000, true, false, false);
    const both = computeAttritionMonthly(20_000, true, true, false);
    expect(powerOnly).toBeGreaterThan(0);
    expect(both).toBeGreaterThan(powerOnly);
    expect(both).toBeLessThan(20_000);
  });

  it('applies elevated colony per-pop upkeep alongside off-world Frontier ROI bonuses', () => {
    const state = makeBaseState();
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const eCell = earth.voronoiCells.find((c) => !c.isOcean)!;
    const mCell = { ...mars.voronoiCells.find((c) => !c.isOcean)!, habitability: 0.15, bootstrapMonthsRemaining: 0 };

    expect(computeColonyPopUpkeep(eCell, earth, 1_000_000)).toEqual({});
    const mUp = computeColonyPopUpkeep(mCell, mars, 100_000);
    expect(mUp.money ?? 0).toBeGreaterThan(5);
    expect(mUp.energy ?? 0).toBeGreaterThan(4);
    expect(mUp.food ?? 0).toBeGreaterThan(3);
    expect(mUp.oxygen ?? 0).toBeGreaterThan(2);

    expect(computeOffworldInvestmentBonus(earth, 'metals')).toBe(1.0);
    expect(computeOffworldInvestmentBonus(mars, 'metals')).toBe(1.65);
    expect(computeOffworldInvestmentBonus(mars, 'alloys')).toBe(1.35);
    expect(computeOffworldResearchBonus(mars)).toBe(1.4);
    expect(computeOffworldSpaceportExportDividend(mars, 1)).toBeGreaterThan(10);
  });

  it('builds spherical Voronoi border segments and switches active tile with hysteresis', () => {
    const state = makeBaseState();
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const aCell = mars.voronoiCells.find((c) => !c.isOcean)!;
    const nCell = mars.voronoiCells[aCell.neighbors[0]];

    const segs = buildVoronoiTileBorderSegments(mars, aCell, { subdivisions: 4 });
    expect(segs.length).toBeGreaterThan(10);
    expect(segs.some((s) => s.roadType === ROAD_TYPE_TILE_BORDER_ACTIVE)).toBe(true);
    expect(segs.some((s) => s.roadType === ROAD_TYPE_TILE_BORDER)).toBe(true);

    // Center stays on active tile
    expect(findVoronoiCellAtUnitDir(mars.voronoiCells, aCell.dir, aCell)?.id).toBe(aCell.id);
    // Neighbor center switches cleanly to neighbor
    expect(findVoronoiCellAtUnitDir(mars.voronoiCells, nCell.dir, aCell)?.id).toBe(nCell.id);
    // Midpoint stays on activeCell due to hysteresis
    const mid: [number, number, number] = [
      (aCell.dir[0] + nCell.dir[0]) * 0.5,
      (aCell.dir[1] + nCell.dir[1]) * 0.5,
      (aCell.dir[2] + nCell.dir[2]) * 0.5,
    ];
    expect(findVoronoiCellAtUnitDir(mars.voronoiCells, mid, aCell)?.id).toBe(aCell.id);
  });
});
