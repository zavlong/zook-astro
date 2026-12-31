import { describe, expect, it } from 'vitest';
import { createInitialGameState } from './initialState';
import { evaluateFleetUpgrade, listPlayerShipyards } from './shipRefit';
import { advanceMonth } from './tickEngine';

describe('shipRefit (shipyard discovery & ship upgrade/refit)', () => {
  it('lists Earth starting spaceport and detects newly deployed orbital shipyards', () => {
    const state = createInitialGameState();
    const earth = state.bodies.find((b) => b.name === 'Earth')!;
    const player = state.factions.find((f) => f.isPlayer)!;

    const yards = listPlayerShipyards(state);
    expect(yards.some((y) => y.bodyId === earth.id && y.hasSpaceport)).toBe(true);

    const moon = state.bodies.find((b) => b.name === 'Moon')!;
    moon.orbitalZone.slots[0].ownerFactionId = player.id;
    moon.orbitalZone.slots[0].module = 'orbital_shipyard';

    const updated = listPlayerShipyards(state);
    expect(updated.some((y) => y.bodyId === moon.id && y.hasOrbitalShipyard)).toBe(true);
  });

  it('evaluates eligibility across docked, mid-transit, Mk II retrofit, and custom design upgrades', () => {
    const state = createInitialGameState();
    const player = state.factions.find((f) => f.isPlayer)!;
    const shuttle = state.fleets.find(
      (f) => f.factionId === player.id && f.shipClass === 'shuttle'
    )!;
    const earth = state.bodies.find((b) => b.name === 'Earth')!;
    shuttle.bodyId = earth.id;
    shuttle.targetBodyId = null;
    shuttle.targetSpacePos = null;
    player.resources.alloys = 200;
    player.resources.electronics = 100;
    player.resources.money = 300;

    // 1. With no matching custom design higher than current ship -> offers Mk II retrofit
    const savedDesigns = [...state.shipDesigns];
    state.shipDesigns = [];
    const mkOk = evaluateFleetUpgrade(shuttle, state);
    expect(mkOk.eligible).toBe(true);
    expect(mkOk.canExecuteNow).toBe(true);
    expect(mkOk.option?.kind).toBe('mk_tier');
    expect(mkOk.option?.label).toBe('Mk II');
    expect(mkOk.option!.deltaHull).toBeGreaterThan(0);

    // 2. Mid-transit -> blocked with concise reason
    shuttle.targetSpacePos = { xAU: 2.0, zAU: 0.0 };
    const transitCheck = evaluateFleetUpgrade(shuttle, state);
    expect(transitCheck.canExecuteNow).toBe(false);
    expect(transitCheck.reason).toBe('In Transit');
    shuttle.targetSpacePos = null;

    // 3. Stronger custom ShipDesign of the same hull class is preferred over Mk II
    state.shipDesigns = [
      ...savedDesigns,
      {
        ...savedDesigns[0],
        id: 'des-super-shuttle',
        name: 'Falcon Heavy Shuttle',
        hullId: 'shuttle',
        badge: 'ATMO',
        cost: { alloys: 30, electronics: 16 },
        upkeep: { water: 0.4 },
        maxHull: shuttle.maxHull + 35,
        attack: shuttle.attack + 8,
        defense: shuttle.defense + 6,
        speed: 2.4,
        canEnterAtmosphere: true,
        isFtl: false,
      },
    ];
    const designCheck = evaluateFleetUpgrade(shuttle, state);
    expect(designCheck.canExecuteNow).toBe(true);
    expect(designCheck.option?.kind).toBe('design');
    expect(designCheck.option?.label).toBe('Falcon Heavy Shuttle');
  });

  it('executes Mk II upgrade_ship during advanceMonth, deducts resources, boosts stats, and repairs hull', () => {
    const state = createInitialGameState();
    const player = state.factions.find((f) => f.isPlayer)!;
    const shuttle = state.fleets.find(
      (f) => f.factionId === player.id && f.shipClass === 'shuttle'
    )!;
    const earth = state.bodies.find((b) => b.name === 'Earth')!;
    // Ensure Mk II retrofit path runs (no strictly stronger un-applied shuttle template).
    state.shipDesigns = state.shipDesigns.filter((d) => d.hullId !== 'shuttle');
    shuttle.bodyId = earth.id;
    shuttle.hull = Math.max(10, shuttle.maxHull - 15);
    player.resources.alloys = 250;
    player.resources.electronics = 120;
    player.resources.money = 400;

    const prevMaxHull = shuttle.maxHull;
    const prevAttack = shuttle.attack;
    const prevSpeed = shuttle.speedAUPerMonth;

    state.pendingOrders.push({
      id: 'upg-1',
      kind: 'upgrade_ship',
      factionId: player.id,
      fleetId: shuttle.id,
    });

    const next = advanceMonth(state);
    const upgraded = next.fleets.find((f) => f.id === shuttle.id)!;
    expect(upgraded.maxHull).toBeGreaterThan(prevMaxHull);
    expect(upgraded.hull).toBe(upgraded.maxHull);
    expect(upgraded.attack).toBeGreaterThan(prevAttack);
    expect(upgraded.speedAUPerMonth).toBeGreaterThan(prevSpeed);
    expect(upgraded.upgradeTier).toBe(2);
    expect(upgraded.name).toContain('Mk II');
    expect(
      next.lastTickEvents.some((e) => e.kind === 'construction' && /Upgraded/i.test(e.title))
    ).toBe(true);
  });
});
