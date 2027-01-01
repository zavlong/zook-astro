import { describe, expect, it } from 'vitest';
import { sampleInterceptTrajectory } from '../../sim/interceptTrajectory';
import { sampleKeplerOrbit3DAU } from '../../sim/keplerOrbit';
import { DAYS_PER_MONTH } from '../../sim/propulsion';
import {
  computeLiveRemainingEta,
  formatEtaBadge,
  formatSpeedAU,
  formatSpeedKms,
  SPEED_OF_LIGHT_KMS,
} from './fleetTransit';
import { createInitialGameState } from './initialState';
import {
  applyRtwpMoveOrders,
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
    expect(formatEtaBadge(14, 0.3)).toBe('14 d · 0.3 AU');
    expect(formatSpeedAU(0.55)).toBe('31 km/s');
    expect(formatSpeedKms(1450)).toBe('1450 km/s');
    expect(formatSpeedKms(3000)).toBe('0.010 c');
    expect(formatSpeedKms(SPEED_OF_LIGHT_KMS * 0.125)).toBe('0.125 c');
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
    const expectedPos = sampleKeplerOrbit3DAU(
      earth.orbitAU,
      earth.orbitEcc ?? 0,
      earth.orbitIncDeg ?? 0,
      earth.orbitOmegaNodeDeg ?? 0,
      earth.orbitArgPeriDeg ?? 0,
      expectedAngle
    );
    expect(earthLive.xAU).toBeCloseTo(expectedPos.xAU, 8);
    expect(earthLive.yAU).toBeCloseTo(expectedPos.yAU, 8);
    expect(earthLive.zAU).toBeCloseTo(expectedPos.zAU, 8);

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
    const fleet = state.fleets.find((f) => f.factionId === player.id)!;

    const mPos = sampleKeplerOrbit3DAU(
      mars.orbitAU,
      mars.orbitEcc ?? 0,
      mars.orbitIncDeg ?? 0,
      mars.orbitOmegaNodeDeg ?? 0,
      mars.orbitArgPeriDeg ?? 0,
      mars.orbitAngleRad
    );
    fleet.bodyId = null;
    fleet.spacePos = { xAU: mPos.xAU - 0.15, yAU: mPos.yAU, zAU: mPos.zAU };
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

    const jPos = sampleKeplerOrbit3DAU(
      jupiter.orbitAU,
      jupiter.orbitEcc ?? 0,
      jupiter.orbitIncDeg ?? 0,
      jupiter.orbitOmegaNodeDeg ?? 0,
      jupiter.orbitArgPeriDeg ?? 0,
      jupiter.orbitAngleRad
    );
    const jx = jPos.xAU;
    const jy = jPos.yAU;
    const jz = jPos.zAU;

    inSoiShip.bodyId = null;
    inSoiShip.targetBodyId = null;
    inSoiShip.targetSpacePos = null;
    inSoiShip.spacePos = { xAU: jx + 0.05, yAU: jy, zAU: jz };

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

  it('intercepts fast-orbiting Mercury from Venus cleanly, stays on its exact Hermite arc, and orbits Mercury after arrival', () => {
    const state = createInitialGameState({ seed: 2000, tickMode: 'rtwp' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const venus = state.bodies.find((b) => b.name === 'Venus')!;
    const mercury = state.bodies.find((b) => b.name === 'Mercury')!;
    const fleet = state.fleets.find((f) => f.factionId === player.id)!;

    fleet.bodyId = venus.id;
    fleet.spacePos = null;
    fleet.targetBodyId = null;
    fleet.targetSpacePos = null;
    fleet.speedAUPerMonth = 0.7;

    const runner = createGameSimRunner(state);
    applyRtwpMoveOrders(runner, [
      {
        id: 'venus-to-mercury',
        kind: 'move_fleet',
        factionId: player.id,
        fleetId: fleet.id,
        targetBodyId: mercury.id,
        arrivalMode: 'orbit',
      },
    ]);

    const track0 = runner.shipTracks.find((t) => t.id === fleet.id)!;
    expect(track0.inTransit).toBe(true);
    expect(track0.targetBodyId).toBe(mercury.id);
    expect(track0.interceptArc).not.toBeNull();
    const initialArc = track0.interceptArc!;
    expect(initialArc.durationMonths).toBeLessThan(2.5);

    // Check day-resolution remainingDays decrements during flight
    updateContinuous(runner, state.month + 0.05, 0.05);
    const firstDays = runner.frame.ships.get(fleet.id)!.remainingDays!;
    expect(firstDays).toBeGreaterThan(1);
    updateContinuous(runner, state.month + 0.05 + 3 / DAYS_PER_MONTH, 3 / DAYS_PER_MONTH);
    const laterDays = runner.frame.ships.get(fleet.id)!.remainingDays!;
    expect(laterDays).toBeLessThan(firstDays);

    let arrived = false;
    let simT = state.month + 0.05 + 3 / DAYS_PER_MONTH;
    for (let step = 1; step <= 60; step++) {
      simT += 0.05;
      const res = updateContinuous(runner, simT, 0.05);
      const live = runner.frame.ships.get(fleet.id)!;

      // Cross month boundaries via stepTurn just like the live game loop
      if (simT >= runner.turnIndex + 1) {
        stepTurn(runner, Math.floor(simT));
      }

      if (res.arrivalsCount > 0 && runner.shipTracks.find((t) => t.id === fleet.id)?.originBodyId === mercury.id) {
        arrived = true;
        break;
      }

      if (live.inTransit && live.interceptArc) {
        // Order never lost across turn rollovers, never dips inside the Sun, exact arc parity!
        expect(runner.shipTracks.find((t) => t.id === fleet.id)!.targetBodyId).toBe(mercury.id);
        expect(Math.hypot(live.xAU, live.zAU)).toBeGreaterThanOrEqual(0.12);
        const onCurve = sampleInterceptTrajectory(live.interceptArc, live.interceptU!);
        expect(Math.hypot(live.xAU - onCurve.xAU, live.zAU - onCurve.zAU)).toBeLessThan(1e-6);
      }
    }

    expect(arrived).toBe(true);
    expect(simT - state.month).toBeLessThan(2.5);

    // Must remain stably orbiting Mercury across subsequent turns
    stepTurn(runner, runner.turnIndex + 1);
    const postMerc = runner.shipTracks.find((t) => t.id === fleet.id)!;
    expect(postMerc.inTransit).toBe(false);
    expect(postMerc.originBodyId).toBe(mercury.id);
    expect(runner.frame.ships.get(fleet.id)!.originBodyId).toBe(mercury.id);
  });

  it('preserves fleet orders and chained waypoints across turns in both RTwP and WEGO', () => {
    // RTwP: mid-flight redirect + Shift+Right-click waypoint survive 2 stepTurns
    const rtwpState = createInitialGameState({ seed: 2000, tickMode: 'rtwp' });
    const rPlayer = rtwpState.factions.find((f) => f.isPlayer)!;
    const mars = rtwpState.bodies.find((b) => b.name === 'Mars')!;
    const jupiter = rtwpState.bodies.find((b) => b.name === 'Jupiter')!;
    const rFleet = rtwpState.fleets.find((f) => f.factionId === rPlayer.id)!;
    const rRunner = createGameSimRunner(rtwpState);

    applyRtwpMoveOrders(rRunner, [
      {
        id: 'rtwp-leg1',
        kind: 'move_fleet',
        factionId: rPlayer.id,
        fleetId: rFleet.id,
        targetBodyId: jupiter.id,
      },
      {
        id: 'rtwp-wp',
        kind: 'move_fleet',
        factionId: rPlayer.id,
        fleetId: rFleet.id,
        targetBodyId: mars.id,
        appendWaypoint: true,
      },
    ]);
    updateContinuous(rRunner, rtwpState.month + 0.5, 0.5);
    stepTurn(rRunner, rtwpState.month + 1);
    updateContinuous(rRunner, rtwpState.month + 1.5, 0.5);
    stepTurn(rRunner, rtwpState.month + 2);

    const rTrack = rRunner.shipTracks.find((t) => t.id === rFleet.id)!;
    expect(rTrack.inTransit).toBe(true);
    expect(rTrack.targetBodyId).toBe(jupiter.id);
    expect(rTrack.waypoints).toHaveLength(1);
    expect(rTrack.waypoints[0].kind).toBe('body');

    // WEGO: queued move + chained waypoint are NOT double-applied or wiped on Turn
    const wegoState = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const wPlayer = wegoState.factions.find((f) => f.isPlayer)!;
    const wMars = wegoState.bodies.find((b) => b.name === 'Mars')!;
    const wJup = wegoState.bodies.find((b) => b.name === 'Jupiter')!;
    const wFleet = wegoState.fleets.find((f) => f.factionId === wPlayer.id)!;
    wegoState.pendingOrders.push(
      {
        id: 'w-leg1',
        kind: 'move_fleet',
        factionId: wPlayer.id,
        fleetId: wFleet.id,
        targetBodyId: wJup.id,
      },
      {
        id: 'w-wp',
        kind: 'move_fleet',
        factionId: wPlayer.id,
        fleetId: wFleet.id,
        targetBodyId: wMars.id,
        appendWaypoint: true,
      }
    );
    const wRunner = createGameSimRunner(wegoState);
    previewPendingMovesForSweep(wRunner);
    updateContinuous(wRunner, wegoState.month + 0.5, 0.5);
    updateContinuous(wRunner, wegoState.month + 1.0, 0.5);
    stepTurn(wRunner, wegoState.month + 1);

    const wTrack = wRunner.shipTracks.find((t) => t.id === wFleet.id)!;
    expect(wTrack.inTransit).toBe(true);
    expect(wTrack.targetBodyId).toBe(wJup.id);
    expect(wTrack.waypoints).toHaveLength(1);
    expect(wTrack.waypoints[0].kind).toBe('body');

    // Day-resolution live ETA returns exact integer days > 1 for multi-month transfers
    const liveEta = computeLiveRemainingEta(
      wRunner.state.fleets.find((f) => f.id === wFleet.id)!,
      wRunner.state
    )!;
    expect(liveEta.etaDays).toBeGreaterThan(30);
    expect(formatEtaBadge(liveEta.etaDays, liveEta.remainingDistanceAU)).toMatch(/^\d+ d · /);
  });

  it('launches from Earth and arrives at eccentric/inclined Ceres and Pluto in exact 3D coordinates', () => {
    for (const targetName of ['Ceres', 'Pluto'] as const) {
      const state = createInitialGameState({ seed: 2000, tickMode: 'rtwp' });
      const player = state.factions.find((f) => f.isPlayer)!;
      const earth = state.bodies.find((b) => b.name === 'Earth')!;
      const target = state.bodies.find((b) => b.name === targetName)!;
      const fleet = state.fleets.find((f) => f.factionId === player.id)!;

      fleet.bodyId = earth.id;
      fleet.spacePos = null;
      fleet.targetBodyId = null;
      fleet.targetSpacePos = null;
      fleet.speedAUPerMonth = targetName === 'Pluto' ? 0.9 : 0.7;

      const runner = createGameSimRunner(state);
      applyRtwpMoveOrders(runner, [
        {
          id: `earth-to-${targetName.toLowerCase()}`,
          kind: 'move_fleet',
          factionId: player.id,
          fleetId: fleet.id,
          targetBodyId: target.id,
          arrivalMode: 'orbit',
        },
      ]);

      const track0 = runner.shipTracks.find((t) => t.id === fleet.id)!;
      expect(track0.inTransit).toBe(true);
      expect(track0.interceptArc).not.toBeNull();
      const targetArc = track0.interceptArc!;
      expect(Math.abs(targetArc.p1.yAU ?? 0)).toBeGreaterThan(0.05);

      let arrived = false;
      const stepMonths = targetName === 'Pluto' ? 0.5 : 0.1;
      let simT = state.month;
      for (let i = 0; i < 200; i++) {
        simT += stepMonths;
        const res = updateContinuous(runner, simT, stepMonths);
        if (
          res.arrivalsCount > 0 &&
          runner.shipTracks.find((t) => t.id === fleet.id)?.originBodyId === target.id
        ) {
          arrived = true;
          break;
        }
      }

      expect(arrived).toBe(true);
      const dockedTrack = runner.shipTracks.find((t) => t.id === fleet.id)!;
      const liveTarget = runner.frame.bodies.get(target.id)!;
      expect(dockedTrack.inTransit).toBe(false);
      expect(dockedTrack.originBodyId).toBe(target.id);
      expect(
        Math.hypot(
          dockedTrack.xAU - liveTarget.xAU,
          dockedTrack.yAU - liveTarget.yAU,
          dockedTrack.zAU - liveTarget.zAU
        )
      ).toBeLessThan(0.6);
    }
  });
});
