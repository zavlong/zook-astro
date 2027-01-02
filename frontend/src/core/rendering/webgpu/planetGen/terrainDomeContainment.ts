/**
 * Zook Astro — Mathematical Geodesic Dome-Containment Helpers (CPU Mirror of WGSL)
 *
 * Mirrors the exact hemi-ellipsoidal dome shell profile (`pushDome` in `terrainCityRuralMeshes.ts`)
 * and `clampBuildingHeightToDomes` in `terrainCities.wgsl` so no building roof, spire, or
 * square footprint corner can ever protrude through a smooth LOD0 or faceted LOD1 dome shell.
 */

export const DOME_BASE_Y_OFFSET_NORM = -0.04;
export const DOME_LOD_CHORD_FACTOR = 0.945; // conservative inward chord sag of LOD1 12-slice / 4-ring shell
export const DOME_HEIGHT_SAFETY_SCALE = 0.93; // vertical faceting margin
export const DOME_CLEARANCE_M = 10.0; // minimum air gap between highest spire tip and inner glass
export const DOME_MIN_BUILDING_H_M = 7.5; // cull buildings too close to the dome perimeter skirt
export const BLDG_MAX_Y_NORM = 1.05; // max normalized vertex Y verified in terrainCityMesh.test.ts
export const BLDG_CORNER_RADIUS_FACTOR = 0.68; // outermost corner horizontal radius (0.48 * sqrt(2))
export const DOME_MAIN_H_RATIO = 0.5;
export const DOME_MAIN_H_MIN_M = 155.0;
export const DOME_SUB_H_RATIO = 0.48;

export interface DomeEnvelope {
  eastM: number;
  northM: number;
  baseY: number;
  radiusM: number;
  heightM: number;
}

/**
 * Computes the safe maximum world-Y altitude for a building centered at `(posE, posN)` with
 * footprint scale `footM` inside a single hemi-ellipsoidal dome shell.
 * Returns `Infinity` when the building footprint does not overlap the dome.
 * Returns `domeBaseY - 1000` when the outermost corner reaches or crosses the rim skirt.
 */
export function computeDomeCeilingY(
  posE: number,
  posN: number,
  footM: number,
  domeE: number,
  domeN: number,
  domeBaseY: number,
  domeR: number,
  domeH: number
): number {
  const cornerR = footM * BLDG_CORNER_RADIUS_FACTOR;
  const dist = Math.hypot(posE - domeE, posN - domeN);
  if (dist >= domeR + cornerR) return Infinity;

  const rEff = (dist + cornerR) / DOME_LOD_CHORD_FACTOR;
  if (rEff >= domeR) return domeBaseY - 1000;

  const u = rEff / domeR;
  const domeCurve = Math.sqrt(Math.max(0, 1 - u * u));
  const safeH = domeH * DOME_HEIGHT_SAFETY_SCALE;
  return domeBaseY + (DOME_BASE_Y_OFFSET_NORM + domeCurve) * safeH - DOME_CLEARANCE_M;
}

/**
 * Clamps `desiredH` against the minimum safe ceiling across EVERY overlapping dome envelope.
 * Returns `0` when the building must be culled (cannot fit above `DOME_MIN_BUILDING_H_M`).
 */
export function clampBuildingHeightToDomeEnvelopes(
  posE: number,
  posN: number,
  bldgBaseY: number,
  footM: number,
  desiredH: number,
  domes: ReadonlyArray<DomeEnvelope>
): number {
  let minCeilY = Infinity;
  let overlapped = false;
  for (const d of domes) {
    const ceilY = computeDomeCeilingY(posE, posN, footM, d.eastM, d.northM, d.baseY, d.radiusM, d.heightM);
    if (ceilY < Infinity) {
      overlapped = true;
      if (ceilY < minCeilY) minCeilY = ceilY;
    }
  }
  if (!overlapped) return desiredH;
  const maxAllowedH = (minCeilY - bldgBaseY) / BLDG_MAX_Y_NORM;
  if (maxAllowedH < DOME_MIN_BUILDING_H_M) return 0;
  return Math.min(desiredH, maxAllowedH);
}
