/**
 * Zook Astro — Pure Celestial Lighting, Multi-Star, Ring-Shadow & Exposure Resolver
 *
 * Computes secondary celestial light sources (companion stars, dominant moon or
 * giant host planet, planetary ring geometry/shadow transmittance/shine), solar
 * eclipse dimming, and smooth physical day-to-night HDR exposure adaptation.
 */

import type { RealisticPlanetBody } from '../../../data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../../types/astrophysics';
import type { PlanetVisualPalette } from './planetParamsBuilder';

export type LightingScenario = 'auto' | 'binary' | 'ringed-moon';

export interface CelestialLightVec {
  dirLocal: [number, number, number];
  angularRadiusRad: number;
  colorRgb: [number, number, number];
  intensity: number;
}

export interface RingLightState {
  axisLocal: [number, number, number];
  innerRp: number;
  outerRp: number;
  opticalDepth: number;
  colorRgb: [number, number, number];
  shadowFactor: number;
  shineIntensity: number;
}

export interface CelestialLightingState {
  star2: CelestialLightVec;
  star3: CelestialLightVec;
  celestial: CelestialLightVec & {
    phase: number;
    isHostPlanet: boolean;
    bandFactor: number;
  };
  ring: RingLightState;
  eclipseDimFactor: number;
  eclipseSepRad: number;
  sunTransmittance: number;
}

export interface ResolveCelestialLightingInput {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  stars?: ReadonlyArray<RealisticStarNode> | null;
  palette: PlanetVisualPalette;
  sunDirLocal: readonly [number, number, number];
  anchorDir: readonly [number, number, number];
  timeSec: number;
  scenario?: LightingScenario;
  primaryStarAngularRad?: number;
}

