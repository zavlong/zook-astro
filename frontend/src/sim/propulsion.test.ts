import { describe, expect, it } from 'vitest';
import {
  AU_METERS,
  computeBenchmarkEtas,
  computeTransitProfile,
  deriveShipKinematics,
  sampleTransitMotion,
  STANDARD_GRAVITY,
} from './propulsion';

describe('Hard-sci-fi propulsion & minimum-time transit solver', () => {
  it('derives exact wet mass, initial acceleration, Tsiolkovsky delta-v, and cruise cap', () => {
    const kin = deriveShipKinematics({
      dryMassT: 100,
      fuelMassT: 150,
      thrustN: 2_500_000,
      exhaustVelocityMs: 14_000,
    });
    expect(kin.wetMassT).toBeCloseTo(250, 6);
    expect(kin.massRatio).toBeCloseTo(2.5, 6);
    expect(kin.initialAccelMs2).toBeCloseTo(2_500_000 / 250_000, 6);
    expect(kin.initialAccelG).toBeCloseTo(10 / STANDARD_GRAVITY, 6);
    expect(kin.finalAccelMs2).toBeCloseTo(2_500_000 / 100_000, 6);
    expect(kin.deltaVMs).toBeCloseTo(14_000 * Math.log(2.5), 4);
    expect(kin.maxCruiseSpeedMs).toBeCloseTo(0.5 * kin.deltaVMs, 4);
  });

  it('is strictly continuous across the brachistochrone ↔ burn-coast-brake crossover', () => {
    const d = AU_METERS;
    const a = 0.05;
    const dvCross = 2 * Math.sqrt(a * d);

    const justBelow = computeTransitProfile(d, a, dvCross * 0.999999, false);
    const exact = computeTransitProfile(d, a, dvCross, false);
    const justAbove = computeTransitProfile(d, a, dvCross * 1.000001, false);

    expect(justBelow.regime).toBe('burn_coast_brake');
    expect(exact.regime).toBe('brachistochrone');
    expect(justAbove.regime).toBe('brachistochrone');

    expect(Math.abs(justBelow.etaSeconds - exact.etaSeconds) / exact.etaSeconds).toBeLessThan(1e-5);
    expect(Math.abs(justAbove.etaSeconds - exact.etaSeconds) / exact.etaSeconds).toBeLessThan(1e-5);
    expect(Math.abs(justBelow.peakVelocity - exact.peakVelocity) / exact.peakVelocity).toBeLessThan(1e-5);
    expect(Math.abs(justBelow.burnTime - exact.burnTime) / exact.burnTime).toBeLessThan(1e-5);
    expect(Math.abs(justBelow.brakeTime - exact.brakeTime) / exact.brakeTime).toBeLessThan(1e-5);
    expect(justBelow.coastTime).toBeLessThan(10); // ~0 at exact crossover
    expect(exact.coastTime).toBe(0);

    // One-way crossover at sqrt(2 * a * d)
    const dvOneWay = Math.sqrt(2 * a * d);
    const owBelow = computeTransitProfile(d, a, dvOneWay * 0.999999, true);
    const owExact = computeTransitProfile(d, a, dvOneWay, true);
    expect(owBelow.regime).toBe('burn_coast_brake');
    expect(owExact.regime).toBe('brachistochrone');
    expect(owBelow.etaSeconds).toBeCloseTo(owExact.etaSeconds, 0);
    expect(owExact.brakeTime).toBe(0);
  });

  it('trades off short-hop agility vs long-haul delta-v when adding fuel at constant thrust', () => {
    const light = deriveShipKinematics({
      dryMassT: 100,
      fuelMassT: 40,
      thrustN: 500, // 3.57 mm/s² high-efficiency electric/ion thruster
      exhaustVelocityMs: 80_000,
    });
    const heavy = deriveShipKinematics({
      dryMassT: 100,
      fuelMassT: 180,
      thrustN: 500,
      exhaustVelocityMs: 80_000,
    });

    const lightBench = computeBenchmarkEtas(light);
    const heavyBench = computeBenchmarkEtas(heavy);

    // 0.1 AU (short hop, both BRACH): heavier wet mass lowers a_0 -> INCREASES ETA
    expect(lightBench[0].profile.regime).toBe('brachistochrone');
    expect(heavyBench[0].profile.regime).toBe('brachistochrone');
    expect(heavyBench[0].profile.etaSeconds).toBeGreaterThan(lightBench[0].profile.etaSeconds);

    // 10.0 AU (outer system, both COAST): larger fuel fraction boosts Δv -> DECREASES ETA
    expect(lightBench[2].profile.regime).toBe('burn_coast_brake');
    expect(heavyBench[2].profile.regime).toBe('burn_coast_brake');
    expect(heavyBench[2].profile.etaSeconds).toBeLessThan(lightBench[2].profile.etaSeconds);
  });

  it('halves coast duration at long distances when oneWayNoBrake is enabled', () => {
    const d = 50 * AU_METERS;
    const a = 0.05;
    const dv = 15_000; // strongly Δv-limited

    const stopAtArrival = computeTransitProfile(d, a, dv, false);
    const oneWay = computeTransitProfile(d, a, dv, true);

    expect(stopAtArrival.regime).toBe('burn_coast_brake');
    expect(oneWay.regime).toBe('burn_coast_brake');
    expect(oneWay.brakeTime).toBe(0);
    // Because vCap doubles from 0.5*dv to dv, coastTime halves
    expect(oneWay.coastTime / stopAtArrival.coastTime).toBeCloseTo(0.5, 2);
  });

  it('supports optional asymmetric mass braking and preserves crossover continuity', () => {
    const d = AU_METERS;
    const a1 = 0.04;
    const a2 = 0.1; // lighter ship after burning fuel
    const sym = computeTransitProfile(d, a1, 500_000, false);
    const asym = computeTransitProfile(d, a1, 500_000, false, { brakeAccel: a2 });
    expect(asym.asymmetricMass).toBe(true);
    expect(asym.etaSeconds).toBeLessThan(sym.etaSeconds);
    expect(asym.brakeTime).toBeLessThan(asym.burnTime);

    const vCross = Math.sqrt((2 * d * a1 * a2) / (a1 + a2));
    const dvCross = 2 * vCross;
    const below = computeTransitProfile(d, a1, dvCross * 0.99999, false, { brakeAccel: a2 });
    const exact = computeTransitProfile(d, a1, dvCross, false, { brakeAccel: a2 });
    expect(below.etaSeconds).toBeCloseTo(exact.etaSeconds, 0);
  });

  it('samples monotonic burn -> coast (plume off) -> flip & brake (plume on) motion', () => {
    const d = 5 * AU_METERS;
    const a = 0.02;
    const dv = 25_000;
    const profile = computeTransitProfile(d, a, dv, false);
    expect(profile.regime).toBe('burn_coast_brake');

    const start = sampleTransitMotion(profile, 0, d, a);
    const burning = sampleTransitMotion(profile, profile.burnFrac * 0.5, d, a);
    const coasting = sampleTransitMotion(profile, profile.burnFrac + profile.coastFrac * 0.5, d, a);
    const braking = sampleTransitMotion(profile, profile.burnFrac + profile.coastFrac + profile.brakeFrac * 0.5, d, a);
    const end = sampleTransitMotion(profile, 1, d, a);

    expect(start.progressFrac).toBeCloseTo(0, 6);
    expect(end.progressFrac).toBeCloseTo(1, 5);
    expect(burning.progressFrac).toBeLessThan(coasting.progressFrac);
    expect(coasting.progressFrac).toBeLessThan(braking.progressFrac);

    expect(burning.phase).toBe('burn');
    expect(burning.plumeOn).toBe(true);
    expect(burning.flipped).toBe(false);

    expect(coasting.phase).toBe('coast');
    expect(coasting.plumeOn).toBe(false);
    expect(coasting.flipped).toBe(false);

    expect(braking.phase).toBe('brake');
    expect(braking.plumeOn).toBe(true);
    expect(braking.flipped).toBe(true);
  });
});
