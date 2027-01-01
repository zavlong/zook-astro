/**
 * Zook Astro: Early Space Age — Pressurized Dome Mechanics
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * Models:
 *   - Spherical cap & flat-topped crater dome geometry & volume:
 *       V = (π * h / 6) * (3 * r² + h²)
 *     (Crater domes sum bowl depth `h_below` + roof height `h_above` terms.)
 *   - Auto-locked crater rim/depression footprint detection using `sampleContinuousPlanetField`.
 *   - Static derived internal pressure & gas mix from species homeworld baseline.
 *   - Continuous electricity (`∝ V * (1 - localHab)`) & oxygen (`∝ V * max(0, dome_ppO2 - local_ppO2)`)
 *     upkeep plus smooth hostility/tech tier gating (`1..4`).
 *   - 50% habitability floor inside active pressurized domes on uninhabitable worlds.
 *   - Non-industrial vs industrial placement gating & macro auto-queue dome lookup.
 */

import { clamp } from '../../core/math/mathUtils';
import { evaluateAirlessTileThermal, isAirlessBody } from './habitabilityRules';
import {
  normalizeDir3,
  sampleContinuousPlanetField,
  type FieldContext,
} from './planetFieldSampler';
import { doesTileRequireOxygenGrid } from './simCitySpatial';
import type {
  DistrictType,
  GameState,
  SurfacePin,
  SurfacePinKind,
  SurfacePinSubVariant,
  TechId,
  VoronoiCell,
  WorldBody,
} from './types';

export const DOME_HABITABILITY_FLOOR = 0.50;
export const DEFAULT_DOME_RADIUS_M = 520;
export const DEFAULT_DOME_HEIGHT_M = 165;
export const DEFAULT_CRATER_DOME_ROOF_M = 110;
export const MIN_DOME_HEIGHT_M = 40;
export const MAX_DOME_HEIGHT_M = 420;

export const DOME_COLOR_PRESETS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: '#38bdf8', label: 'Ice Cyan' },
  { hex: '#34d399', label: 'Bio Emerald' },
  { hex: '#f59e0b', label: 'Solar Amber' },
  { hex: '#a78bfa', label: 'Violet Glass' },
  { hex: '#f43f5e', label: 'Crimson Tint' },
  { hex: '#e2e8f0', label: 'Clear Quartz' },
];

const NON_INDUSTRIAL_PIN_KINDS: ReadonlySet<SurfacePinKind> = new Set([
  'downtown_seed',
  'residential_brush',
  'trade_exchange',
  'university',
  'planetary_capital',
]);

