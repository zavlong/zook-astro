import { describe, expect, it } from 'vitest';
import { dispatchColonizeTile, previewColonizeDispatch } from './colonization';
import { evaluateDomeHostilityAndTech } from './domeMechanics';
import { evaluateAirlessTileThermal, evaluateBodyAccess, isAirlessBody } from './habitabilityRules';
import { createInitialGameState } from './initialState';
import { evaluateTileClaimReachability } from './tileReachability';

describe('Airless World Colonization (Per-Tile Thermal Gate)', () => {
  it('decouples Mercury from global T_surf lock and unlocks polar/PSR tiles at starting tech', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const mercury = state.bodies.find((b) => b.name === 'Mercury')!;
    expect(isAirlessBody(mercury)).toBe(true);
    expect(mercury.surfaceTempK).toBeGreaterThan(432); // Exceeds Act I global ceiling

    // Global body access MUST allow colonization as long as >= 1 tile meets current thermal tech
    const access = evaluateBodyAccess(
      mercury,
      state.homeworldTempK,
      state.homeworldPressureBar,
      player.unlockedTechs
    );
    expect(access.isAirlessPerTile).toBe(true);
    expect(access.canGround).toBe(true);
    expect(access.eligibleTileCount!).toBeGreaterThan(0);
    expect(access.earlyPolarTileCount!).toBeGreaterThan(0);
    expect(access.eligibleTileCount!).toBeLessThan(access.totalLandTileCount!);
    expect(access.unlockActLabel).toBe('Polar / PSR');

    // Polar / PSR tile: Tier 1 early dome, claimable & colonizable at starting tech
    const polarTile = mercury.voronoiCells.find(
      (c) => !c.isOcean && Math.abs(c.lat) >= 65
    )!;
    expect(polarTile).toBeDefined();
    const polarThermal = evaluateAirlessTileThermal(
      polarTile,
      mercury,
      state.homeworldTempK,
      player.unlockedTechs
    );
    expect(polarThermal.tier).toBe(1);
    expect(polarThermal.zoneKind).toBe('polar_psr');
    expect(polarThermal.unlocked).toBe(true);
    expect(
      evaluateTileClaimReachability(mercury, polarTile, player.id, player.unlockedTechs, state.homeworldTempK).allowed
    ).toBe(true);
    expect(
      evaluateDomeHostilityAndTech(polarTile, mercury, state, player.unlockedTechs).unlocked
    ).toBe(true);
    expect(previewColonizeDispatch(state, player.id, mercury, polarTile).mode).not.toBe('blocked');

    // Equatorial subsolar dayside tile: locked at starting tech, unlocked with Cryo-Seals & Active Radiators
    const eqTile = mercury.voronoiCells.find(
      (c) => !c.isOcean && Math.abs(c.lat) < 25
    )!;
    expect(eqTile).toBeDefined();
    const eqLocked = evaluateAirlessTileThermal(
      eqTile,
      mercury,
      state.homeworldTempK,
      player.unlockedTechs
    );
    expect(eqLocked.tier).toBe(2);
    expect(eqLocked.zoneKind).toBe('extreme_dayside');
    expect(eqLocked.unlocked).toBe(false);
    expect(eqLocked.requiredTech).toBe('cryo_seals_radiators');
    expect(eqLocked.peakDayTempK).toBeGreaterThan(600);
    expect(eqLocked.usesSubsurfaceInsulation).toBe(true);
    expect(eqLocked.subsurfaceTempK).toBeLessThan(eqLocked.peakDayTempK);
    expect(
      evaluateTileClaimReachability(mercury, eqTile, player.id, player.unlockedTechs, state.homeworldTempK).allowed
    ).toBe(false);
    expect(
      evaluateDomeHostilityAndTech(eqTile, mercury, state, player.unlockedTechs).unlocked
    ).toBe(false);
    expect(previewColonizeDispatch(state, player.id, mercury, eqTile).mode).toBe('blocked');
    expect(dispatchColonizeTile(state, player.id, mercury.id, eqTile.id).mode).toBe('blocked');

    // Researching cryo_seals_radiators unlocks subsurface dayside habitats!
    const act2Techs = [...player.unlockedTechs, 'cryo_seals_radiators' as const];
    const eqUnlocked = evaluateAirlessTileThermal(eqTile, mercury, state.homeworldTempK, act2Techs);
    expect(eqUnlocked.unlocked).toBe(true);
    expect(
      evaluateTileClaimReachability(mercury, eqTile, player.id, act2Techs, state.homeworldTempK).allowed
    ).toBe(true);
    expect(
      evaluateDomeHostilityAndTech(eqTile, mercury, state, act2Techs).unlocked
    ).toBe(true);
  });

  it('keeps polar tiles open even if global T_surf > 2x T_home, while preserving Venus/Io locks', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const mercury = state.bodies.find((b) => b.name === 'Mercury')!;
    const venus = state.bodies.find((b) => b.name === 'Venus')!;
    const io = state.bodies.find((b) => b.name === 'Io')!;
    const moon = state.bodies.find((b) => b.name === 'Moon')!;

    // Synthetic extreme hot airless world (global T_surf = 620 K > 2 × 288 K) with cool polar crater
    const hotAirless = {
      ...mercury,
      id: 'hot-airless',
      name: 'Hot Airless',
      surfaceTempK: 620,
      pressureBar: 0,
      voronoiCells: [
        { ...mercury.voronoiCells[0], id: 'ha-pole', lat: 82, lon: 0, isOcean: false, climateTempK: 310 },
        { ...mercury.voronoiCells[0], id: 'ha-eq', lat: 0, lon: 0, isOcean: false, climateTempK: 660 },
      ],
    };
    const hotAccess = evaluateBodyAccess(
      hotAirless,
      state.homeworldTempK,
      state.homeworldPressureBar,
      player.unlockedTechs
    );
    expect(hotAccess.isAirlessPerTile).toBe(true);
    expect(hotAccess.canGround).toBe(true);
    expect(hotAccess.eligibleTileCount).toBe(1);
    expect(hotAccess.earlyPolarTileCount).toBe(1);

    // Venus (thick pressure) and Io (molten) stay locked as before
    expect(evaluateBodyAccess(venus, state.homeworldTempK, state.homeworldPressureBar, player.unlockedTechs).canGround).toBe(false);
    expect(evaluateBodyAccess(io, state.homeworldTempK, state.homeworldPressureBar, player.unlockedTechs).canGround).toBe(false);

    // Moon stays colonizable in Act I with per-tile airless metadata
    const moonAccess = evaluateBodyAccess(moon, state.homeworldTempK, state.homeworldPressureBar, player.unlockedTechs);
    expect(moonAccess.isAirlessPerTile).toBe(true);
    expect(moonAccess.canGround).toBe(true);
    expect(moonAccess.eligibleTileCount!).toBeGreaterThan(0);
  });
});
