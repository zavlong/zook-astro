import { describe, expect, it } from 'vitest';
import {
  STATION_BAY_BY_ID,
  computeStationDesignStats,
  createDefaultStationDesigns,
} from './designerCatalog';
import {
  STATION_CORE_DEFS,
  computeAutoMatchRpm,
  computeSpinGravityG,
  computeStationExpansionDelta,
  evaluateCoriolisComfort,
  evaluateStationHabitat,
} from './stationHabitat';
import { createInitialGameState } from './initialState';
import { advanceMonth } from './tickEngine';

describe('stationHabitat (Phase 2 Cores, Spin-G, Multi-Bay Economy & Live Expansion)', () => {
  it('computes accurate spin gravity (g = w^2 r / 9.80665) and Auto-Match RPM', () => {
    const r = 500;
    const rpmFor1g = computeAutoMatchRpm(r, 1.0);
    const g = computeSpinGravityG(r, rpmFor1g);
    expect(g).toBeGreaterThanOrEqual(0.99);
    expect(g).toBeLessThanOrEqual(1.01);

    const rLarge = 1200;
    const rpmLarge = computeAutoMatchRpm(rLarge, 1.0);
    expect(rpmLarge).toBeLessThan(rpmFor1g);
    expect(computeSpinGravityG(rLarge, rpmLarge)).toBeGreaterThanOrEqual(0.99);
    expect(computeSpinGravityG(rLarge, rpmLarge)).toBeLessThanOrEqual(1.01);
  });

  it('classifies Coriolis comfort boundaries and Aerostat natural gravity', () => {
    expect(evaluateCoriolisComfort(1.2).rating).toBe('optimal');
    expect(evaluateCoriolisComfort(2.0).rating).toBe('optimal');
    expect(evaluateCoriolisComfort(3.0).rating).toBe('mild');
    expect(evaluateCoriolisComfort(5.0).rating).toBe('severe');

    const optimal = evaluateStationHabitat({
      chassis: 'stanford_torus',
      bays: ['habitation_ring', 'hydroponics'],
      spinRadiusM: 500,
      spinRpm: 1.34,
      homeworldGravityG: 1.0,
    });
    const harsh = evaluateStationHabitat({
      chassis: 'orbital',
      bays: ['habitation_ring'],
      spinRadiusM: 60,
      spinRpm: 5.5,
      homeworldGravityG: 1.0,
    });
    expect(optimal.habitability).toBeGreaterThan(harsh.habitability);
    expect(optimal.isHabitatColony).toBe(true);

    const aero = evaluateStationHabitat({
      chassis: 'aerostat',
      bays: ['habitation_ring', 'gas_scoop'],
      hostBodyGravityG: 0.9,
      homeworldGravityG: 1.0,
    });
    expect(aero.coriolisRating).toBe('natural');
    expect(aero.effectiveG).toBeCloseTo(0.9, 2);
  });

  it('supports all 4 station cores with distinct bay limits and multi-bay rollups', () => {
    expect(STATION_CORE_DEFS.orbital.maxBays).toBe(4);
    expect(STATION_CORE_DEFS.stanford_torus.maxBays).toBe(6);
    expect(STATION_CORE_DEFS.oneill_cylinder.maxBays).toBe(8);
    expect(STATION_CORE_DEFS.aerostat.maxBays).toBe(3);

    const torus = computeStationDesignStats(
      'stanford_torus',
      ['habitation_ring', 'hydroponics', 'research_biodome', 'solar_radiator'],
      'Test Torus',
      'test-torus',
      { spinRadiusM: 600, spinRpm: computeAutoMatchRpm(600, 1.0) }
    );
    expect(torus.bays.length).toBe(4);
    expect(torus.habitat!.popCap).toBeGreaterThan(60_000);
    expect(torus.research.biology).toBeGreaterThanOrEqual(6);
    expect(torus.outputs.energy).toBeGreaterThanOrEqual(6);

    const defaults = createDefaultStationDesigns();
    expect(defaults.some((d) => d.chassis === 'stanford_torus')).toBe(true);
  });

  it('builds a Stanford Torus habitat, seeds population, grows & executes live delta expansion', () => {
    let state = createInitialGameState({ seed: 42 });
    const player = state.factions.find((f) => f.isPlayer)!;
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    // Give Earth depot plenty of resources so build & expansion execute cleanly
    for (const c of earth.voronoiCells) {
      if (c.ownerFactionId === player.id && c.localStockpile) {
        c.localStockpile.alloys = 500;
        c.localStockpile.polymers = 500;
        c.localStockpile.electronics = 500;
        c.localStockpile.water = 500;
        c.localStockpile.money = 500;
        c.localStockpile.food = 500;
        c.localStockpile.energy = 500;
      }
    }

    const openSlot = earth.orbitalZone.slots.find((s) => !s.ownerFactionId)!;
    const torus = computeStationDesignStats(
      'stanford_torus',
      ['habitation_ring', 'hydroponics'],
      'Earth High Wheel',
      'custom-torus-1',
      { spinRadiusM: 500, spinRpm: 1.34 }
    );

    state.pendingOrders.push({
      id: 'ord-build-torus',
      kind: 'build_orbital',
      factionId: player.id,
      bodyId: earth.id,
      slotIndex: openSlot.slotIndex,
      module: 'trade_hub',
      roleIcon: torus.roleIcon,
      designName: torus.name,
      designId: torus.id,
      chassis: torus.chassis,
      bays: [...torus.bays],
      spinRadiusM: torus.spinRadiusM,
      spinRpm: torus.spinRpm,
    });

    // Advance until built (buildMonths ~6)
    for (let i = 0; i < 8; i++) {
      state = advanceMonth(state);
    }

    const builtSlot = state.bodies
      .find((b) => b.id === earth.id)!
      .orbitalZone.slots[openSlot.slotIndex];
    expect(builtSlot.chassis).toBe('stanford_torus');
    expect(builtSlot.construction).toBeNull();
    expect(builtSlot.population ?? 0).toBeGreaterThanOrEqual(10_000);
    const popAfterBuild = builtSlot.population!;

    // Compute delta for adding 1 research_biodome (should NOT re-bill existing bays!)
    const expandedDesign = computeStationDesignStats(
      'stanford_torus',
      ['habitation_ring', 'hydroponics', 'research_biodome'],
      'Earth High Wheel Mk II',
      'custom-torus-2',
      { spinRadiusM: 500, spinRpm: 1.34 }
    );
    const delta = computeStationExpansionDelta(
      builtSlot,
      expandedDesign,
      (id) => STATION_BAY_BY_ID[id]?.cost
    );
    expect(delta.hasChanges).toBe(true);
    expect(delta.addedBays).toEqual(['research_biodome']);
    expect(delta.deltaCost.alloys).toBe(STATION_BAY_BY_ID.research_biodome.cost.alloys);
    expect(delta.deltaMonths).toBe(1);

    state.pendingOrders.push({
      id: 'ord-expand-torus',
      kind: 'expand_station',
      factionId: player.id,
      bodyId: earth.id,
      slotKind: 'orbital',
      slotIndex: openSlot.slotIndex,
      targetDesignId: expandedDesign.id,
      targetDesignName: expandedDesign.name,
      targetChassis: expandedDesign.chassis,
      targetBays: [...expandedDesign.bays],
      targetSpinRadiusM: expandedDesign.spinRadiusM,
      targetSpinRpm: expandedDesign.spinRpm,
    });

    state = advanceMonth(state);
    state = advanceMonth(state);
    const afterExp = state.bodies
      .find((b) => b.id === earth.id)!
      .orbitalZone.slots[openSlot.slotIndex];
    expect(afterExp.bays).toContain('research_biodome');
    expect(afterExp.expansion).toBeNull();
    expect(afterExp.population!).toBeGreaterThan(popAfterBuild);
  });
});
