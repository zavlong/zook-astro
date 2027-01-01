import { describe, expect, it } from 'vitest';
import {
  AU_METERS,
  EARTH_ORBITAL_VELOCITY_MS,
  advanceBlendedOrbitalCoord,
  advanceDummyPlanetCoord,
  computeBenchmarkEtas,
  computeBestModeTransitProfile,
  computeBlendedOrbitalVelocityMs,
  computeOrbitalTransitProfile,
  computePlanetCircularVelocityMs,
  computePlanetSoiRadiusAU,
  computeTransitProfile,
  deriveShipKinematics,
  keplerAngularSpeedRadPerMonth,
  keplerCircularVelocityMs,
  predictDummyPlanetArrival,
  sampleTransitMotion,
  STANDARD_GRAVITY,
  type PlanetGravityBody,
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

  it('computes Keplerian dummy-planet co-orbiting and circular orbital velocity at 1 AU', () => {
    const omega1AU = keplerAngularSpeedRadPerMonth(1.0, 1.0);
    expect(omega1AU).toBeCloseTo((Math.PI * 2) / 12, 8);

    const start = { xAU: 1.0, zAU: 0.0 };
    const halfOrbit = advanceDummyPlanetCoord(start, 6, 1.0);
    expect(halfOrbit.xAU).toBeCloseTo(-1.0, 6);
    expect(halfOrbit.zAU).toBeCloseTo(0.0, 6);

    const fullOrbit = advanceDummyPlanetCoord(start, 12, 1.0);
    expect(fullOrbit.xAU).toBeCloseTo(1.0, 6);
    expect(fullOrbit.zAU).toBeCloseTo(0.0, 6);
    expect(Math.hypot(fullOrbit.xAU, fullOrbit.zAU)).toBeCloseTo(1.0, 6);

    const vel = keplerCircularVelocityMs(start, 1.0);
    expect(vel.speedMs).toBeCloseTo(EARTH_ORBITAL_VELOCITY_MS, 2);
    expect(vel.speedMs).toBeCloseTo(29_785, -1);
    expect(vel.vx).toBeCloseTo(0, 4);
    expect(vel.vz).toBeCloseTo(vel.speedMs, 4);

    const pred = predictDummyPlanetArrival({ xAU: 0, zAU: 1 }, 3, 1.0);
    expect(pred.predictedTargetAU.xAU).toBeCloseTo(-1, 6);
    expect(pred.predictedTargetAU.zAU).toBeCloseTo(0, 6);
    expect(pred.deltaAngleRad).toBeCloseTo(Math.PI / 2, 6);
  });

  it('matches arrival orbital velocity so braking uses strictly less delta-v and time', () => {
    const d = 0.5 * AU_METERS;
    const a = 0.04;
    const dv = 120_000;
    const vArr = 29_785;

    const restStop = computeTransitProfile(d, a, dv, false, { arrivalVelocityMs: 0 });
    const orbitMatch = computeTransitProfile(d, a, dv, false, { arrivalVelocityMs: vArr });

    expect(orbitMatch.brakeTime).toBeLessThan(restStop.brakeTime);
    expect(orbitMatch.etaSeconds).toBeLessThan(restStop.etaSeconds);
    expect(orbitMatch.peakVelocity).toBeGreaterThan(restStop.peakVelocity);

    // Continuity at brachistochrone crossover with vArr > 0
    const vCross = Math.sqrt((2 * d * a * a + a * vArr * vArr) / (2 * a));
    const dvCross = vCross + Math.max(0, vCross - vArr);
    const below = computeTransitProfile(d, a, dvCross * 0.99999, false, { arrivalVelocityMs: vArr });
    const exact = computeTransitProfile(d, a, dvCross, false, { arrivalVelocityMs: vArr });
    expect(below.regime).toBe('burn_coast_brake');
    expect(exact.regime).toBe('brachistochrone');
    expect(Math.abs(below.etaSeconds - exact.etaSeconds) / exact.etaSeconds).toBeLessThan(1e-4);

    // Continuity at dv === vArr (cannot yet reach vArr -> zero brake needed)
    const atVArr = computeTransitProfile(d, a, vArr, false, { arrivalVelocityMs: vArr });
    const aboveVArr = computeTransitProfile(d, a, vArr * 1.0001, false, { arrivalVelocityMs: vArr });
    expect(atVArr.brakeTime).toBe(0);
    expect(Math.abs(atVArr.etaSeconds - aboveVArr.etaSeconds) / atVArr.etaSeconds).toBeLessThan(1e-3);

    // Sampled motion arrives at progressFrac ≈ 1 with final speed ≈ vArr
    const end = sampleTransitMotion(orbitMatch, 1, d, a);
    expect(end.progressFrac).toBeCloseTo(1, 4);
    expect(end.velocityMs).toBeCloseTo(vArr, 0);

    // Prograde orbital approach via computeOrbitalTransitProfile saves braking time & delta-v vs zero-stop
    const prograde = computeOrbitalTransitProfile(
      { xAU: 1.0, zAU: -0.25 },
      { xAU: 1.0, zAU: 0.0 },
      a,
      300_000,
      { starMassSolar: 1.0 }
    );
    const zeroStop = computeTransitProfile(prograde.distanceM, a, 300_000, false);
    expect(prograde.arrivalVelocityProjectedMs).toBeCloseTo(EARTH_ORBITAL_VELOCITY_MS, 0);
    expect(prograde.profile.brakeTime).toBeLessThan(zeroStop.brakeTime);
    expect(prograde.profile.deltaVUsed).toBeLessThan(zeroStop.deltaVUsed);
    expect(prograde.profile.arrivalOrbitalSpeedMs).toBeCloseTo(EARTH_ORBITAL_VELOCITY_MS, 0);
  });

  it('blends planetary SOI gravity velocity smoothly using linear weight 1 - dist / soiRadius', () => {
    const earth: PlanetGravityBody = {
      id: 'earth',
      posAU: { xAU: 1.0, zAU: 0.0 },
      massEarth: 1.0,
      radiusEarth: 1.0,
      orbitAU: 1.0,
    };
    const jupiter: PlanetGravityBody = {
      id: 'jupiter',
      posAU: { xAU: 5.2, zAU: 0.0 },
      massEarth: 317.8,
      radiusEarth: 11.2,
      orbitAU: 5.2,
    };

    const earthSoi = computePlanetSoiRadiusAU(earth, 1.0);
    const jupiterSoi = computePlanetSoiRadiusAU(jupiter, 1.0);
    expect(earthSoi).toBeCloseTo(0.00618, 4);
    expect(jupiterSoi).toBeCloseTo(0.322, 2);

    // Inside Jupiter's SOI at half radius -> weight = 0.5
    const shipIn = { xAU: 5.2 + jupiterSoi * 0.5, zAU: 0.0 };
    const vBlended = computeBlendedOrbitalVelocityMs(shipIn, [earth, jupiter], 1.0);
    const vSolar = keplerCircularVelocityMs(shipIn, 1.0);
    const vPlanet = computePlanetCircularVelocityMs(shipIn, jupiter);
    expect(vBlended.nearestPlanetId).toBe('jupiter');
    expect(vBlended.weight).toBeCloseTo(0.5, 6);
    expect(vBlended.vx).toBeCloseTo(vSolar.vx + vPlanet.vx * 0.5, 4);
    expect(vBlended.vz).toBeCloseTo(vSolar.vz + vPlanet.vz * 0.5, 4);

    // Exactly at SOI boundary -> weight = 0, strict continuity with pure solar velocity
    const shipBoundary = { xAU: 5.2 + jupiterSoi, zAU: 0.0 };
    const vBoundary = computeBlendedOrbitalVelocityMs(shipBoundary, [earth, jupiter], 1.0);
    const vSolarBound = keplerCircularVelocityMs(shipBoundary, 1.0);
    expect(vBoundary.weight).toBe(0);
    expect(vBoundary.vx).toBeCloseTo(vSolarBound.vx, 6);
    expect(vBoundary.vz).toBeCloseTo(vSolarBound.vz, 6);

    // Outside all SOIs -> exact zero planetary contribution
    const shipOut = { xAU: 3.0, zAU: 0.0 };
    const vOut = computeBlendedOrbitalVelocityMs(shipOut, [earth, jupiter], 1.0);
    const vSolarOut = keplerCircularVelocityMs(shipOut, 1.0);
    expect(vOut.weight).toBe(0);
    expect(vOut.speedMs).toBeCloseTo(vSolarOut.speedMs, 6);

    // Zero distance to planet center stays finite (no NaN / Infinity)
    const vCenter = computeBlendedOrbitalVelocityMs(jupiter.posAU, [jupiter], 1.0);
    expect(Number.isFinite(vCenter.speedMs)).toBe(true);
    expect(vCenter.weight).toBe(1);

    // computeOrbitalTransitProfile uses blended velocity inside Jupiter's SOI
    const profileIn = computeOrbitalTransitProfile(
      { xAU: 5.2, zAU: -1.0 },
      shipIn,
      0.04,
      300_000,
      { starMassSolar: 1.0, planets: [earth, jupiter] }
    );
    expect(profileIn.nearestPlanetId).toBe('jupiter');
    expect(profileIn.planetGravityWeight).toBeCloseTo(0.5, 6);
    expect(profileIn.targetOrbitalVelocity.speedMs).toBeCloseTo(vBlended.speedMs, 3);

    // advanceBlendedOrbitalCoord preserves planet-relative radius inside SOI & matches pure solar outside
    const advancedOut = advanceBlendedOrbitalCoord(shipOut, 1.0, [earth, jupiter], 1.0);
    const pureOut = advanceDummyPlanetCoord(shipOut, 1.0, 1.0);
    expect(advancedOut.xAU).toBeCloseTo(pureOut.xAU, 8);
    expect(advancedOut.zAU).toBeCloseTo(pureOut.zAU, 8);

    const jNext = advanceDummyPlanetCoord(jupiter.posAU, 0.5, 1.0);
    const advancedIn = advanceBlendedOrbitalCoord(shipIn, 0.5, [earth, jupiter], 1.0);
    const distAfter = Math.hypot(advancedIn.xAU - jNext.xAU, advancedIn.zAU - jNext.zAU);
    expect(distAfter).toBeCloseTo(jupiterSoi * 0.5, 6);
  });

  it('picks the shortest-ETA mode independently when mixed thrusters are mounted (no blended Isp)', () => {
    const kin = deriveShipKinematics({
      dryMassT: 80,
      fuelMassT: 120,
      thrustN: 6_500_000,
      exhaustVelocityMs: 55_000,
      modes: [
        { id: 'hydrox', label: 'Hydrox', count: 1, thrustN: 6_500_000, exhaustVelocityMs: 4_500, orbitalOnly: false },
        { id: 'ion', label: 'Ion', count: 1, thrustN: 140_000, exhaustVelocityMs: 55_000, orbitalOnly: false },
      ],
    });

    // Peak acceleration comes from Hydrox; best Δv comes from Ion
    expect(kin.rawInitialAccelMs2).toBeCloseTo(6_500_000 / 200_000, 4);
    expect(kin.deltaVMs).toBeCloseTo(55_000 * Math.log(200 / 80), 2);

    // Ultra-short orbital hop (1,000 km LEO rendezvous) -> Hydrox wins; 1.0 AU -> Ion wins
    const shortHop = computeBestModeTransitProfile(kin, 1_000_000);
    const longHaul = computeBestModeTransitProfile(kin, 1.0 * AU_METERS);
    expect(shortHop.modeId).toBe('hydrox');
    expect(longHaul.modeId).toBe('ion');

    const bench = computeBenchmarkEtas(kin);
    expect(bench[1].activeModeId).toBe('ion');
    expect(bench[2].activeModeId).toBe('ion');
    expect(bench[3].activeModeId).toBe('ion');
  });
});
