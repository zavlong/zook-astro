import { describe, expect, it } from 'vitest';
import {
  evalCycloneTrackCpu,
  evalLandfallResponseCpu,
  evalOrbitalZonalDriftCpu,
} from './tslGlobeCyclones';

describe('tslGlobeCyclones pure math mirrors', () => {
  it('applies subtle 3-cell zonal drift (<5% of 0.14 rad/s planet spin) with correct wind belt signs', () => {
    const planetSpin = 0.14;
    const bandFactor = 0.25;

    const tropic = evalOrbitalZonalDriftCpu(Math.sin((15 * Math.PI) / 180), bandFactor);
    const midLat = evalOrbitalZonalDriftCpu(Math.sin((45 * Math.PI) / 180), bandFactor);
    const polar = evalOrbitalZonalDriftCpu(Math.sin((78 * Math.PI) / 180), bandFactor);

    expect(tropic).toBeLessThan(0); // Westward trade-wind lag
    expect(midLat).toBeGreaterThan(0); // Eastward Ferrel westerlies
    expect(polar).toBeLessThan(0); // Westward polar easterlies

    expect(Math.abs(tropic)).toBeLessThan(planetSpin * 0.05);
    expect(Math.abs(midLat)).toBeLessThan(planetSpin * 0.05);
    expect(Math.abs(polar)).toBeLessThan(planetSpin * 0.05);
  });

  it('tracks Northern and Southern cyclones poleward with C-shaped westward-to-eastward recurvature', () => {
    const lonBase = 0.4;
    const lat0 = 0.16;
    const lat1 = 0.80;

    const nhStart = evalCycloneTrackCpu(0.05, 1, lat0, lat1, lonBase);
    const nhMid = evalCycloneTrackCpu(0.45, 1, lat0, lat1, lonBase);
    const nhEnd = evalCycloneTrackCpu(0.95, 1, lat0, lat1, lonBase);

    expect(nhMid.latRad).toBeGreaterThan(nhStart.latRad);
    expect(nhEnd.latRad).toBeGreaterThan(nhMid.latRad);
    expect(nhMid.lonRad).toBeLessThan(nhStart.lonRad); // Westward in trade winds
    expect(nhEnd.lonRad).toBeGreaterThan(nhMid.lonRad); // Eastward recurvature in westerlies

    const shStart = evalCycloneTrackCpu(0.05, -1, lat0, lat1, lonBase);
    const shMid = evalCycloneTrackCpu(0.45, -1, lat0, lat1, lonBase);
    const shEnd = evalCycloneTrackCpu(0.95, -1, lat0, lat1, lonBase);

    expect(shMid.latRad).toBeLessThan(shStart.latRad); // Moves south toward South Pole
    expect(shEnd.latRad).toBeLessThan(shMid.latRad);
    expect(shMid.lonRad).toBeLessThan(shStart.lonRad);
    expect(shEnd.lonRad).toBeGreaterThan(shMid.lonRad);

    // Direction vectors stay unit-length.
    for (const pt of [nhStart, nhMid, nhEnd, shStart, shMid, shEnd]) {
      const len = Math.hypot(pt.dir[0], pt.dir[1], pt.dir[2]);
      expect(len).toBeCloseTo(1.0, 6);
    }
  });

  it('preserves strength and open eye over ocean, fills eye and dissipates over landfall & mountains', () => {
    const seaLevel = 0.48;

    const ocean = evalLandfallResponseCpu(0.32, 0.30, 0.28, seaLevel);
    expect(ocean.landFriction).toBeCloseTo(0, 5);
    expect(ocean.strengthMul).toBeCloseTo(1, 5);
    expect(ocean.eyeOpen).toBeCloseTo(1, 5);

    const coast = evalLandfallResponseCpu(0.51, 0.35, 0.30, seaLevel);
    expect(coast.landFriction).toBeGreaterThan(0.3);
    expect(coast.landFriction).toBeLessThan(0.75);
    expect(coast.eyeOpen).toBeLessThan(ocean.eyeOpen);
    expect(coast.strengthMul).toBeLessThan(ocean.strengthMul);

    const mountain = evalLandfallResponseCpu(0.78, 0.60, 0.56, seaLevel);
    expect(mountain.landFriction).toBeCloseTo(1.0, 5);
    expect(mountain.eyeOpen).toBeCloseTo(0.0, 5);
    expect(mountain.strengthMul).toBeLessThan(0.25);
  });
});
