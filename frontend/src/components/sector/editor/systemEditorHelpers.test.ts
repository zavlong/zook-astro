import { describe, expect, it } from 'vitest';
import type {
  RealisticBeltBody,
  RealisticPlanetBody,
  RealisticPlanetOrBelt,
} from '../../../core/data/starSystemData';
import {
  RING_CLASS_PRESETS,
  createRingSystemForPlanet,
  reorderZoneBodies,
  sortZoneBodiesByOrbit,
  updateRingSystemForPlanet,
} from './systemEditorHelpers';

function makePlanet(role: string, a: number, radiusEarth = 1.0, surfaceTempK = 288): RealisticPlanetBody {
  return {
    kind: 'planet',
    role,
    a,
    a_birth: a,
    e: 0.02,
    incDeg: 1,
    omegaNodeDeg: 0,
    argPeriDeg: 0,
    migrationHistory: 'In-situ',
    massEarth: 1,
    massJup: 0.00315,
    radiusEarth,
    densityGcm3: 5.51,
    gravityG: 1,
    rockFrac: 0.7,
    iceFrac: 0.3,
    gasFrac: 0,
    T_eq: 255,
    T_atm: 255,
    surfaceTempK,
    greenhouseK: 33,
    muMin: 18,
    albedo: 0.3,
    pressureBar: 1.013,
    sudarskyClass: null,
    planetClass: 'Terrestrial World',
    atmosphereType: 'Nitrogen-Oxygen (Earth-like)',
    gases: { N2: 0.78, O2: 0.21, Ar: 0.01 },
    hydrosphere: null,
    rings: null,
    ringSystem: null,
    rocheLimitRp: 2.44,
    moons: [],
    orbitalPeriodDays: +(365.25 * Math.sqrt(Math.pow(a, 3))).toFixed(1),
    rotationHours: 24,
    spinState: 'Prograde',
    axialTiltDeg: 23.4,
    magneticField: {} as RealisticPlanetBody['magneticField'],
  };
}

describe('systemEditorHelpers (rings & planet reordering)', () => {
  it('creates icy rings for cold planets and silicate rings for warm planets', () => {
    const cold = makePlanet('Cryos', 5.0, 2.0, 120);
    const icyRing = createRingSystemForPlanet(cold);
    expect(icyRing.ringClass).toBe(RING_CLASS_PRESETS[0].ringClass);
    expect(icyRing.outerRadiusRp).toBeGreaterThan(icyRing.innerRadiusRp);
    expect(icyRing.innerRadiusKm).toBe(Math.round(icyRing.innerRadiusRp * 2 * 6371));
    expect(icyRing.outerRadiusKm).toBe(Math.round(icyRing.outerRadiusRp * 2 * 6371));

    const warm = makePlanet('Terra', 1.0, 1.0, 290);
    const rockRing = createRingSystemForPlanet(warm);
    expect(rockRing.ringClass).toBe(RING_CLASS_PRESETS[1].ringClass);
    expect(rockRing.compositionLabel).toContain('Silicate');
  });

  it('clamps radii, enforces outer > inner, normalizes composition, and syncs km', () => {
    const base = createRingSystemForPlanet(makePlanet('Saturnia', 9.5, 9.4, 130), 'Major Icy Rings (Saturn-Class)');
    const updated = updateRingSystemForPlanet(
      base,
      { innerRadiusRp: 2.2, outerRadiusRp: 1.5, iceFrac: 2, rockFrac: 1, metalFrac: 1, opticalDepth: 5.0 },
      9.4
    );
    expect(updated.innerRadiusRp).toBe(2.2);
    expect(updated.outerRadiusRp).toBeGreaterThanOrEqual(2.35);
    expect(updated.opticalDepth).toBe(2.2);
    expect(updated.iceFrac + updated.rockFrac + updated.metalFrac).toBeCloseTo(1.0, 2);
    expect(updated.innerRadiusKm).toBe(Math.round(updated.innerRadiusRp * Math.round(9.4 * 6371)));
    expect(updated.massTt).toBeGreaterThanOrEqual(1);
    expect(updated.compositionLabel).toContain('50% Ice');
  });

  it('reorders planets and swaps orbital slots while recalculating orbital period', () => {
    const bodies: RealisticPlanetOrBelt[] = [
      makePlanet('Inner', 0.4),
      makePlanet('Middle', 1.0),
      {
        kind: 'belt',
        role: 'Belt',
        a: 2.5,
        a_birth: 2.5,
        beltWidth: 0.4,
        rawSlotMassEarth: 0.002,
        massEarth: 0.001,
        incDeg: 3,
        omegaNodeDeg: 20,
      } as RealisticBeltBody,
    ];

    const moved = reorderZoneBodies(bodies, 1, 0, 1.0);
    expect(moved[0].role).toBe('Middle');
    expect(moved[0].a).toBe(0.4);
    expect(moved[1].role).toBe('Inner');
    expect(moved[1].a).toBe(1.0);
    expect((moved[0] as RealisticPlanetBody).orbitalPeriodDays).toBeCloseTo(
      365.25 * Math.sqrt(Math.pow(0.4, 3)),
      1
    );
    expect((moved[1] as RealisticPlanetBody).orbitalPeriodDays).toBe(365.3);
    expect(moved[2].kind).toBe('belt');

    // Out-of-bounds / no-op moves return original array reference
    expect(reorderZoneBodies(bodies, 0, 0, 1.0)).toBe(bodies);
    expect(reorderZoneBodies(bodies, 0, -1, 1.0)).toBe(bodies);
    expect(reorderZoneBodies(bodies, 0, 5, 1.0)).toBe(bodies);
  });

  it('sorts zone bodies by ascending semi-major axis and tracks selected index', () => {
    const bodies: RealisticPlanetOrBelt[] = [
      makePlanet('Outer', 3.0),
      makePlanet('Inner', 0.5),
      makePlanet('Mid', 1.2),
    ];
    const { bodies: sorted, nextSelectedIdx } = sortZoneBodiesByOrbit(bodies, 0);
    expect(sorted.map((b) => b.role)).toEqual(['Inner', 'Mid', 'Outer']);
    expect(nextSelectedIdx).toBe(2);
  });
});
