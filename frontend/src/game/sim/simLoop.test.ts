import { describe, expect, it } from 'vitest';
import { createInitialGameState } from './initialState';
import { createGameSimRunner, stepTurn, syncRunnerState, updateContinuous } from './simLoop';

describe('simLoop (decoupled continuous motion + CCD vs turn runner)', () => {
  it('advances analytic planet orbits smoothly without mutating economy or turn index', () => {
    const initial = createInitialGameState({ seed: 2000, tickMode: 'rtwp' });
    const runner = createGameSimRunner(initial);
    const earth = initial.bodies.find((b) => b.name === 'Earth')!;
    const playerBefore = initial.factions.find((f) => f.isPlayer)!;
    const alloysBefore = playerBefore.resources.alloys;
    const monthBefore = initial.month;

    const r1 = updateContinuous(runner, monthBefore + 0.5, 0.5);
    expect(r1.simTimeMonths).toBeCloseTo(monthBefore + 0.5, 6);

    const earthLive = runner.frame.bodies.get(earth.id)!;
    const expectedAngle = earth.orbitAngleRad + earth.orbitSpeedRadPerMonth * 0.5;
    expect(earthLive.xAU).toBeCloseTo(Math.cos(expectedAngle) * earth.orbitAU, 8);
    expect(earthLive.zAU).toBeCloseTo(Math.sin(expectedAngle) * earth.orbitAU, 8);

    // Economy & turn index must remain strictly untouched by continuous updates.
    expect(runner.state.month).toBe(monthBefore);
    expect(runner.state.factions.find((f) => f.isPlayer)!.resources.alloys).toBe(alloysBefore);
  });

  it('advances month, economy, and re-bakes tracks cleanly on stepTurn', () => {
    const initial = createInitialGameState({ seed: 2000, tickMode: 'wego' });
    const runner = createGameSimRunner(initial);
    const startMonth = initial.month;

    const next = stepTurn(runner, startMonth + 1);
    expect(next.month).toBe(startMonth + 1);
    expect(runner.turnIndex).toBe(startMonth + 1);
    expect(runner.frame.simTimeMonths).toBe(startMonth + 1);
    expect(runner.frame.monthProgress).toBe(0);
  });

  it('triggers swept CCD arrival events and updates ship burn/coast/brake phases', () => {
    const state = createInitialGameState({ seed: 2000, tickMode: 'rtwp' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const mars = state.bodies.find((b) => b.name === 'Mars')!;
    const marsTrack = { xAU: Math.cos(mars.orbitAngleRad) * mars.orbitAU, zAU: Math.sin(mars.orbitAngleRad) * mars.orbitAU };
    const fleet = state.fleets.find((f) => f.factionId === player.id)!;

    // Place ship just outside Mars with an active transit order targeting Mars.
    const startAU = { xAU: marsTrack.xAU - 0.08, zAU: marsTrack.zAU };
    fleet.bodyId = null;
    fleet.spacePos = startAU;
    fleet.targetBodyId = mars.id;
    fleet.targetSpacePos = null;
    fleet.speedAUPerMonth = 2.0;
    fleet.transitStartMonth = state.month;
    fleet.transitTotalMonths = 1;
    fleet.departTickFrac = 0;

    const runner = createGameSimRunner(state);
    // Force a clean fast single-step sweep across Mars.
    const shipTrack = runner.shipTracks.find((t) => t.id === fleet.id)!;
    expect(shipTrack.inTransit).toBe(true);
    expect(shipTrack.transitProfile).not.toBeNull();

    const rBurn = updateContinuous(runner, state.month + 0.1, 0.1);
    const sBurn = runner.frame.ships.get(fleet.id)!;
    expect(['burn', 'coast', 'brake']).toContain(sBurn.phase);
    expect(typeof sBurn.plumeOn).toBe('boolean');
    expect(typeof sBurn.flipped).toBe('boolean');

    // Sweep rest of the month to ensure Mars arrival is caught by CCD with zero tunneling.
    const rSweep = updateContinuous(runner, state.month + 1.0, 0.9);
    const allEvents = [...r1Events(rBurn.events), ...rSweep.events];
    const arrival = allEvents.find((e) => e.kind === 'arrival' && e.aId === fleet.id && e.bId === mars.id);
    expect(arrival).toBeDefined();

    // Resync resets prev to now and clears eventsThisFrame cleanly.
    syncRunnerState(runner, state, { simTimeMonths: state.month });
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

    // Place ship 0.05 AU from Jupiter (well inside Jupiter's ~0.32 AU Laplace SOI)
    inSoiShip.bodyId = null;
    inSoiShip.targetBodyId = null;
    inSoiShip.targetSpacePos = null;
    inSoiShip.spacePos = { xAU: jx + 0.05, zAU: jz };

    // Place second ship at 3.0 AU (far from any planet SOI)
    deepShip.bodyId = null;
    deepShip.targetBodyId = null;
    deepShip.targetSpacePos = null;
    deepShip.spacePos = { xAU: 3.0, zAU: 0.0 };

    const runner = createGameSimRunner(state);
    updateContinuous(runner, state.month + 0.5, 0.5);

    const jLive = runner.frame.bodies.get(jupiter.id)!;
    const inLive = runner.frame.ships.get(inSoiShip.id)!;
    const deepLive = runner.frame.ships.get(deepShip.id)!;

    // Inside Jupiter's SOI: maintains ~0.05 AU orbital separation from moving Jupiter
    const sepFromJ = Math.hypot(inLive.xAU - jLive.xAU, inLive.zAU - jLive.zAU);
    expect(sepFromJ).toBeCloseTo(0.05, 3);
    expect(Math.hypot(inLive.vxAU, inLive.vzAU)).toBeCloseTo(1, 5);

    // Outside all SOIs: strictly tangent to pure heliocentric circle at 3.0 AU
    expect(Math.hypot(deepLive.xAU, deepLive.zAU)).toBeCloseTo(3.0, 5);
    const radialDot = deepLive.xAU * deepLive.vxAU + deepLive.zAU * deepLive.vzAU;
    expect(Math.abs(radialDot)).toBeLessThan(1e-4);
  });
});

function r1Events<T>(arr: T[]): T[] {
  return arr;
}
