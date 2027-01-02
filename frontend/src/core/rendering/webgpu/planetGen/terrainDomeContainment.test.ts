import { describe, expect, it } from 'vitest';
import {
  BLDG_CORNER_RADIUS_FACTOR,
  BLDG_MAX_Y_NORM,
  DOME_BASE_Y_OFFSET_NORM,
  DOME_CLEARANCE_M,
  DOME_LOD_CHORD_FACTOR,
  DOME_MIN_BUILDING_H_M,
  DOME_MIN_SEPARATION_M,
  clampBuildingHeightToDomeEnvelopes,
  computeDomeCeilingY,
  doesDomeOverlapAny,
  resolveCitySubDomeRadius,
  resolveSatelliteOrbitDist,
  type DomeEnvelope,
} from './terrainDomeContainment';

function smoothDomeSurfaceY(d: DomeEnvelope, r: number): number {
  if (r >= d.radiusM) return -Infinity;
  const u = r / d.radiusM;
  return d.baseY + (DOME_BASE_Y_OFFSET_NORM + Math.sqrt(1 - u * u)) * d.heightM;
}

describe('terrainDomeContainment', () => {
  const mainDome: DomeEnvelope = {
    eastM: 0,
    northM: 0,
    baseY: 10,
    radiusM: 260,
    heightM: 155,
  };

  it('leaves buildings outside all domes untouched', () => {
    const h = clampBuildingHeightToDomeEnvelopes(400, 0, 10, 18, 220, [mainDome]);
    expect(h).toBe(220);
  });

  it('clamps a tall center spire strictly below both smooth LOD0 and faceted LOD1 dome roofs', () => {
    const footM = 20;
    const h = clampBuildingHeightToDomeEnvelopes(0, 0, mainDome.baseY, footM, 250, [mainDome]);
    expect(h).toBeGreaterThan(DOME_MIN_BUILDING_H_M);
    expect(h).toBeLessThan(150);

    const spireTipY = mainDome.baseY + h * BLDG_MAX_Y_NORM;
    const cornerR = footM * BLDG_CORNER_RADIUS_FACTOR;
    expect(spireTipY).toBeLessThan(smoothDomeSurfaceY(mainDome, cornerR) - DOME_CLEARANCE_M + 1e-3);
    expect(spireTipY).toBeLessThan(smoothDomeSurfaceY(mainDome, cornerR / DOME_LOD_CHORD_FACTOR));
  });

  it('tapers off-center buildings down along the curved hemi-ellipsoidal dome profile', () => {
    const footM = 18;
    const hCenter = clampBuildingHeightToDomeEnvelopes(0, 0, 10, footM, 250, [mainDome]);
    const hMid = clampBuildingHeightToDomeEnvelopes(120, 0, 10, footM, 250, [mainDome]);
    const hOuter = clampBuildingHeightToDomeEnvelopes(200, 0, 10, footM, 250, [mainDome]);

    expect(hCenter).toBeGreaterThan(hMid);
    expect(hMid).toBeGreaterThan(hOuter);
    const outerCornerR = 200 + footM * BLDG_CORNER_RADIUS_FACTOR;
    expect(10 + hOuter * BLDG_MAX_Y_NORM).toBeLessThan(smoothDomeSurfaceY(mainDome, outerCornerR));
  });

  it('reduces allowed height by exact uphill slope elevation above dome base', () => {
    const hFlat = clampBuildingHeightToDomeEnvelopes(50, 0, 10, 16, 250, [mainDome]);
    const hHill = clampBuildingHeightToDomeEnvelopes(50, 0, 35, 16, 250, [mainDome]);
    expect(hFlat - hHill).toBeCloseTo(25 / BLDG_MAX_Y_NORM, 4);
  });

  it('culls buildings near the dome perimeter skirt where allowed height falls below minimum', () => {
    expect(clampBuildingHeightToDomeEnvelopes(242, 0, 10, 18, 80, [mainDome])).toBe(0);
    expect(computeDomeCeilingY(255, 0, 18, 0, 0, 10, 260, 155)).toBeLessThan(mainDome.baseY);
  });

  it('respects the tightest ceiling when inside two overlapping domes', () => {
    const sideDome: DomeEnvelope = {
      eastM: 180,
      northM: 0,
      baseY: 10,
      radiusM: 120,
      heightM: 76,
    };
    const hMainOnly = clampBuildingHeightToDomeEnvelopes(110, 0, 10, 18, 220, [mainDome]);
    const hOverlap = clampBuildingHeightToDomeEnvelopes(110, 0, 10, 18, 220, [mainDome, sideDome]);
    expect(hOverlap).toBeLessThan(hMainOnly);
    expect(10 + hOverlap * BLDG_MAX_Y_NORM).toBeLessThan(
      smoothDomeSurfaceY(sideDome, 70 + 18 * BLDG_CORNER_RADIUS_FACTOR)
    );
  });

  it('rejects overlapping or too-close dome shells while allowing cleanly separated domes', () => {
    const placed = [{ eastM: 38, northM: 168, radiusM: 264 }];
    // Old overlapping satCity center (-270, 290, R=220) -> dist 331 < 528
    expect(doesDomeOverlapAny(-270, 290, 220, placed, DOME_MIN_SEPARATION_M)).toBe(true);
    // Cleanly separated satCity (-440, 460, R=220) -> dist 560 > 528
    expect(doesDomeOverlapAny(-440, 460, 220, placed, DOME_MIN_SEPARATION_M)).toBe(false);
    // Touching dome within minimum gap is also rejected
    expect(doesDomeOverlapAny(38 + 264 + 120 + 20, 168, 120, placed, DOME_MIN_SEPARATION_M)).toBe(true);
  });

  it('guarantees satellite sub-domes never overlap their parent or exist on tiny cities', () => {
    expect(resolveCitySubDomeRadius(150)).toBe(0);
    for (const mainR of [180, 260, 400, 580]) {
      const subR = resolveCitySubDomeRadius(mainR);
      expect(subR).toBeGreaterThanOrEqual(72);
      expect(subR).toBeLessThanOrEqual(175);
      const orbit = resolveSatelliteOrbitDist(mainR, subR);
      expect(orbit).toBeGreaterThanOrEqual(mainR + subR + DOME_MIN_SEPARATION_M);
    }
    // Reject any building straddling the dome perimeter glass wall
    expect(clampBuildingHeightToDomeEnvelopes(258, 0, 10, 18, 40, [mainDome])).toBe(0);
    expect(clampBuildingHeightToDomeEnvelopes(265, 0, 10, 18, 40, [mainDome])).toBe(0);
  });
});