const ZERO_VEC: [number, number, number] = [0, 1, 0];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(lo: number, hi: number, x: number): number {
  const t = clamp((x - lo) / Math.max(1e-6, hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const len = Math.hypot(x, y, z);
  if (len < 1e-6) return [0, 1, 0];
  return [x / len, y / len, z / len];
}

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function hexToLinearRgb(hex: string | undefined, fallback: [number, number, number] = [1, 0.96, 0.9]): [number, number, number] {
  if (!hex) return fallback;
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return fallback;
  const sToL = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return [
    sToL(((num >> 16) & 255) / 255),
    sToL(((num >> 8) & 255) / 255),
    sToL((num & 255) / 255),
  ];
}

/** Projects a planet-centric spin axis unit vector into the local East/Up/North frame. */
function buildLocalRingNormal(
  anchorDir: readonly [number, number, number],
  tiltDeg: number
): [number, number, number] {
  const tiltRad = (clamp(tiltDeg, 0, 88) * Math.PI) / 180;
  // Tilted planet north pole in world frame
  const axisW = normalize3(Math.sin(tiltRad) * 0.65, Math.cos(tiltRad), Math.sin(tiltRad) * 0.76);
  const up = normalize3(anchorDir[0], anchorDir[1], anchorDir[2]);
  const ref = Math.abs(up[1]) > 0.92 ? ([1, 0, 0] as const) : ([0, 1, 0] as const);
  const east = normalize3(...cross3(ref, up));
  const north = normalize3(...cross3(up, east));
  // Local convention matches TerrainViewportCanvas: +X = East, +Y = Up, -Z = North
  return normalize3(dot3(axisW, east), dot3(axisW, up), -dot3(axisW, north));
}

/**
 * Analytic banded ring-shadow transmittance at local surface normal `upLocal = (0,1,0)`
 * under sun direction `sunDirLocal`. Returns `1.0` when outside the ring shadow.
 */
export function evalPlanetaryRingShadowTransmittance(
  upLocal: readonly [number, number, number],
  sunDirLocal: readonly [number, number, number],
  ringAxisLocal: readonly [number, number, number],
  innerRp: number,
  outerRp: number,
  opticalDepth: number
): number {
  if (opticalDepth <= 0.005 || outerRp <= innerRp + 0.02) return 1.0;
  const denom = dot3(sunDirLocal, ringAxisLocal);
  if (Math.abs(denom) < 1e-4) return 1.0;
  // Intersect ray `upLocal + t * sunDirLocal` with ring plane `dot(P, ringAxis) = 0`
  const t = -dot3(upLocal, ringAxisLocal) / denom;
  if (t <= 0.0) return 1.0;
  const hx = upLocal[0] + sunDirLocal[0] * t;
  const hy = upLocal[1] + sunDirLocal[1] * t;
  const hz = upLocal[2] + sunDirLocal[2] * t;
  const r = Math.hypot(hx, hy, hz);
  if (r < innerRp || r > outerRp) return 1.0;
  const u = clamp((r - innerRp) / (outerRp - innerRp), 0, 1);
  // Subtle Cassini-style ring gaps & density bands
  const band = 0.62 + 0.38 * Math.sin(u * 26.0) * Math.cos(u * 9.5 + 0.4);
  const gap = 1.0 - smoothstep(0.56, 0.59, u) * (1.0 - smoothstep(0.62, 0.65, u)) * 0.88;
  const edgeFade = smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(0.90, 1.0, u));
  const tau = clamp(opticalDepth, 0, 3.0) * band * gap * edgeFade;
  return clamp(Math.exp(-tau * 1.45), 0.14, 1.0);
}

/**
 * Evaluates angular eclipse dimming when a moon/host-planet disc overlaps the primary star.
 */
export function evalEclipseDimFactor(
  sunDir: readonly [number, number, number],
  bodyDir: readonly [number, number, number],
  sunAngRad: number,
  bodyAngRad: number,
  bodyActive: boolean
): { dimFactor: number; sepRad: number } {
  if (!bodyActive || bodyAngRad <= 0.002) return { dimFactor: 1.0, sepRad: Math.PI };
  const sepRad = Math.acos(clamp(dot3(sunDir, bodyDir), -1, 1));
  const outer = sunAngRad + bodyAngRad;
  if (sepRad >= outer) return { dimFactor: 1.0, sepRad };
  const overlap = 1.0 - smoothstep(Math.max(0, bodyAngRad - sunAngRad * 0.55), outer, sepRad);
  const coverageRatio = clamp((bodyAngRad * bodyAngRad) / Math.max(1e-6, sunAngRad * sunAngRad), 0, 1);
  return {
    dimFactor: clamp(1.0 - overlap * coverageRatio * 0.90, 0.08, 1.0),
    sepRad,
  };
}

/**
 * Resolves all multi-star, moon/host-planet, planetary ring, and eclipse lighting state
 * in the local tangent frame (`+X = East, +Y = Up, -Z = North`).
 */
export function resolveCelestialLighting(
  input: ResolveCelestialLightingInput
): CelestialLightingState {
  const {
    planet,
    moon = null,
    stars = null,
    palette,
    sunDirLocal,
    anchorDir,
    timeSec,
    scenario = 'auto',
    primaryStarAngularRad = 0.018,
  } = input;

  const sunL = normalize3(sunDirLocal[0], sunDirLocal[1], sunDirLocal[2]);
  const emptyLight = (): CelestialLightVec => ({
    dirLocal: ZERO_VEC,
    angularRadiusRad: 0,
    colorRgb: [0, 0, 0],
    intensity: 0,
  });

  const star2 = emptyLight();
  const star3 = emptyLight();
  let celestial: CelestialLightingState['celestial'] = {
    dirLocal: ZERO_VEC,
    angularRadiusRad: 0,
    colorRgb: [0, 0, 0],
    intensity: 0,
    phase: 0.5,
    isHostPlanet: false,
    bandFactor: 0,
  };
  let ring: RingLightState = {
    axisLocal: [0, 1, 0],
    innerRp: 0,
    outerRp: 0,
    opticalDepth: 0,
    colorRgb: [0.85, 0.80, 0.72],
    shadowFactor: 1.0,
    shineIntensity: 0,
  };

  if (scenario === 'binary') {
    // Dramatic cool-blue primary companion orbiting opposite warm primary sun
    const drift = timeSec * 0.008;
    const az = Math.atan2(sunL[0], -sunL[2]) + 1.05 + Math.sin(drift) * 0.08;
    const elev = clamp(sunL[1] * 0.65 + 0.34, 0.14, 0.82);
    const ch = Math.cos(Math.asin(elev));
    star2.dirLocal = normalize3(Math.sin(az) * ch, elev, -Math.cos(az) * ch);
    star2.angularRadiusRad = 0.032;
    star2.colorRgb = [0.58, 0.82, 1.38];
    star2.intensity = 0.72;
  } else if (stars && stars.length > 1) {
    const primaryLum = Math.max(1e-4, stars[0].lumNum || 1);
    const populateStar = (idx: number, azOff: number, elOff: number, dst: CelestialLightVec) => {
      const st = stars[idx];
      if (!st) return;
      const lumRatio = clamp((st.lumNum || 0.25) / primaryLum, 0.05, 1.25);
      const az = Math.atan2(sunL[0], -sunL[2]) + azOff + timeSec * 0.003 * (idx === 1 ? 1 : -1);
      const el = clamp(sunL[1] * 0.72 + elOff, -0.25, 0.90);
      const ch = Math.cos(Math.asin(clamp(el, -1, 1)));
      dst.dirLocal = normalize3(Math.sin(az) * ch, el, -Math.cos(az) * ch);
      dst.angularRadiusRad = clamp(primaryStarAngularRad * Math.pow(st.radius || 0.8, 0.5), 0.012, 0.055);
      dst.colorRgb = hexToLinearRgb(st.colorHex, [0.95, 0.82, 0.68]);
      dst.intensity = clamp(Math.sqrt(lumRatio) * 0.78, 0.08, 0.95);
    };
    populateStar(1, 1.12, 0.22, star2);
    if (stars.length > 2) populateStar(2, -1.48, 0.16, star3);
  }

  if (scenario === 'ringed-moon') {
    // Showcase ringed gas-giant looming over horizon + sweeping planetary rings overhead
    const giantDir = normalize3(-0.34, 0.36, -0.87);
    const phase = clamp(0.5 - 0.5 * dot3(giantDir, sunL), 0.12, 0.96);
    const giantRgb: [number, number, number] = [0.84, 0.74, 0.58];
    celestial = {
      dirLocal: giantDir,
      angularRadiusRad: 0.24,
      colorRgb: giantRgb,
      intensity: 0.36 * (0.45 + 0.55 * phase),
      phase,
      isHostPlanet: true,
      bandFactor: 0.88,
    };
    const rAxis = normalize3(0.22, 0.46, 0.86);
    ring = {
      axisLocal: rAxis,
      innerRp: 1.38,
      outerRp: 2.55,
      opticalDepth: 0.82,
      colorRgb: [0.92, 0.86, 0.74],
      shadowFactor: evalPlanetaryRingShadowTransmittance([0, 1, 0], sunL, rAxis, 1.38, 2.55, 0.82),
      shineIntensity: 0.22,
    };
  } else if (moon) {
    // Standing on a moon orbiting a host planet
    const hostDir = normalize3(-0.28, 0.42, -0.86);
    const phase = clamp(0.5 - 0.5 * dot3(hostDir, sunL), 0.06, 0.98);
    const isGas = (planet.gasFrac || 0) > 0.25 || /giant|jovian|neptune/i.test(planet.planetClass || '');
    const hostRgb = isGas
      ? hexToLinearRgb(palette.cloudHex || palette.atmoHex, [0.78, 0.74, 0.64])
      : hexToLinearRgb(palette.atmoHex || palette.landLowHex, [0.46, 0.66, 0.92]);
    const distRp = Math.max(3.2, moon.a_Rp || 9.0);
    const angR = clamp(Math.asin(Math.min(0.95, 1.0 / distRp)) * 1.4, 0.045, 0.32);
    celestial = {
      dirLocal: hostDir,
      angularRadiusRad: angR,
      colorRgb: hostRgb,
      intensity: clamp((isGas ? 0.38 : 0.22) * (10.0 / distRp) * (0.28 + 0.72 * phase), 0.04, 0.48),
      phase,
      isHostPlanet: true,
      bandFactor: isGas ? 0.85 : 0.12,
    };
    if (planet.ringSystem && planet.ringSystem.opticalDepth > 0.02) {
      const rs = planet.ringSystem;
      const rAxis = buildLocalRingNormal(anchorDir, planet.axialTiltDeg || 18);
      ring = {
        axisLocal: rAxis,
        innerRp: rs.innerRadiusRp || 1.35,
        outerRp: rs.outerRadiusRp || 2.45,
        opticalDepth: rs.opticalDepth,
        colorRgb: rs.iceFrac > rs.rockFrac ? [0.88, 0.91, 0.96] : [0.78, 0.70, 0.58],
        shadowFactor: 1.0,
        shineIntensity: clamp(rs.opticalDepth * 0.18, 0.04, 0.22),
      };
    }
  } else {
    // Standing on a planet: check own rings & dominant moon
    if (planet.ringSystem && planet.ringSystem.opticalDepth > 0.02) {
      const rs = planet.ringSystem;
      const rAxis = buildLocalRingNormal(anchorDir, planet.axialTiltDeg || 18);
      const innerRp = rs.innerRadiusRp || 1.35;
      const outerRp = rs.outerRadiusRp || 2.45;
      ring = {
        axisLocal: rAxis,
        innerRp,
        outerRp,
        opticalDepth: rs.opticalDepth,
        colorRgb: rs.iceFrac > rs.rockFrac ? [0.90, 0.92, 0.96] : [0.80, 0.72, 0.58],
        shadowFactor: evalPlanetaryRingShadowTransmittance([0, 1, 0], sunL, rAxis, innerRp, outerRp, rs.opticalDepth),
        shineIntensity: clamp(rs.opticalDepth * 0.24 * smoothstep(-0.2, 0.45, Math.abs(dot3(rAxis, sunL))), 0.02, 0.26),
      };
    }
    if (planet.moons && planet.moons.length > 0) {
      const topMoon = [...planet.moons].sort((a, b) => (b.radiusKm || 0) - (a.radiusKm || 0))[0];
      const moonAng = clamp((topMoon.radiusKm || 1400) / Math.max(40_000, (topMoon.a_Rp || 30) * 6371), 0.014, 0.065);
      // Place moon in night/twilight sky opposite primary star with slow orbital drift
      const mAz = Math.atan2(-sunL[0], sunL[2]) + 0.55 + Math.sin(timeSec * 0.004) * 0.12;
      const mEl = clamp(-sunL[1] * 0.55 + 0.46, 0.08, 0.78);
      const ch = Math.cos(Math.asin(mEl));
      const moonDir = normalize3(Math.sin(mAz) * ch, mEl, -Math.cos(mAz) * ch);
      const phase = clamp(0.5 - 0.5 * dot3(moonDir, sunL), 0.15, 0.98);
      celestial = {
        dirLocal: moonDir,
        angularRadiusRad: moonAng,
        colorRgb: [0.76, 0.82, 0.92],
        intensity: clamp((0.08 + 0.12 * (moonAng / 0.03)) * phase, 0.05, 0.22),
        phase,
        isHostPlanet: false,
        bandFactor: 0.0,
      };
    }
  }

  const ecl = evalEclipseDimFactor(
    sunL,
    celestial.dirLocal,
    primaryStarAngularRad,
    celestial.angularRadiusRad,
    celestial.angularRadiusRad > 0.002 && scenario !== 'ringed-moon'
  );
  const sunTransmittance = clamp(ring.shadowFactor * ecl.dimFactor, 0.06, 1.0);

  return {
    star2,
    star3,
    celestial,
    ring,
    eclipseDimFactor: ecl.dimFactor,
    eclipseSepRad: ecl.sepRad,
    sunTransmittance,
  };
}

export interface OrbitalSecondaryStar {
  active: boolean;
  dir: [number, number, number];
  colorRgb: [number, number, number];
}

/**
 * Shared pure helper resolving the dominant companion star for orbital globes & 3D orrery nodes.
 * Returns linear RGB multiplied by relative flux intensity (`[0, 0, 0]` when inactive).
 */
export function resolveOrbitalSecondaryStar(
  stars: ReadonlyArray<RealisticStarNode> | null | undefined,
  primaryLightDir: readonly [number, number, number],
  scenario: LightingScenario = 'auto'
): OrbitalSecondaryStar {
  const pLen = Math.hypot(primaryLightDir[0], primaryLightDir[1], primaryLightDir[2]);
  const px = pLen > 1e-6 ? primaryLightDir[0] / pLen : 1;
  const py = pLen > 1e-6 ? primaryLightDir[1] / pLen : 0.2;
  const pz = pLen > 1e-6 ? primaryLightDir[2] / pLen : 0;

  // Build deterministic companion direction offset around the primary light vector
  const ref: [number, number, number] = Math.abs(py) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const side = normalize3(...cross3([px, py, pz], ref));
  const up = normalize3(...cross3(side, [px, py, pz]));

  if (scenario === 'binary') {
    const dir = normalize3(
      px * 0.28 + side[0] * 0.88 + up[0] * 0.36,
      py * 0.28 + side[1] * 0.88 + up[1] * 0.36,
      pz * 0.28 + side[2] * 0.88 + up[2] * 0.36
    );
    return { active: true, dir, colorRgb: [0.42, 0.66, 1.15] };
  }

  if (stars && stars.length > 1) {
    const primaryLum = Math.max(1e-4, stars[0].lumNum || 1);
    const comp = stars[1];
    const lumRatio = clamp((comp.lumNum || 0.25) / primaryLum, 0.05, 1.25);
    const intensity = clamp(Math.sqrt(lumRatio) * 0.78, 0.08, 0.95);
    const lin = hexToLinearRgb(comp.colorHex, [0.95, 0.82, 0.68]);
    const dir = normalize3(
      px * 0.35 + side[0] * 0.86 + up[0] * 0.35,
      py * 0.35 + side[1] * 0.86 + up[1] * 0.35,
      pz * 0.35 + side[2] * 0.86 + up[2] * 0.35
    );
    return {
      active: true,
      dir,
      colorRgb: [lin[0] * intensity, lin[1] * intensity, lin[2] * intensity],
    };
  }

  return { active: false, dir: [0, 1, 0], colorRgb: [0, 0, 0] };
}

/**
 * Smooth physical day-to-night HDR exposure adaptation (lifts deep night/aurora/moonlit
 * scenes gently without clipping bright daylight or blowing out sunrise highlights).
 */
export function computePhysicalExposure(
  sunElev: number,
  atmoOpacity: number,
  auroraStrength: number,
  secondaryFill = 0
): number {
  const dayT = smoothstep(-0.14, 0.26, sunElev);
  const brightAtmo = clamp(atmoOpacity, 0, 1);
  const baseExposure = 0.72;
  const nightLift = 1.0 + (1.0 - dayT) * (0.36 + Math.min(0.18, auroraStrength * 0.12 + secondaryFill * 0.18));
  const noonTrim = 1.0 - dayT * (0.04 + brightAtmo * 0.05);
  return clamp(baseExposure * nightLift * noonTrim, 0.64, 1.18);
}
