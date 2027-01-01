import { describe, expect, it } from 'vitest';
import { getResourceCargoMassT } from './catalog';
import { getPinJobRequirement } from './colonyProgression';
import { computeShipDesignStats } from './designerCatalog';
import { runMonthlyEconomy } from './economyTick';
import {
  evaluateEarthDistrictUpgrade,
  isEarthSpaceInfraDistrict,
  isEarthSpaceInfraPin,
  upgradeEarthDistrictInPlace,
} from './homeworldRules';
import { createInitialGameState } from './initialState';
import { queueOrderWithUpfrontCost } from './orderEscrow';
import { placeSimCityPinWithEscrow } from './simCityEngine';
import { evaluateTileClaimReachability } from './tileReachability';
import { evaluateTradeRoute } from './tradeRoutes';

describe('Phase 1: De-Emphasizing Earth (Saturation Cap, Upgrades, Sovereign Nations & Cargo Mass)', () => {
  it('populates every non-ocean Earth tile as owned or built-up sovereign nation and blocks direct claims', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const earth = state.bodies.find((b) => b.isHomeworld)!;

    const landCells = earth.voronoiCells.filter((c) => !c.isOcean);
    const unownedLand = landCells.filter((c) => !c.ownerFactionId);
    expect(unownedLand.length).toBeGreaterThan(0);

    // Every single non-ocean Earth tile is developed with a mature Tier 1 district!
    for (const c of landCells) {
      expect(c.district).toBeTruthy();
      expect(c.districtUpgradeLevel).toBe(1);
    }
    for (const u of unownedLand) {
      expect(u.isUnalignedSovereign).toBe(true);
      const reach = evaluateTileClaimReachability(earth, u, player.id, player.unlockedTechs);
      expect(reach.allowed).toBe(false);
      expect(reach.reason).toContain('Sovereign Earth nation');
      const blocked = queueOrderWithUpfrontCost(state, player.id, {
        kind: 'claim_tile',
        bodyId: earth.id,
        cellId: u.id,
      });
      expect(blocked).toBe(state);
    }
  });

  it('caps new builds on Earth to Space Infrastructure while blocking terrestrial builds & SimCity pins', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    const ownedCity = earth.voronoiCells.find((c) => c.ownerFactionId === player.id)!;
    ownedCity.district = null;

    expect(isEarthSpaceInfraDistrict('landing_pad')).toBe(true);
    expect(isEarthSpaceInfraDistrict('spaceport')).toBe(true);
    expect(isEarthSpaceInfraDistrict('alloys')).toBe(false);
    expect(isEarthSpaceInfraPin('landing_pad')).toBe(true);
    expect(isEarthSpaceInfraPin('residential_brush')).toBe(false);

    // Blocked: new terrestrial districts on Earth
    expect(
      queueOrderWithUpfrontCost(state, player.id, {
        kind: 'build_district',
        bodyId: earth.id,
        cellId: ownedCity.id,
        district: 'alloys',
      })
    ).toBe(state);
    expect(
      queueOrderWithUpfrontCost(state, player.id, {
        kind: 'build_district',
        bodyId: earth.id,
        cellId: ownedCity.id,
        district: 'extraction',
      })
    ).toBe(state);

    // Allowed: new Space Infrastructure on Earth
    const withPad = queueOrderWithUpfrontCost(state, player.id, {
      kind: 'build_district',
      bodyId: earth.id,
      cellId: ownedCity.id,
      district: 'landing_pad',
    });
    expect(withPad.pendingOrders.length).toBe(state.pendingOrders.length + 1);

    // SimCity pin enforcement: blocks terrestrial pins on Earth
    const pinBlocked = placeSimCityPinWithEscrow(
      state,
      player.id,
      earth.id,
      ownedCity.id,
      'alloy_foundry',
      ownedCity.dir,
      0.01,
      637100
    );
    expect(pinBlocked.ok).toBe(false);
    expect(pinBlocked.reason).toContain('Earth terrestrial cap');
  });

  it('supports tech-gated in-place Earth facility upgrades that ignore the terrestrial cap and boost yield +35%', () => {
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    const researchCity = earth.voronoiCells.find(
      (c) => c.ownerFactionId === player.id && c.district === 'urban_research'
    )!;
    expect(researchCity).toBeDefined();

    // Locked before required tech (`orbital_optics`)
    const before = evaluateEarthDistrictUpgrade(researchCity, earth, player, state)!;
    expect(before.currentLevel).toBe(1);
    expect(before.nextLevel).toBe(2);
    expect(before.techUnlocked).toBe(false);
    expect(upgradeEarthDistrictInPlace(state, player.id, earth.id, researchCity.id).upgraded).toBe(false);

    // Unlock tech & upgrade in place!
    player.unlockedTechs.push('orbital_optics');
    const baselineCopy = structuredClone(state);
    const upgRes = upgradeEarthDistrictInPlace(state, player.id, earth.id, researchCity.id);
    expect(upgRes.upgraded).toBe(true);
    const upgCell = upgRes.state.bodies
      .find((b) => b.id === earth.id)!
      .voronoiCells.find((c) => c.id === researchCity.id)!;
    expect(upgCell.districtUpgradeLevel).toBe(2);

    // Verify upgraded Earth city delivers strictly higher research flow in monthly economy tick!
    runMonthlyEconomy(baselineCopy);
    runMonthlyEconomy(upgRes.state);
    const basePhys = baselineCopy.factions.find((f) => f.isPlayer)!.researchPerMonth.physics;
    const upgPhys = upgRes.state.factions.find((f) => f.isPlayer)!.researchPerMonth.physics;
    expect(upgPhys).toBeGreaterThan(basePhys);
  });

  it('organically favors compact high-tech exports via regular cargo mass & labor requirements', () => {
    // Physical cargo mass: Electronics (0.15 t/u) << Water (1.0 t/u) & Metals (1.25 t/u)
    expect(getResourceCargoMassT('electronics')).toBeLessThan(getResourceCargoMassT('polymers'));
    expect(getResourceCargoMassT('polymers')).toBeLessThan(getResourceCargoMassT('water'));
    expect(getResourceCargoMassT('water')).toBeLessThan(getResourceCargoMassT('metals'));

    // Precision manufacturing & research require far more labor than automated mining/solar
    expect(getPinJobRequirement({ id: 't-elec', kind: 'electronics_fab', areaKm2: 0 }, { isHomeworld: false })).toBeGreaterThan(
      getPinJobRequirement({ id: 't-mine', kind: 'mining_rig', areaKm2: 4 }, { isHomeworld: false }) * 4
    );
    expect(getPinJobRequirement({ id: 't-poly', kind: 'polymer_plant', areaKm2: 0 }, { isHomeworld: false })).toBeGreaterThan(
      getPinJobRequirement({ id: 't-solar', kind: 'solar_brush', areaKm2: 4 }, { isHomeworld: false }) * 10
    );

    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    const moon = state.bodies.find((b) => b.name === 'Moon')!;
    const earthPort = earth.voronoiCells.find((c) => c.ownerFactionId === player.id && c.district === 'spaceport')!;
    const moonCell = moon.voronoiCells.find((c) => !c.isOcean)!;
    moonCell.ownerFactionId = player.id;
    moonCell.district = 'landing_pad';

    const chemShuttle = computeShipDesignStats(
      'shuttle',
      { propulsion: 'hydrox_bell', power: 'pv_wing', cargo: 'payload_pod', sensors: 'optical_mast', weapons: 'whipple_plate' },
      'ChemShuttle',
      'des-chem-mass'
    );
    state.shipDesigns.push(chemShuttle);

    // Same rocket, same Δv, same Earth->Moon route: bulk Water = Net Negative; compact Electronics = Net Positive!
    const bulkWaterEv = evaluateTradeRoute(
      {
        factionId: player.id,
        origin: { bodyId: earth.id, cellId: earthPort.id, kind: 'tile' },
        destination: { bodyId: moon.id, cellId: moonCell.id, kind: 'tile' },
        resources: ['water'],
        preferredDesignId: chemShuttle.id,
        assignedFleetIds: [],
      },
      state
    );
    const elecEv = evaluateTradeRoute(
      {
        factionId: player.id,
        origin: { bodyId: earth.id, cellId: earthPort.id, kind: 'tile' },
        destination: { bodyId: moon.id, cellId: moonCell.id, kind: 'tile' },
        resources: ['electronics'],
        preferredDesignId: chemShuttle.id,
        assignedFleetIds: [],
      },
      state
    );
    expect(bulkWaterEv.roundTripFuelBurnUnits).toBeCloseTo(elecEv.roundTripFuelBurnUnits, 1); // Same Δv fuel math!
    expect(elecEv.cargoCapacityUnits).toBeGreaterThan(bulkWaterEv.cargoCapacityUnits * 5); // ~6.7× more units!
    expect(bulkWaterEv.netNegativeFuelWarning).toBe(true);
    expect(elecEv.netNegativeFuelWarning).toBe(false);
  });
});
