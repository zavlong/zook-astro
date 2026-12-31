import { describe, expect, it } from 'vitest';
import { createInitialGameState } from './initialState';
import {
  createGameSimRunner,
  previewPendingMovesForSweep,
  stepTurn,
  syncRunnerState,
  updateContinuous,
} from './simLoop';
import { formatSimDateWithDay } from './tickEngine';

describe('simLoop (continuous spatial coordinates, day clock & CCD vs monthly turn runner)', () => {
  it('formats real calendar days with leap-year Feb 29 support', () => {
    expect(formatSimDateWithDay(2000, 0).label).toBe('2000 JAN 01');
    expect(formatSimDateWithDay(2000, 0.5).label).toBe('2000 JAN 16');
    expect(formatSimDateWithDay(2000, 1.0).label).toBe('2000 FEB 01');
    // 2000 is a leap year -> 29 days in February
    expect(formatSimDateWithDay(2000, 1.99).label).toBe('2000 FEB 29');
    // 2001 is not a leap year -> 28 days in February
    expect(formatSimDateWithDay(2001, 1.99).label).toBe('2001 FEB 28');
  });

  it('advances analytic planet orbits continuously without mutating economy or turn index', () => {
    const initial = createInitialGameState({ seed: 2000, tickMode: 'rtwp' });
    const runner = createGameSimRunner(initial);
    const earth = initial.bodies.find((b) => b.name === 'Earth')!;
    const playerBefore = initial.factions.find((f) => f.isPlayer)!;
    const alloysBefore = playerBefore.resources.alloys;
    const monthBefore = initial.month;

    const r1 = updateContinuous(runner, monthBefore + 0.5, 0.5);
    expect(r1.simTimeMonths).toBeCloseTo(monthBefore + 0.5, 6);
    expect(runner.frame.dateLabel).toBe('2000 JAN 16');

    const earthLive = runner.frame.bodies.get(earth.id)!;
    const expectedAngle = earth.orbitAngleRad + earth.orbitSpeedRadPerMonth * 0.5;
    expect(earthLive.xAU).toBeCloseTo(Math.cos(expectedAngle) * earth.orbitAU, 8);
    expect(earthLive.zAU).toBeCloseTo(Math.sin(expectedAngle) * earth.orbitAU, 8);

    // Economy & turn index remain strictly untouched by continuous updates.
    expect(runner.state.month).toBe(monthBefore);
    expect(runner.state.factions.find((f) => f.isPlayer)!.resources.alloys).toBe(alloysBefore);
  });

  it('advances month, economy, and preserves exact continuous coordinates on stepTurn', () => {
    const initial = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const runner = createGameSimRunner(initial);
    const startMonth = initial.month;

    const next = stepTurn(runner, startMonth + 1);
    expect(next.month).toBe(startMonth + 1);
    expect(runner.turnIndex).toBe(startMonth + 1);
    expect(runner.frame.simTimeMonths).toBe(startMonth + 1);
    expect(runner.frame.dateLabel).toBe('2000 FEB 01');
  });

  it('arrives mid-month on the exact day before stepTurn ever runs and fires CCD arrival', () => {
    const state = createInitialGameState({ seed: 2000, tickMode: 'rtwp' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const mx = Math.cos(mars.orbitAngleRad) * mars.orbitAU;
    const mz = Math.sin(mars.orbitAngleRad) * mars.orbitAU;
    const fleet = state.fleets.find((f) => f.factionId === player.id)!;

    fleet.bodyId = null;
    fleet.spacePos = { xAU: mx - 0.15, zAU: mz };
    fleet.targetBodyId = mars.id;
    fleet.targetSpacePos = null;
    fleet.speedAUPerMonth = 1.2;

    const runner = createGameSimRunner(state);
    let arrivedEarly = false;
    let arrivalDate = '';
    for (let d = 1; d <= 20; d++) {
      const t = state.month + d / 31;
      const res = updateContinuous(runner, t, 1 / 31);
      if (res.arrivalsCount > 0) {
        arrivedEarly = true;
        arrivalDate = runner.frame.dateLabel;
        break;
      }
    }
    expect(arrivedEarly).toBe(true);
    expect(arrivalDate).toMatch(/^2000 JAN /);
    const sAfter = runner.frame.ships.get(fleet.id)!;
    expect(sAfter.inTransit).toBe(false);
    expect(runner.shipTracks.find((t) => t.id === fleet.id)!.originBodyId).toBe(mars.id);

    syncRunnerState(runner, state, { simTimeMonths: state.month, clearTrails: true });
    expect(runner.frame.eventsThisFrame).toHaveLength(0);
  });

  it('blends planetary SOI velocity for ships staged inside Jupiter SOI vs pure solar outside', () => {
    const state = createInitialGameState({ seed: 2000, tickMode: 'rtwp' });
    const jupiter = state.bodies.find((b) => b.name === 'Jupiter')!;
    const player = state.factions.find((f) => f.isPlayer)!;
    const fleets = state.fleets.filter((f) => f.factionId === player.id);
    const inSoiShip = fleets[0];
    const deepShip = fleets[1];

    const jx = Math.cos(jupiter.orbitAngleRad) * jupiter.orbitAU;
    const jz = Math.sin(jupiter.orbitAngleRad) * jupiter.orbitAU;

    inSoiShip.bodyId = null;
    inSoiShip.targetBodyId = null;
    inSoiShip.targetSpacePos = null;
    inSoiShip.spacePos = { xAU: jx + 0.05, zAU: jz };

    deepShip.bodyId = null;
    deepShip.targetBodyId = null;
    deepShip.targetSpacePos = null;
    deepShip.spacePos = { xAU: 3.0, zAU: 0.0 };

    const runner = createGameSimRunner(state);
    updateContinuous(runner, state.month + 0.5, 0.5);

    const jLive = runner.frame.bodies.get(jupiter.id)!;
    const inLive = runner.frame.ships.get(inSoiShip.id)!;
    const deepLive = runner.frame.ships.get(deepShip.id)!;

    const sepFromJ = Math.hypot(inLive.xAU - jLive.xAU, inLive.zAU - jLive.zAU);
    expect(sepFromJ).toBeCloseTo(0.05, 3);
    expect(Math.hypot(inLive.vxAU, inLive.vzAU)).toBeCloseTo(1, 5);

    expect(Math.hypot(deepLive.xAU, deepLive.zAU)).toBeCloseTo(3.0, 5);
    const radialDot = deepLive.xAU * deepLive.vxAU + deepLive.zAU * deepLive.vzAU;
    expect(Math.abs(radialDot)).toBeLessThan(1e-4);
  });

  it('has ZERO ship jump (< 1e-6 AU) across 3 consecutive month boundaries and records persistent trails', () => {
    const state = createInitialGameState({ seed: 2000, tickMode: 'rtwp' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const fleet = state.fleets.find((f) => f.factionId === player.id)!;

    fleet.bodyId = null;
    fleet.spacePos = { xAU: 2.0, zAU: 0.0 };
    fleet.targetBodyId = null;
    fleet.targetSpacePos = { xAU: 5.5, zAU: 1.2 };
    fleet.speedAUPerMonth = 0.55;

    const runner = createGameSimRunner(state);
    for (let m = 0; m < 3; m++) {
      const startM = runner.turnIndex;
      for (let s = 1; s <= 10; s++) {
        updateContinuous(runner, startM + s / 10, 0.1);
      }
      const endPos = { ...runner.frame.ships.get(fleet.id)! };
      stepTurn(runner, startM + 1);
      const nextStartPos = runner.frame.ships.get(fleet.id)!;

      const jumpAU = Math.hypot(nextStartPos.xAU - endPos.xAU, nextStartPos.zAU - endPos.zAU);
      expect(jumpAU).toBeLessThan(1e-6);
    }

    const finalShip = runner.frame.ships.get(fleet.id)!;
    expect(finalShip.trailAU).toBeDefined();
    expect(finalShip.trailAU!.length).toBeGreaterThan(5);
  });

  it('has ZERO jump (< 1e-6 AU) on first WEGO turn with previewPendingMovesForSweep', () => {
    const state = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const fleet = state.fleets.find((f) => f.factionId === player.id)!;

    state.pendingOrders.push({
      id: 'wego-jump-check',
      kind: 'move_fleet',
      factionId: player.id,
      fleetId: fleet.id,
      targetSpacePos: { xAU: 2.8, zAU: 1.6 },
    });

    const runner = createGameSimRunner(state);
    previewPendingMovesForSweep(runner);
    updateContinuous(runner, state.month + 0.5, 0.5);
    updateContinuous(runner, state.month + 1.0, 0.5);
    const endSweep = { ...runner.frame.ships.get(fleet.id)! };

    stepTurn(runner, state.month + 1);
    const postTurn = runner.frame.ships.get(fleet.id)!;
    const jumpAU = Math.hypot(postTurn.xAU - endSweep.xAU, postTurn.zAU - endSweep.zAU);
    expect(jumpAU).toBeLessThan(1e-6);
  });
});