const NON_INDUSTRIAL_DISTRICTS: ReadonlySet<DistrictType> = new Set([
  'agriculture',
  'urban_research',
  'trade_exchange',
  'planetary_capital',
]);

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function angularDistRad(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number {
  return Math.acos(clamp(dot3(a, b), -1, 1));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Spherical cap volume (or inverted hemisphere bowl):
 *   V = (π * h / 6) * (3 * r² + h²)
 */
export function computeSphericalCapVolumeM3(radiusM: number, heightM: number): number {
  const r = Math.max(0, radiusM);
  const h = Math.max(0, heightM);
  if (r <= 0 || h <= 0) return 0;
  return ((Math.PI * h) / 6) * (3 * r * r + h * h);
}

/**
 * Total enclosed volume for standard spherical-cap domes or flat-topped crater domes
 * (summing bowl depth `h_below` and raised roof height `h_above`).
 */
export function computeDomeVolumeM3(
  radiusM: number,
  heightAboveM: number,
  isCraterDome: boolean,
  depthBelowM = 0
): number {
  const above = computeSphericalCapVolumeM3(radiusM, heightAboveM);
  if (!isCraterDome || depthBelowM <= 0) return above;
  return above + computeSphericalCapVolumeM3(radiusM, depthBelowM);
}

export interface DetectedCraterFootprint {
  radiusM: number;
  depthBelowM: number;
  isCrater: boolean;
}

/**
 * Samples 8 azimuths × 10 radial steps around `dir` to lock a Crater Dome's horizontal
 * footprint radius `r` to the local crater rim crest and measure bowl depth `h_below`.
 */
export function detectCraterFootprintAtDir(
  dirInput: readonly [number, number, number],
  fieldCtx: FieldContext,
  resolvedRadiusM: number
): DetectedCraterFootprint {
  const dir = normalizeDir3(dirInput);
  const R = Math.max(1000, resolvedRadiusM);
  const centerSample = sampleContinuousPlanetField(dir, fieldCtx);
  const centerElevM = centerSample.elevation * 8000;

  // Build local orthonormal tangent basis (east, north)
  const upRef: [number, number, number] = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let ex = upRef[1] * dir[2] - upRef[2] * dir[1];
  let ey = upRef[2] * dir[0] - upRef[0] * dir[2];
  let ez = upRef[0] * dir[1] - upRef[1] * dir[0];
  const eLen = Math.hypot(ex, ey, ez) || 1;
  ex /= eLen; ey /= eLen; ez /= eLen;
  const nx = dir[1] * ez - dir[2] * ey;
  const ny = dir[2] * ex - dir[0] * ez;
  const nz = dir[0] * ey - dir[1] * ex;

  const azCount = 8;
  const radMinM = 160;
  const radMaxM = 1200;
  const steps = 10;

  let sumRimR = 0;
  let sumRimH = 0;
  let validRimCount = 0;

  for (let a = 0; a < azCount; a++) {
    const theta = (a / azCount) * Math.PI * 2;
    const ca = Math.cos(theta);
    const sa = Math.sin(theta);
    const tx = ex * ca + nx * sa;
    const ty = ey * ca + ny * sa;
    const tz = ez * ca + nz * sa;

    let bestH = centerElevM;
    let bestR = 460;
    for (let s = 1; s <= steps; s++) {
      const rM = radMinM + ((radMaxM - radMinM) * s) / steps;
      const ang = rM / R;
      const pt = normalizeDir3([
        dir[0] + tx * ang,
        dir[1] + ty * ang,
        dir[2] + tz * ang,
      ]);
      const smp = sampleContinuousPlanetField(pt, fieldCtx);
      const smpElevM = smp.elevation * 8000;
      if (smpElevM > bestH) {
        bestH = smpElevM;
        bestR = rM;
      }
    }
    if (bestH > centerElevM + 12) {
      sumRimR += bestR;
      sumRimH += bestH;
      validRimCount++;
    }
  }

  if (validRimCount < 3) {
    return { radiusM: 460, depthBelowM: 40, isCrater: false };
  }

  const avgRimR = Math.round(clamp(sumRimR / validRimCount, 200, 1150) / 10) * 10;
  const avgRimH = sumRimH / validRimCount;
  const depthBelowM = Math.round(clamp(avgRimH - centerElevM, 25, 320));
  return {
    radiusM: avgRimR,
    depthBelowM,
    isCrater: validRimCount >= 5 && depthBelowM >= 30,
  };
}

export interface DomeAtmosphereReadout {
  localPressureAtm: number;
  localPpO2Atm: number;
  homeworldPressureAtm: number;
  homeworldPpO2Atm: number;
  domePressureAtm: number;
  domePpO2Atm: number;
  domePpN2Atm: number;
  o2DifferentialAtm: number;
}

/**
 * Static derived internal pressure & gas mix using the colonizing species' homeworld baseline:
 *   domePressure = clamp(localPressure, homeworld_ppO2, 5 * homeworld_pressure)
 *   dome_ppO2    = min(domePressure, clamp(homeworld_ppO2, 0.75 * homeworld_ppO2, 2 * homeworld_ppO2))
 *   dome_ppN2    = max(0, domePressure - dome_ppO2)
 */
export function computeDomeAtmosphere(
  cell: Pick<VoronoiCell, 'pressureAtm'>,
  body: Pick<WorldBody, 'pressureBar' | 'isHomeworld' | 'gases'>,
  state: Pick<GameState, 'homeworldPressureBar' | 'homeworldId' | 'bodies'>
): DomeAtmosphereReadout {
  const homeBody = state.bodies.find((b) => b.id === state.homeworldId);
  const homeworldPressureAtm = Math.max(0.1, (state.homeworldPressureBar ?? 1.01325) / 1.01325);
  const rawHomeO2 = homeBody?.gases?.O2 ?? homeBody?.gases?.o2;
  const homeworldO2Frac = typeof rawHomeO2 === 'number' && rawHomeO2 > 0 ? rawHomeO2 : 0.21;
  const homeworldPpO2Atm = homeworldPressureAtm * homeworldO2Frac;

  const localPressureAtm = Math.max(0, cell.pressureAtm ?? Math.max(0, body.pressureBar) / 1.01325);
  const localO2Frac = body.isHomeworld ? 0.21 : Math.max(0, body.gases?.O2 ?? body.gases?.o2 ?? 0);
  const localPpO2Atm = localPressureAtm * localO2Frac;

  const domePressureAtm = clamp(localPressureAtm, homeworldPpO2Atm, 5 * homeworldPressureAtm);
  const domePpO2Atm = Math.min(
    domePressureAtm,
    clamp(homeworldPpO2Atm, 0.75 * homeworldPpO2Atm, 2 * homeworldPpO2Atm)
  );
  const domePpN2Atm = Math.max(0, domePressureAtm - domePpO2Atm);
  const o2DifferentialAtm = Math.max(0, domePpO2Atm - localPpO2Atm);

  return {
    localPressureAtm: Math.round(localPressureAtm * 1000) / 1000,
    localPpO2Atm: Math.round(localPpO2Atm * 1000) / 1000,
    homeworldPressureAtm: Math.round(homeworldPressureAtm * 1000) / 1000,
    homeworldPpO2Atm: Math.round(homeworldPpO2Atm * 1000) / 1000,
    domePressureAtm: Math.round(domePressureAtm * 1000) / 1000,
    domePpO2Atm: Math.round(domePpO2Atm * 1000) / 1000,
    domePpN2Atm: Math.round(domePpN2Atm * 1000) / 1000,
    o2DifferentialAtm: Math.round(o2DifferentialAtm * 1000) / 1000,
  };
}

export interface DomeHostilityEvaluation {
  hostility01: number;
  tier: 1 | 2 | 3 | 4;
  tier01: number;
  requiredTech?: TechId;
  unlocked: boolean;
  reason?: string;
}

/**
 * Smooth continuous environmental hostility curve mapping local thermal/pressure delta
 * and habitability into dome engineering tiers (`1..4`) and progressive tech thresholds.
 */
export function evaluateDomeHostilityAndTech(
  cell: Pick<VoronoiCell, 'climateTempK' | 'pressureAtm' | 'habitability'> & Partial<Pick<VoronoiCell, 'lat'>>,
  body: Pick<WorldBody, 'surfaceTempK' | 'pressureBar'> & Partial<Pick<WorldBody, 'isHomeworld' | 'isMolten' | 'isGasOrIceGiant'>>,
  state: Pick<GameState, 'homeworldTempK' | 'homeworldPressureBar'>,
  unlockedTechs?: readonly TechId[]
): DomeHostilityEvaluation {
  const homeT = state.homeworldTempK || 288;
  const homeP = Math.max(0.1, (state.homeworldPressureBar || 1.01325) / 1.01325);
  const localT = cell.climateTempK || body.surfaceTempK || homeT;
  const localP = Math.max(0, cell.pressureAtm ?? body.pressureBar / 1.01325);
  const localHab = clamp(cell.habitability ?? 0.25, 0, 1);

  const thermalTerm = clamp(Math.abs(localT - homeT) / 260, 0, 1);
  const overpressureTerm =
    localP > homeP
      ? clamp(Math.log(localP / homeP) / 4.0, 0, 1)
      : clamp(((homeP - localP) / homeP) * 0.22, 0, 0.22);
  const hostility01 = clamp(thermalTerm * 0.50 + overpressureTerm * 0.35 + (1 - localHab) * 0.15, 0, 1);

  // Airless bodies use per-tile vacuum thermal gating (polar/PSR = early dome tier; extreme dayside = shielding/radiators)
  if (
    isAirlessBody({
      isHomeworld: Boolean(body.isHomeworld),
      isMolten: Boolean(body.isMolten),
      isGasOrIceGiant: Boolean(body.isGasOrIceGiant),
      pressureBar: body.pressureBar,
    })
  ) {
    const th = evaluateAirlessTileThermal(
      { lat: cell.lat ?? 0, climateTempK: cell.climateTempK },
      {
        surfaceTempK: body.surfaceTempK,
        pressureBar: body.pressureBar,
        isHomeworld: Boolean(body.isHomeworld),
        isMolten: Boolean(body.isMolten),
        isGasOrIceGiant: Boolean(body.isGasOrIceGiant),
      },
      homeT,
      unlockedTechs ?? []
    );
    const domeTier: 1 | 2 | 3 | 4 = th.tier === 1 ? 1 : th.tier === 2 ? 3 : 4;
    return {
      hostility01: Math.round(hostility01 * 1000) / 1000,
      tier: domeTier,
      tier01: Math.round(hostility01 * 1000) / 1000,
      requiredTech: th.requiredTech ?? undefined,
      unlocked: !th.requiredTech || !unlockedTechs || unlockedTechs.includes(th.requiredTech),
      reason:
        th.requiredTech && unlockedTechs && !unlockedTechs.includes(th.requiredTech)
          ? (th.lockReason ?? undefined)
          : undefined,
    };
  }

  let tier: 1 | 2 | 3 | 4 = 1;
  let requiredTech: TechId | undefined;
  let reason: string | undefined;

  // Mild / Moon / Mars vacuum regimes unlock at starting tech.
  if (hostility01 <= 0.48) {
    tier = 1;
  } else if (hostility01 <= 0.68) {
    tier = 2;
    requiredTech = 'extreme_habitats';
    reason = 'Requires Marine & Polar Habitats tech';
  } else if (hostility01 <= 0.85) {
    tier = 3;
    requiredTech = 'cryo_seals_radiators';
    reason = 'Requires Cryo-Seals & Radiators tech';
  } else {
    tier = 4;
    requiredTech = 'closed_loop_arcology';
    reason = 'Requires Closed-Loop Arcology tech';
  }

  const unlocked = !requiredTech || !unlockedTechs || unlockedTechs.includes(requiredTech);
  return {
    hostility01: Math.round(hostility01 * 1000) / 1000,
    tier,
    tier01: Math.round(hostility01 * 1000) / 1000,
    requiredTech,
    unlocked,
    reason: unlocked ? undefined : reason,
  };
}

export interface DomeMetrics {
  radiusM: number;
  heightAboveM: number;
  depthBelowM: number;
  isCraterDome: boolean;
  volumeM3: number;
  volumeKm3: number;
  atmosphere: DomeAtmosphereReadout;
  hostility01: number;
  tier: 1 | 2 | 3 | 4;
  tier01: number;
  energyUpkeepPerMo: number;
  oxygenUpkeepPerMo: number;
}

const REF_V_TERM =
  DEFAULT_DOME_HEIGHT_M * (3 * DEFAULT_DOME_RADIUS_M * DEFAULT_DOME_RADIUS_M + DEFAULT_DOME_HEIGHT_M * DEFAULT_DOME_HEIGHT_M);

/**
 * Computes continuous dome volume, derived atmosphere, tier, and monthly upkeep.
 * Electricity scales continuously with `V * (1 - localHab)`.
 * Oxygen scales continuously with `V * max(0, dome_ppO2 - local_ppO2)`.
 */
export function computeDomeMetrics(
  pinOrSpec: Pick<SurfacePin, 'radiusRad' | 'subVariant' | 'domeHeightM' | 'craterDepthM'>,
  cell: VoronoiCell,
  body: WorldBody,
  state: Pick<GameState, 'homeworldTempK' | 'homeworldPressureBar' | 'homeworldId' | 'bodies'>,
  resolvedRadiusM: number
): DomeMetrics {
  const R = Math.max(1000, resolvedRadiusM);
  const isCraterDome = pinOrSpec.subVariant === 'crater_dome';
  const radiusM = Math.max(100, Math.round(pinOrSpec.radiusRad * R));
  const heightAboveM = Math.round(
    clamp(
      pinOrSpec.domeHeightM ?? (isCraterDome ? DEFAULT_CRATER_DOME_ROOF_M : Math.max(95, radiusM * 0.38)),
      MIN_DOME_HEIGHT_M,
      MAX_DOME_HEIGHT_M
    )
  );
  const depthBelowM = isCraterDome ? Math.max(0, Math.round(pinOrSpec.craterDepthM ?? 45)) : 0;

  const volumeM3 = computeDomeVolumeM3(radiusM, heightAboveM, isCraterDome, depthBelowM);
  const volumeKm3 = Math.round((volumeM3 / 1e9) * 1000) / 1000;

  const atmosphere = computeDomeAtmosphere(cell, body, state);
  const hostility = evaluateDomeHostilityAndTech(cell, body, state);

  // Factor out constant π/6 against reference standard dome volume term
  const vTerm =
    heightAboveM * (3 * radiusM * radiusM + heightAboveM * heightAboveM) +
    (isCraterDome && depthBelowM > 0
      ? depthBelowM * (3 * radiusM * radiusM + depthBelowM * depthBelowM)
      : 0);
  const volScale = vTerm / REF_V_TERM;

  const localHab = clamp(cell.habitability ?? 0.25, 0, 1);
  const thermalFactor = 1 + hostility.hostility01 * 0.65;
  const craterInsulMult = isCraterDome ? 0.85 : 1.0;

  const energyUpkeepPerMo = round2(
    Math.max(0.2, volScale * Math.max(0.04, 1 - localHab) * thermalFactor * craterInsulMult * 2.8)
  );
  const oxygenUpkeepPerMo = round2(
    Math.max(0, volScale * atmosphere.o2DifferentialAtm * 5.2)
  );

  return {
    radiusM,
    heightAboveM,
    depthBelowM,
    isCraterDome,
    volumeM3,
    volumeKm3,
    atmosphere,
    hostility01: hostility.hostility01,
    tier: hostility.tier,
    tier01: hostility.tier01,
    energyUpkeepPerMo,
    oxygenUpkeepPerMo,
  };
}

/** True when a non-ocean tile cannot support open-air habitable buildings without a Pressurized Dome. */
export function isTileUninhabitableForOpenAir(
  cell: Pick<VoronoiCell, 'isOcean' | 'isIce' | 'habitability'>,
  body: Pick<WorldBody, 'pressureBar' | 'isHomeworld' | 'gases'>
): boolean {
  if (cell.isOcean) return false;
  return (cell.habitability ?? 0) < DOME_HABITABILITY_FLOOR || doesTileRequireOxygenGrid(cell, body);
}

/** True for non-industrial habitable structures that require an active Pressurized Dome on uninhabitable tiles. */
export function requiresPressurizedDomeOnHostileTile(
  kind: SurfacePinKind,
  subVariant?: SurfacePinSubVariant,
  opts?: { civicTier?: number }
): boolean {
  // Section 8: Initial Outpost (T1) is the ONLY residential building allowed directly in vacuum/unbreathable air.
  if (kind === 'downtown_seed' && opts?.civicTier === 1) return false;
  if (NON_INDUSTRIAL_PIN_KINDS.has(kind)) return true;
  if (kind === 'agriculture_brush' && subVariant !== 'hydroponic') return true;
  return false;
}

/** True for macro Tile View districts that require a Pressurized Dome on uninhabitable tiles. */
export function isDistrictNonIndustrial(district: DistrictType): boolean {
  return NON_INDUSTRIAL_DISTRICTS.has(district);
}

/** Returns the active (non-draft) `dome_core` enclosing `dir`, if any. */
export function findCoveringActiveDome(
  dir: readonly [number, number, number],
  cell: Pick<VoronoiCell, 'surfacePins'>,
  opts?: { excludePinId?: string }
): SurfacePin | undefined {
  const nDir = normalizeDir3(dir);
  let best: SurfacePin | undefined;
  let bestR = Infinity;
  for (const p of cell.surfacePins ?? []) {
    if (p.kind !== 'dome_core' || p.isDraft) continue;
    if (opts?.excludePinId && p.id === opts.excludePinId) continue;
    const d = angularDistRad(nDir, p.localDir);
    if (d <= p.radiusRad * 0.96 && p.radiusRad < bestR) {
      bestR = p.radiusRad;
      best = p;
    }
  }
  return best;
}

/** Returns all non-dome pins whose center sits inside `domePin`. */
export function findPinsInsideDome(
  domePin: SurfacePin,
  allPins: readonly SurfacePin[]
): SurfacePin[] {
  const out: SurfacePin[] = [];
  for (const p of allPins) {
    if (p.id === domePin.id || p.kind === 'dome_core') continue;
    if (angularDistRad(p.localDir, domePin.localDir) <= domePin.radiusRad * 0.96) {
      out.push(p);
    }
  }
  return out;
}

/** Finds an active `dome_core` with remaining placement slots for macro Auto-Queue. */
export function findAvailableDomeForAutoQueue(
  cell: Pick<VoronoiCell, 'surfacePins'>,
  resolvedRadiusM: number
): { dome: SurfacePin; remainingSlots: number; maxSlots: number } | null {
  const pins = cell.surfacePins ?? [];
  const R = Math.max(1000, resolvedRadiusM);
  for (const dome of pins) {
    if (dome.kind !== 'dome_core' || dome.isDraft) continue;
    const radM = Math.max(100, dome.radiusRad * R);
    const areaKm2 = Math.PI * (radM / 1000) * (radM / 1000);
    const maxSlots = Math.max(2, Math.floor(areaKm2 * 2.5));
    const used = findPinsInsideDome(dome, pins).filter((p) => !p.isDraft).length;
    if (used < maxSlots) {
      return { dome, remainingSlots: maxSlots - used, maxSlots };
    }
  }
  return null;
}

/**
 * 50% habitability floor for any district/building placed inside an active pressurized dome
 * on an uninhabitable tile.
 */
export function computeEffectiveHabitabilityForPin(
  pin: Pick<SurfacePin, 'kind' | 'localDir' | 'id'>,
  cell: Pick<VoronoiCell, 'isOcean' | 'isIce' | 'habitability' | 'surfacePins'>,
  _body: Pick<WorldBody, 'pressureBar' | 'isHomeworld' | 'gases'>
): number {
  const rawHab = clamp(cell.habitability ?? 0.65, 0.05, 1);
  if (cell.isOcean) return 0.72;
  if (pin.kind === 'dome_core') return Math.max(rawHab, DOME_HABITABILITY_FLOOR);
  if (rawHab >= DOME_HABITABILITY_FLOOR) return rawHab;
  const covering = findCoveringActiveDome(pin.localDir, cell, { excludePinId: pin.id });
  return covering ? DOME_HABITABILITY_FLOOR : rawHab;
}

/** Tile-level effective habitability: lifted to 50% floor if sheltered by at least one active dome. */
export function computeEffectiveTileHabitability(
  cell: Pick<VoronoiCell, 'isOcean' | 'isIce' | 'habitability' | 'surfacePins'>,
  _body: Pick<WorldBody, 'pressureBar' | 'isHomeworld' | 'gases'>
): number {
  const rawHab = clamp(cell.habitability ?? 0.65, 0.05, 1);
  if (cell.isOcean || rawHab >= DOME_HABITABILITY_FLOOR) return rawHab;
  const hasActiveDome = Boolean(cell.surfacePins?.some((p) => p.kind === 'dome_core' && !p.isDraft));
  return hasActiveDome ? DOME_HABITABILITY_FLOOR : rawHab;
}
