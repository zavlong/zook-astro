import { describe, expect, it } from 'vitest';
import {
  AU_METERS,
  computeBestModeTransitProfile,
  computeInterstellarBrachistochrone,
  computeTransitProfile,
  SECONDS_PER_DAY,
} from '../../sim/propulsion';
import { DISTRICTS, ORBITAL_MODULES, RESOURCE_META } from './catalog';
import { computeShipDesignStats, SHIP_MODULES } from './designerCatalog';
import { runMonthlyEconomy } from './economyTick';
import { canBuildShipAtBody } from './habitabilityRules';
import { createInitialGameState } from './initialState';
import {
  canBuildDeadStarHarvester,
  canPerformInterstellarJump,
  evaluateFleetRefuelStatus,
  evaluateSurfaceTwrCapability,
  formatFuelManifestLabel,
  REFINING_RECIPES,
} from './propulsionFuel';
import { getFleetPropulsionSpec } from './fleetTransit';

describe('Starship Fuel Economy, 6 Propulsion Tiers, Multi-Thruster Stacking, Antimatter & Separate FTL', () => {
  it('defines exact 1:1 refining recipes, rare terrestrial gas, and non-mineable antimatter', () => {
    expect(REFINING_RECIPES.ice_electrolysis.inputResource).toBe('water');
    expect(REFINING_RECIPES.ice_electrolysis.outputs).toEqual({ gas: 0.5, oxygen: 0.5 });
    expect(REFINING_RECIPES.organics_cracking.inputResource).toBe('organics');
    expect(REFINING_RECIPES.organics_cracking.outputs).toEqual({ gas: 0.5, polymers: 0.5 });

    // District ratios match exact 1:1 split
    expect(DISTRICTS.electrolysis_refinery.inputs.water).toBe(4);
    expect(DISTRICTS.electrolysis_refinery.outputs.gas).toBe(2);
    expect(DISTRICTS.electrolysis_refinery.outputs.oxygen).toBe(2);
    expect(DISTRICTS.organics_cracker.inputs.organics).toBe(4);
    expect(DISTRICTS.organics_cracker.outputs.gas).toBe(2);
    expect(DISTRICTS.organics_cracker.outputs.polymers).toBe(2);

    // Terrestrial gas rare on Earth; antimatter starts at 0 and is absent from depositRichness
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    const player = state.factions.find((f) => f.isPlayer)!;
    expect(earth.depositRichness.gas).toBeLessThan(0.25);
    expect(player.resources.antimatter).toBe(0);
    expect('antimatter' in earth.depositRichness).toBe(false);
  });

  it('configures all 6 sublight engine tiers with distinct manifests and ~55h Sol->Pluto Antimatter transit', () => {
    const baseMods = { power: 'fission_bus', cargo: 'payload_pod', sensors: 'optical_mast', weapons: 'whipple_plate' };
    const hydrox = computeShipDesignStats('shuttle', { ...baseMods, propulsion: 'hydrox_bell' }, 'Hydrox');
    const methylox = computeShipDesignStats('shuttle', { ...baseMods, propulsion: 'chem_bell' }, 'Methylox');
    const ion = computeShipDesignStats('shuttle', { ...baseMods, propulsion: 'ion_hall' }, 'Ion');
    const ntr = computeShipDesignStats('shuttle', { ...baseMods, propulsion: 'ntr_core' }, 'NTR');
    const fusion = computeShipDesignStats('shuttle', { ...baseMods, propulsion: 'fusion_torch' }, 'Fusion');
    const am = computeShipDesignStats('shuttle', { ...baseMods, propulsion: 'antimatter_torch' }, 'AM', 'am-1', 600);

    // Hydrox vs Methylox: identical thrust/burn profile, swapping gas <-> organics
    expect(hydrox.totalThrustN).toBe(methylox.totalThrustN);
    expect(hydrox.fuelManifest).toEqual(['gas', 'oxygen', 'energy']);
    expect(methylox.fuelManifest).toEqual(['organics', 'oxygen', 'energy']);
    expect(hydrox.totalFuelConsumption?.gas).toBe(methylox.totalFuelConsumption?.organics);

    // Ion: very low burn, gated by nobleGases
    expect(ion.fuelManifest).toEqual(['gas', 'nobleGases', 'energy']);
    expect(ion.totalThrustN!).toBeLessThan(hydrox.totalThrustN!);
    expect(ion.totalFuelConsumption!.gas!).toBeLessThan(hydrox.totalFuelConsumption!.gas!);

    // NTR: drops Oxygen, adds Actinides
    expect(ntr.fuelManifest).toEqual(['gas', 'actinides', 'energy']);
    expect(ntr.fuelManifest).not.toContain('oxygen');

    // Fusion: pure Gas + higher Energy
    expect(fusion.fuelManifest).toEqual(['gas', 'energy']);
    expect(fusion.totalFuelConsumption!.energy!).toBeGreaterThan(ntr.totalFuelConsumption!.energy!);

    // Unmanned Antimatter freighter: NO biological cap -> ~0.1c cruise, ~55h Sol->Pluto scale (40 AU)
    expect(am.fuelManifest).toEqual(['gas', 'antimatter', 'energy']);
    const amUnmanned = computeShipDesignStats(
      'freighter',
      { propulsion: 'antimatter_torch', power: 'fission_bus', cargo: 'cargo_bay', sensors: 'optical_mast', weapons: 'whipple_plate' },
      'AM-Auto',
      'am-unmanned',
      600
    );
    expect(amUnmanned.isCrewed).toBe(false);
    expect(amUnmanned.kinematics!.burnCapped).toBe(false);
    const plutoUnmanned = computeTransitProfile(40 * AU_METERS, amUnmanned.kinematics!.initialAccelMs2, amUnmanned.kinematics!.deltaVMs);
    expect(plutoUnmanned.etaSeconds / 3600).toBeGreaterThan(20);
    expect(plutoUnmanned.etaSeconds / 3600).toBeLessThan(120);

    // Crewed Antimatter shuttle (human 1.0g homeworld): clamped at 2.0 G sustained burn!
    expect(am.isCrewed).toBe(true);
    expect(am.kinematics!.burnCapped).toBe(true);
    expect(am.kinematics!.accelCapG).toBeCloseTo(2.0, 2);
    expect(am.kinematics!.initialAccelG).toBeCloseTo(2.0, 2);
    expect(am.kinematics!.rawInitialAccelG).toBeGreaterThan(2.0);
    const plutoCrewed = computeTransitProfile(40 * AU_METERS, am.kinematics!.initialAccelMs2, am.kinematics!.deltaVMs);
    expect(plutoCrewed.etaSeconds / SECONDS_PER_DAY).toBeGreaterThan(10);
    expect(plutoCrewed.etaSeconds / SECONDS_PER_DAY).toBeLessThan(16);

    // Stacking extra thrusters past 2.0 G raises raw thrust/fuel without raising sustained crewed accel!
    const amStacked = computeShipDesignStats(
      'shuttle',
      { power: 'fission_bus', cargo: 'payload_pod', sensors: 'optical_mast', weapons: 'whipple_plate' },
      'AM-3x',
      'am-3x',
      600,
      ['antimatter_torch', 'antimatter_torch', 'antimatter_torch']
    );
    expect(amStacked.totalThrustN!).toBeGreaterThan(am.totalThrustN! * 2.5);
    expect(amStacked.kinematics!.rawInitialAccelG).toBeGreaterThan(am.kinematics!.rawInitialAccelG * 2);
    expect(amStacked.kinematics!.initialAccelG).toBeCloseTo(2.0, 2);

    // Species-relative 2.0 × g_homeworld cap (low-g, high-g, and multi-species lowest aboard)
    const amLowG = computeShipDesignStats('shuttle', { ...baseMods, propulsion: 'antimatter_torch' }, 'LowG', 'lg', 600, undefined, { crewHomeworldGravityG: 0.38 });
    expect(amLowG.kinematics!.accelCapG).toBeCloseTo(0.76, 2);
    expect(amLowG.kinematics!.initialAccelG).toBeCloseTo(0.76, 2);

    const amHighG = computeShipDesignStats('shuttle', { ...baseMods, propulsion: 'antimatter_torch' }, 'HighG', 'hg', 600, undefined, { crewHomeworldGravityG: 1.8 });
    expect(amHighG.kinematics!.accelCapG).toBeCloseTo(3.6, 2);
    expect(amHighG.kinematics!.initialAccelG).toBeCloseTo(3.6, 2);

    const amMulti = computeShipDesignStats('shuttle', { ...baseMods, propulsion: 'antimatter_torch' }, 'Multi', 'ms', 600, undefined, { crewHomeworldGravitiesG: [1.8, 0.5, 1.0] });
    expect(amMulti.kinematics!.crewMinHomeworldGravityG).toBeCloseTo(0.5, 2);
    expect(amMulti.kinematics!.accelCapG).toBeCloseTo(1.0, 2);
    expect(amMulti.kinematics!.initialAccelG).toBeCloseTo(1.0, 2);

    // Interstellar 4.24 ly brachistochrone at 2.0 G accelerates cleanly into relativistic territory (> 0.9c)
    const iso = computeInterstellarBrachistochrone(4.24, am.kinematics!.initialAccelMs2);
    expect(iso.peakVelocityFracC).toBeGreaterThan(0.9);
    expect(iso.coordinateYears).toBeGreaterThan(4.24);

    // Fuel-Throttling Efficiency: proportional burn & energy reduction when crew-capped
    expect(amUnmanned.throttle).toBe(1.0);
    expect(amUnmanned.effectiveFuelBurn?.antimatter).toBe(amUnmanned.totalFuelConsumption?.antimatter);
    expect(amUnmanned.effectiveEnergyDrawKw).toBe(amUnmanned.totalEnergyDrawKw);

    const expectedThrottle = am.kinematics!.initialAccelMs2 / am.kinematics!.rawInitialAccelMs2;
    expect(am.throttle).toBeCloseTo(expectedThrottle, 4);
    expect(am.throttle!).toBeGreaterThan(0);
    expect(am.throttle!).toBeLessThan(0.05);
    expect(am.effectiveFuelBurn?.antimatter).toBeCloseTo(
      am.totalFuelConsumption!.antimatter! * expectedThrottle,
      3
    );
    expect(am.effectiveFuelBurn?.gas).toBeCloseTo(
      am.totalFuelConsumption!.gas! * expectedThrottle,
      3
    );
    expect(am.effectiveEnergyDrawKw).toBeCloseTo(
      am.totalEnergyDrawKw! * expectedThrottle,
      1
    );
    expect(amLowG.throttle!).toBeLessThan(am.throttle!);
    expect(amLowG.effectiveFuelBurn!.antimatter!).toBeLessThan(am.effectiveFuelBurn!.antimatter!);

    // Live economy deducts throttled effectiveFuelBurn for crewed AM vs full burn for unmanned AM
    const econCrewed = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const econUnmanned = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const pC = econCrewed.factions.find((f) => f.isPlayer)!;
    const pU = econUnmanned.factions.find((f) => f.isPlayer)!;
    pC.resources.antimatter = 50;
    pU.resources.antimatter = 50;
    econCrewed.shipDesigns.push(am);
    econUnmanned.shipDesigns.push(amUnmanned);
    econCrewed.fleets = [
      { ...econCrewed.fleets[0], id: 'fl-am-c', factionId: pC.id, shipClass: 'shuttle', designId: am.id, targetBodyId: econCrewed.bodies[1].id },
    ];
    econUnmanned.fleets = [
      { ...econUnmanned.fleets[0], id: 'fl-am-u', factionId: pU.id, shipClass: 'freighter', designId: amUnmanned.id, targetBodyId: econUnmanned.bodies[1].id },
    ];
    runMonthlyEconomy(econCrewed);
    runMonthlyEconomy(econUnmanned);
    const crewedSpent = 50 - econCrewed.factions.find((f) => f.isPlayer)!.resources.antimatter;
    const unmannedSpent = 50 - econUnmanned.factions.find((f) => f.isPlayer)!.resources.antimatter;
    expect(crewedSpent).toBeLessThan(unmannedSpent);
  });

  it('stacks multiple mixed thrusters additively and builds deduplicated Fuel Manifest', () => {
    const baseMods = { power: 'fission_bus', cargo: 'payload_pod', sensors: 'optical_mast', weapons: 'whipple_plate' };
    const singleH = computeShipDesignStats('shuttle', { ...baseMods, propulsion: 'hydrox_bell' }, '1xH');
    const mixed = computeShipDesignStats(
      'shuttle',
      baseMods,
      '2H+1I',
      'mix-1',
      undefined,
      ['hydrox_bell', 'hydrox_bell', 'ion_hall']
    );
    const hMod = SHIP_MODULES.find((m) => m.id === 'hydrox_bell')!;
    const iMod = SHIP_MODULES.find((m) => m.id === 'ion_hall')!;

    expect(mixed.thrusters).toEqual(['hydrox_bell', 'hydrox_bell', 'ion_hall']);
    // Mixed types fire one mode at once -> peak thrust is highest mode (2× Hydrox, NOT 2H + 1I)
    expect(mixed.totalThrustN).toBeCloseTo(hMod.thrustN! * 2, 0);
    expect(mixed.kinematics?.modes).toHaveLength(2);
    expect(mixed.totalFuelConsumption?.gas).toBeCloseTo(hMod.fuelConsumption!.gas! * 2 + iMod.fuelConsumption!.gas!, 2);
    expect(mixed.totalFuelConsumption?.oxygen).toBeCloseTo(hMod.fuelConsumption!.oxygen! * 2, 2);
    expect(mixed.totalFuelConsumption?.nobleGases).toBeCloseTo(iMod.fuelConsumption!.nobleGases!, 2);
    expect(mixed.totalFuelConsumption?.energy).toBeCloseTo(hMod.fuelConsumption!.energy! * 2 + iMod.fuelConsumption!.energy!, 2);
    expect(mixed.totalEnergyDrawKw).toBeGreaterThan(singleH.totalEnergyDrawKw!);
    expect(mixed.propulsion!.dryMassT).toBeGreaterThan(singleH.propulsion!.dryMassT);
    expect(mixed.fuelManifest).toEqual(['gas', 'oxygen', 'nobleGases', 'energy']);
    expect(formatFuelManifestLabel(mixed.fuelManifest!, RESOURCE_META)).toBe(
      'Hydrogen & Helium + Oxygen + Heavy Noble Gases + Energy'
    );

    // Hydrox + Ion: gets Hydrox Earth-launch TWR AND Ion interplanetary Δv / shortest ETA!
    const hPlusI = computeShipDesignStats(
      'shuttle',
      baseMods,
      'Hydrox+Ion',
      'hi-1',
      undefined,
      ['hydrox_bell', 'ion_hall']
    );
    const ionOnly = computeShipDesignStats(
      'shuttle',
      baseMods,
      'IonOnly',
      'i-1',
      undefined,
      ['ion_hall']
    );
    expect(hPlusI.surfaceSafeAccelG!).toBeGreaterThan(1.0); // Earth-launch capable via Hydrox!
    expect(hPlusI.kinematics!.deltaVKms).toBeGreaterThan(ionOnly.kinematics!.deltaVKms * 0.85); // Ion-class Δv!
    expect(hPlusI.kinematics!.maxCruiseSpeedKms).toBeGreaterThan(15); // ~18.8 km/s Ion cruise, NOT ~3.7 km/s chemical!
    const hopShort = computeBestModeTransitProfile(hPlusI.kinematics!, 1_000_000); // 1,000 km LEO hop
    const hop1AU = computeBestModeTransitProfile(hPlusI.kinematics!, 1.0 * AU_METERS);
    expect(hopShort.modeId).toBe('hydrox_bell'); // Hydrox wins ultra-short orbital hop!
    expect(hop1AU.modeId).toBe('ion_hall'); // Ion wins 1.0 AU interplanetary cruise!
    const hydroxOnly1AU = computeBestModeTransitProfile(singleH.kinematics!, 1.0 * AU_METERS);
    expect(hop1AU.profile.etaSeconds).toBeLessThan(hydroxOnly1AU.profile.etaSeconds * 0.5);

    // Antimatter + Hydrox hybrid: Antimatter wins 40 AU ETA, Hydrox covers Earth launch, no fake combined thrust!
    const amOnly = computeShipDesignStats('shuttle', baseMods, 'AM', 'am-o', 600, ['antimatter_torch']);
    const amPlusH = computeShipDesignStats('shuttle', baseMods, 'AM+H', 'am-h', 600, ['antimatter_torch', 'hydrox_bell']);
    const amMod = SHIP_MODULES.find((m) => m.id === 'antimatter_torch')!;
    expect(amPlusH.totalThrustN).toBeCloseTo(amMod.thrustN!, 0); // NOT am + hydrox
    expect(amPlusH.surfaceSafeAccelG!).toBeGreaterThan(0.5);
    const plutoHybrid = computeBestModeTransitProfile(amPlusH.kinematics!, 40 * AU_METERS);
    expect(plutoHybrid.modeId).toBe('antimatter_torch');
    expect(plutoHybrid.profile.etaSeconds).toBeCloseTo(
      computeBestModeTransitProfile(amOnly.kinematics!, 40 * AU_METERS).profile.etaSeconds,
      -1
    );
  });

  it('decouples FTL module from sublight thrusters and checks interstellar antimatter gate', () => {
    const baseMods = { propulsion: 'hydrox_bell', power: 'fission_bus', cargo: 'payload_pod', sensors: 'optical_mast', weapons: 'whipple_plate' };
    const noFtl = computeShipDesignStats('shuttle', baseMods, 'NoFTL');
    const withFtl = computeShipDesignStats('shuttle', { ...baseMods, ftl: 'ftl_alcubierre' }, 'WithFTL');

    // FTL does NOT boost in-system sublight thrust!
    expect(withFtl.hasFtlDrive).toBe(true);
    expect(withFtl.totalThrustN).toBe(noFtl.totalThrustN);
    expect(getFleetPropulsionSpec({ shipClass: 'shuttle', isFtl: true }, withFtl).thrustN).toBe(withFtl.totalThrustN);
    // FTL adds antimatter + energy to manifest
    expect(withFtl.fuelManifest).toEqual(['gas', 'oxygen', 'antimatter', 'energy']);

    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    expect(canPerformInterstellarJump({ isFtl: false }, noFtl, player).allowed).toBe(false);
    expect(canPerformInterstellarJump({ isFtl: false }, withFtl, player).allowed).toBe(false); // 0 antimatter!
    const rich = { ...player, resources: { ...player.resources, antimatter: 2.0, energy: 50 } };
    expect(canPerformInterstellarJump({ isFtl: false }, withFtl, rich).allowed).toBe(true);
  });

  it('refuels strictly from the resources in the ship manifest', () => {
    const baseMods = { power: 'pv_wing', cargo: 'payload_pod', sensors: 'optical_mast', weapons: 'whipple_plate' };
    const methylox = computeShipDesignStats('shuttle', { ...baseMods, propulsion: 'chem_bell' }, 'Methylox');
    const ntr = computeShipDesignStats('shuttle', { ...baseMods, propulsion: 'ntr_core' }, 'NTR');
    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;

    const noGas = { ...player, resources: { ...player.resources, gas: 0, organics: 50, oxygen: 50, energy: 50 } };
    expect(evaluateFleetRefuelStatus({ shipClass: 'shuttle', isFtl: false }, methylox, noGas).supplyFactor).toBe(1.0);

    const noO2 = { ...player, resources: { ...player.resources, gas: 50, actinides: 20, oxygen: 0, energy: 50 } };
    expect(evaluateFleetRefuelStatus({ shipClass: 'shuttle', isFtl: false }, ntr, noO2).supplyFactor).toBe(1.0);
  });

  it('gates antimatter lifecycle: energy-expensive accelerator in living stars, harvester around dead stars', () => {
    expect(DISTRICTS.particle_accelerator.inputs.energy).toBeGreaterThanOrEqual(40);
    expect(DISTRICTS.particle_accelerator.outputs.antimatter).toBeLessThanOrEqual(1);
    expect(ORBITAL_MODULES.antimatter_harvester.requiresDeadStar).toBe(true);
    expect(ORBITAL_MODULES.antimatter_harvester.outputs.antimatter).toBeGreaterThan(
      DISTRICTS.particle_accelerator.outputs.antimatter!
    );

    const livingState = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    expect(canBuildDeadStarHarvester(livingState, livingState.bodies[0]).allowed).toBe(false);

    const deadState = {
      ...livingState,
      starSystem: {
        ...livingState.starSystem,
        hierarchy: {
          ...livingState.starSystem.hierarchy,
          stars: [{ ...livingState.starSystem.hierarchy.stars[0], spectralType: 'PSR', category: 'remnant', label: 'Crab Pulsar' }],
        },
      },
    };
    expect(canBuildDeadStarHarvester(deadState, deadState.bodies[0]).allowed).toBe(true);
  });

  it('enforces orbitalOnly hazardous thruster exclusion and hybrid surface-safe TWR gating', () => {
    const modById = Object.fromEntries(SHIP_MODULES.map((m) => [m.id, m]));
    expect(modById.ntr_core.orbitalOnly).toBe(true);
    expect(modById.fusion_torch.orbitalOnly).toBe(true);
    expect(modById.antimatter_torch.orbitalOnly).toBe(true);
    expect(Boolean(modById.hydrox_bell.orbitalOnly)).toBe(false);
    expect(Boolean(modById.chem_bell.orbitalOnly)).toBe(false);
    expect(Boolean(modById.ion_hall.orbitalOnly)).toBe(false);

    const state = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const player = state.factions.find((f) => f.isPlayer)!;
    const earth = state.bodies.find((b) => b.isHomeworld)!;
    // Strip any orbital shipyard from Earth to verify pure surface-pad gating
    earth.orbitalZone.slots.forEach((s) => {
      if (s.module === 'orbital_shipyard') {
        s.ownerFactionId = null;
        s.module = null;
      }
    });

    const baseMods = {
      power: 'fission_bus',
      cargo: 'payload_pod',
      sensors: 'optical_mast',
      weapons: 'whipple_plate',
    };

    // 1. Pure Antimatter Shuttle: massive raw TWR, ZERO surface-safe TWR -> blocked on Earth surface!
    const amOnly = computeShipDesignStats(
      'shuttle',
      baseMods,
      'AM Pure',
      'des-am-pure',
      undefined,
      ['antimatter_torch']
    );
    expect(amOnly.kinematics!.rawInitialAccelG).toBeGreaterThan(100);
    expect(amOnly.hasOrbitalOnlyThruster).toBe(true);
    expect(amOnly.surfaceSafeAccelG).toBe(0);
    const amTwr = evaluateSurfaceTwrCapability(
      amOnly.kinematics!.rawInitialAccelG,
      amOnly.canEnterAtmosphere,
      earth.gravityG,
      {
        surfaceSafeAccelG: amOnly.surfaceSafeAccelG,
        hasOrbitalOnlyThruster: amOnly.hasOrbitalOnlyThruster,
      }
    );
    expect(amTwr.blockedByHazardousThrusterOnly).toBe(true);
    expect(amTwr.benchmarks.every((b) => !b.pass)).toBe(true);
    const amEarthGate = canBuildShipAtBody(amOnly.hullId, earth, player.id, amOnly);
    expect(amEarthGate.allowed).toBe(false);
    expect(amEarthGate.reason).toContain('Insufficient TWR (1.00g required, design has 0.00g surface-safe');
    expect(amEarthGate.reason).toContain('Build at Orbital Shipyard');

    // 2. Hybrid Loadout (Antimatter + Hydrox): Hydrox booster covers Earth launch/landing!
    const amHybrid = computeShipDesignStats(
      'shuttle',
      baseMods,
      'AM Hybrid',
      'des-am-hyb',
      undefined,
      ['antimatter_torch', 'hydrox_bell']
    );
    expect(amHybrid.hasOrbitalOnlyThruster).toBe(true);
    expect(amHybrid.surfaceSafeAccelG!).toBeGreaterThan(1.0);
    const hybTwr = evaluateSurfaceTwrCapability(
      amHybrid.kinematics!.rawInitialAccelG,
      amHybrid.canEnterAtmosphere,
      earth.gravityG,
      {
        surfaceSafeAccelG: amHybrid.surfaceSafeAccelG,
        hasOrbitalOnlyThruster: amHybrid.hasOrbitalOnlyThruster,
      }
    );
    expect(hybTwr.isHybridLoadout).toBe(true);
    expect(hybTwr.benchmarks.every((b) => b.pass)).toBe(true);
    expect(canBuildShipAtBody(amHybrid.hullId, earth, player.id, amHybrid).allowed).toBe(true);

    // 3. Pure Ion Shuttle: passes Ceres (0.03g), fails Moon/Mars/Earth; blocked on Earth surface pad!
    const ionOnly = computeShipDesignStats(
      'shuttle',
      baseMods,
      'Ion Hopper',
      'des-ion-hop',
      undefined,
      ['ion_hall']
    );
    expect(ionOnly.hasOrbitalOnlyThruster).toBe(false);
    expect(ionOnly.surfaceSafeAccelG).toBeCloseTo(ionOnly.kinematics!.rawInitialAccelG, 5);
    const ionTwr = evaluateSurfaceTwrCapability(
      ionOnly.kinematics!.rawInitialAccelG,
      ionOnly.canEnterAtmosphere,
      earth.gravityG,
      {
        surfaceSafeAccelG: ionOnly.surfaceSafeAccelG,
        hasOrbitalOnlyThruster: ionOnly.hasOrbitalOnlyThruster,
      }
    );
    const chip = (id: string) => ionTwr.benchmarks.find((b) => b.id === id)!.pass;
    expect(chip('ceres')).toBe(true);
    expect(chip('moon')).toBe(false);
    expect(chip('mars')).toBe(false);
    expect(chip('earth')).toBe(false);
    const ionEarthGate = canBuildShipAtBody(ionOnly.hullId, earth, player.id, ionOnly);
    expect(ionEarthGate.allowed).toBe(false);
    expect(ionEarthGate.reason).toContain('Insufficient TWR (1.00g required, design has');
    expect(ionEarthGate.reason).toContain('Build at Orbital Shipyard');

    // Passes on Ceres-gravity body with a pad
    const ceresLike = {
      ...earth,
      id: 'ceres-test',
      name: 'Ceres Test',
      gravityG: 0.03,
    };
    expect(canBuildShipAtBody(ionOnly.hullId, ceresLike, player.id, ionOnly).allowed).toBe(true);

    // 4. NTR + Ion Hybrid: surfaceSafeAccelG ignores NTR and uses ONLY Ion thrust!
    const ntrIon = computeShipDesignStats(
      'shuttle',
      baseMods,
      'NTR-Ion',
      'des-ntr-ion',
      undefined,
      ['ntr_core', 'ion_hall']
    );
    expect(ntrIon.hasOrbitalOnlyThruster).toBe(true);
    expect(ntrIon.surfaceSafeAccelG!).toBeLessThan(0.16);
    expect(ntrIon.surfaceSafeAccelG!).toBeGreaterThan(0.03);
    expect(canBuildShipAtBody(ntrIon.hullId, earth, player.id, ntrIon).allowed).toBe(false);
    expect(canBuildShipAtBody(ntrIon.hullId, ceresLike, player.id, ntrIon).allowed).toBe(true);

    // 5. Adding an Orbital Shipyard unlocks pure Antimatter & Ion construction in orbit!
    earth.orbitalZone.slots[0].ownerFactionId = player.id;
    earth.orbitalZone.slots[0].module = 'orbital_shipyard';
    expect(canBuildShipAtBody(amOnly.hullId, earth, player.id, amOnly).allowed).toBe(true);
    expect(canBuildShipAtBody(ionOnly.hullId, earth, player.id, ionOnly).allowed).toBe(true);
  });
});
