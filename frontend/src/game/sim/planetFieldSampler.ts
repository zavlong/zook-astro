/**
 * Zook Astro: Early Space Age — Continuous Sphere Field Sampler & Tile Integrator
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * Integrates with the shared `planetTemperatureModel.ts` and `earthLandMask.ts`
 * so planetary tile generation uses mutually exclusive physical domains:
 *   - Icecap (`isIce = true`): `tempK < T_freeze - ICE_FREEZE_MARGIN_K` (catches
 *     BOTH polar caps AND high-altitude alpine plateaus in a single rule).
 *   - Ocean  (`isWater = true`): not frozen, and `elevation < seaLevel`.
 *   - Land   (`!isIce && !isWater`): ice-free continental/island terrain.
 *
 * All tile statistics are integrated from `N` Fibonacci-sphere/cap samples:
 *   - `habitability = avg(habitability(sample))` (NEVER `habitability(avg(env))`)
 *   - `buildableLand = avg(flatness)` (capacity modifier: maxDistricts, popCap)
 *   - `potentials`: `{ ore, ice, solar, arable, gas, rare }`
 */

import { clamp, lerp } from '../../core/math/mathUtils';
import {
  applyClampedLapseRateCpu,
  computeHorizontalTempDamping,
  computeLightGasFraction,
  evalLocalSurfaceTempK,
} from '../../core/rendering/webgpu/planetGen/planetTemperatureModel';
import { isEarthLandAtLatLon } from './earthLandMask';
import type { DepositResourceKey, WorldBody } from './types';

export type TileDomain = 'land' | 'water' | 'ice';

/** Margin (K) below solvent freezing point for persistent surface icecaps / alpine snowlines. */
export const ICE_FREEZE_MARGIN_K = 3.0;

export interface TilePotentials {
  ore: number;
  ice: number;
  solar: number;
  arable: number;
  gas: number;
  rare: number;
}

export interface ContinuousFieldSample {
  dir: [number, number, number];
  latDeg: number;
  lonDeg: number;
  elevation: number;
  slope: number;
  flatness: number;
  tempK: number;
  pressureAtm: number;
  moisture: number;
  solarFlux: number;
  isIce: boolean;
  isWater: boolean;
  domain: TileDomain;
}

export interface IntegratedTileStats {
  domain: TileDomain;
  isIce: boolean;
  isWater: boolean;
  tempK: number;
  pressureAtm: number;
  habitability: number;
  buildableLand: number;
  maxDistricts: number;
  potentials: TilePotentials;
  sampleCount: number;
}

export type FieldBodyInput = Pick<
  WorldBody,
  'name' | 'surfaceTempK' | 'pressureBar' | 'isHomeworld' | 'isMolten' | 'isGasOrIceGiant' | 'iceFrac' | 'depositRichness'
> & {
  gravityG?: number;
  gases?: Record<string, number>;
  baseHabitability?: number;
  orbitAU?: number;
  seaLevel?: number;
};

export interface FieldContext {
  body: FieldBodyInput;
  seed: number;
  freezingK: number;
  seaLevel: number;
  hasOcean: boolean;
  tEqK: number;
  damping: number;
  lapseRate: number;
  isEarth: boolean;
  baseSolarFlux: number;
}

function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647) + Math.imul(seed, 1274126177)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function noise3D(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz, seed);
  const n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed);
  const n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed);
  const n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed);
  const n111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const x00 = lerp(n000, n100, ux);
  const x10 = lerp(n010, n110, ux);
  const x01 = lerp(n001, n101, ux);
  const x11 = lerp(n011, n111, ux);
  return lerp(lerp(x00, x10, uy), lerp(x01, x11, uy), uz);
}

function fbm3D(x: number, y: number, z: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise3D(x * freq, y * freq, z * freq, seed + i * 7919);
    norm += amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum / Math.max(1e-6, norm);
}

export function normalizeDir3(v: readonly [number, number, number]): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-8) return [0, 1, 0];
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function dirToLatLonDeg(dir: readonly [number, number, number]): { latDeg: number; lonDeg: number } {
  const latDeg = Math.asin(clamp(dir[1], -1, 1)) * (180 / Math.PI);
  const lonDeg = Math.atan2(dir[0], dir[2]) * (180 / Math.PI);
  return { latDeg, lonDeg };
}

/** Generates `count` quasi-uniform normalized 3D unit vectors on the sphere (zero pole pinch). */
export function generateFibonacciSphereDirs(count: number): [number, number, number][] {
  const n = Math.max(1, Math.floor(count));
  const out: [number, number, number][] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    out.push([Math.sin(theta) * r, y, Math.cos(theta) * r]);
  }
  return out;
}

/** Generates `count` quasi-uniform normalized 3D sample dirs inside a spherical cap around `center`. */
export function generateFibonacciCapDirs(
  center: readonly [number, number, number],
  angularRadiusRad: number,
  count: number
): [number, number, number][] {
  const c = normalizeDir3(center);
  const n = Math.max(1, Math.floor(count));
  if (n === 1) return [c];
  const ref: [number, number, number] = Math.abs(c[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  // Tangent basis (t1, t2)
  const tx = ref[1] * c[2] - ref[2] * c[1];
  const ty = ref[2] * c[0] - ref[0] * c[2];
  const tz = ref[0] * c[1] - ref[1] * c[0];
  const tLen = Math.hypot(tx, ty, tz) || 1;
  const t1: [number, number, number] = [tx / tLen, ty / tLen, tz / tLen];
  const t2: [number, number, number] = [
    c[1] * t1[2] - c[2] * t1[1],
    c[2] * t1[0] - c[0] * t1[2],
    c[0] * t1[1] - c[1] * t1[0],
  ];

  const out: [number, number, number][] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  const cosMax = Math.cos(clamp(angularRadiusRad, 1e-5, Math.PI * 0.5));
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5) / n;
    const cosAng = lerp(1, cosMax, f);
    const sinAng = Math.sqrt(Math.max(0, 1 - cosAng * cosAng));
    const phi = golden * i;
    const sx = c[0] * cosAng + (t1[0] * Math.cos(phi) + t2[0] * Math.sin(phi)) * sinAng;
    const sy = c[1] * cosAng + (t1[1] * Math.cos(phi) + t2[1] * Math.sin(phi)) * sinAng;
    const sz = c[2] * cosAng + (t1[2] * Math.cos(phi) + t2[2] * Math.sin(phi)) * sinAng;
    out.push(normalizeDir3([sx, sy, sz]));
  }
  return out;
}

/**
 * Resolves the body's local solvent freezing point `T_freeze` (K).
 * Returns `0` for molten or ultra-dry rocky bodies without persistent surface icecaps.
 */
export function resolveSolventFreezingK(body: FieldBodyInput): number {
  if (body.isMolten || body.surfaceTempK >= 600) return 0;
  const lower = body.name.toLowerCase();
  if (body.isHomeworld || lower === 'earth') return 273.15;
  if (lower === 'mars') return 216.0; // Polar CO2/H2O frost line (creates authentic Mars polar caps)
  if (lower === 'titan') return 90.7; // Methane/ethane solvent
  if (lower === 'moon' || lower === 'luna' || lower === 'mercury' || lower === 'venus') return 0;
  if (body.iceFrac >= 0.35) return 273.15;
  if (body.pressureBar >= 0.05 && body.surfaceTempK <= 320 && body.iceFrac >= 0.05) {
    return body.surfaceTempK < 140 ? 90.7 : body.surfaceTempK < 215 ? 195.4 : 273.15;
  }
  return 0;
}

export function createFieldContext(body: FieldBodyInput, seed: number): FieldContext {
  const isEarth = body.isHomeworld && body.name.toLowerCase() === 'earth';
  const hasOcean =
    !body.isMolten &&
    !body.isGasOrIceGiant &&
    (isEarth || (body.pressureBar >= 0.08 && body.surfaceTempK >= 180 && body.surfaceTempK <= 390 && body.iceFrac >= 0.04));
  const seaLevel = body.seaLevel ?? (isEarth ? 0.52 : hasOcean ? 0.46 : 0.0);
  const freezingK = resolveSolventFreezingK(body);
  const orbitAU = Math.max(0.08, body.orbitAU ?? 1.0);
  const baseSolarFlux = clamp(1 / (orbitAU * orbitAU), 0.01, 10.0);

  const fLight = computeLightGasFraction(body.gases);
  const tauIR = isEarth ? 0.84 : clamp(body.pressureBar * 0.65, 0, 8.0);
  const damping = computeHorizontalTempDamping({
    pressureBar: body.pressureBar,
    tauIR,
    lightGasFrac: fLight,
    oceanCoverageFrac: hasOcean ? 0.62 : 0,
  });
  const tEqK = isEarth
    ? 255
    : body.pressureBar > 0.05
      ? Math.max(20, body.surfaceTempK - Math.min(80, Math.log1p(tauIR) * 32))
      : Math.max(20, body.surfaceTempK);
  const lapseRate = body.pressureBar > 0.01 ? clamp(5.5 + body.pressureBar * 2.5, 4, 16) : 0;

  return {
    body,
    seed: seed >>> 0,
    freezingK,
    seaLevel,
    hasOcean,
    tEqK,
    damping,
    lapseRate,
    isEarth,
    baseSolarFlux,
  };
}

function evalRawElevation(dir: readonly [number, number, number], ctx: FieldContext): number {
  if (ctx.isEarth) {
    const { latDeg, lonDeg } = dirToLatLonDeg(dir);
    const land = isEarthLandAtLatLon(latDeg, lonDeg);
    const macro = fbm3D(dir[0] * 3.2, dir[1] * 3.2, dir[2] * 3.2, ctx.seed + 101, 3);
    const ridge = fbm3D(dir[0] * 8.0, dir[1] * 8.0, dir[2] * 8.0, ctx.seed + 307, 2);
    // Hypsometric Earth relief: lowlands/coasts near sea level, realistic mountain ranges
    const plains = macro * 0.055 + ridge * 0.04;
    const rockies = Math.exp(-((latDeg - 42) ** 2 / 140 + (lonDeg + 109) ** 2 / 45)) * 0.14;
    const tibet = Math.exp(-((latDeg - 32) ** 2 / 90 + (lonDeg - 88) ** 2 / 320)) * 0.28;
    const andes = Math.exp(-((latDeg + 18) ** 2 / 480 + (lonDeg + 70) ** 2 / 35)) * 0.22;
    const alps = Math.exp(-((latDeg - 46.5) ** 2 / 12 + (lonDeg - 10) ** 2 / 24)) * 0.12;
    if (!land) return clamp(0.18 + macro * 0.28, 0.05, ctx.seaLevel - 0.03);
    return clamp(ctx.seaLevel + 0.008 + plains + rockies + tibet + andes + alps, ctx.seaLevel + 0.005, 0.99);
  }
  const cont = fbm3D(dir[0] * 2.1, dir[1] * 2.1, dir[2] * 2.1, ctx.seed + 17, 3);
  const det = fbm3D(dir[0] * 5.8, dir[1] * 5.8, dir[2] * 5.8, ctx.seed + 251, 3);
  const ridged = 1 - Math.abs(fbm3D(dir[0] * 4.5, dir[1] * 4.5, dir[2] * 4.5, ctx.seed + 613, 2) * 2 - 1);
  return clamp(cont * 0.56 + det * 0.28 + ridged * ridged * 0.16, 0.02, 0.99);
}

/**
 * Samples continuous planetary elevation, slope, temperature, pressure, moisture,
 * solar flux, flatness, and mutually exclusive physical domain at unit vector `dir`.
 */
export function sampleContinuousPlanetField(
  dirInput: readonly [number, number, number],
  ctx: FieldContext
): ContinuousFieldSample {
  const dir = normalizeDir3(dirInput);
  const { latDeg, lonDeg } = dirToLatLonDeg(dir);
  const latRad = (latDeg * Math.PI) / 180;

  const elevation = evalRawElevation(dir, ctx);
  const eps = 0.028;
  // Orthogonal tangent finite differences for pole-free slope magnitude
  const ref: [number, number, number] = Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const tx = ref[1] * dir[2] - ref[2] * dir[1];
  const ty = ref[2] * dir[0] - ref[0] * dir[2];
  const tz = ref[0] * dir[1] - ref[1] * dir[0];
  const tLen = Math.hypot(tx, ty, tz) || 1;
  const u1: [number, number, number] = [tx / tLen, ty / tLen, tz / tLen];
  const u2: [number, number, number] = [
    dir[1] * u1[2] - dir[2] * u1[1],
    dir[2] * u1[0] - dir[0] * u1[2],
    dir[0] * u1[1] - dir[1] * u1[0],
  ];
  const e1 = evalRawElevation([dir[0] + u1[0] * eps, dir[1] + u1[1] * eps, dir[2] + u1[2] * eps], ctx);
  const e2 = evalRawElevation([dir[0] + u2[0] * eps, dir[1] + u2[1] * eps, dir[2] + u2[2] * eps], ctx);
  const se1 = ctx.hasOcean && elevation >= ctx.seaLevel ? Math.max(ctx.seaLevel, e1) : e1;
  const se2 = ctx.hasOcean && elevation >= ctx.seaLevel ? Math.max(ctx.seaLevel, e2) : e2;
  const slope = clamp(Math.hypot(se1 - elevation, se2 - elevation) / eps * 0.14, 0, 1);
  const stSlope = clamp((slope - 0.06) / (0.34 - 0.06), 0, 1);
  const flatness = clamp(1 - stSlope * stSlope * (3 - 2 * stSlope), 0.08, 0.98);

  const altNorm = ctx.hasOcean
    ? Math.max(0, (elevation - ctx.seaLevel) / Math.max(0.05, 1 - ctx.seaLevel))
    : elevation;
  const isMars = ctx.body.name.toLowerCase() === 'mars';
  const altKm = ctx.hasOcean
    ? Math.pow(altNorm, 1.35) * (ctx.isEarth ? 8.85 : 8.5)
    : altNorm * (isMars ? 21 : 8.5);

  const gravityG = ctx.body.gravityG ?? 1.0;
  const seaTempK = evalLocalSurfaceTempK({
    tEqK: ctx.tEqK,
    tSurfK: ctx.body.surfaceTempK,
    damping: ctx.damping,
    latRad,
    altKm: 0,
    lapseRate: 0,
    gravityG,
  });
  const tempK = applyClampedLapseRateCpu(
    seaTempK,
    altKm,
    ctx.body.surfaceTempK,
    ctx.lapseRate,
    gravityG
  );

  // Barometric scale-height attenuation for pressure (atm ~ bar / 1.01325)
  const baseAtm = Math.max(0, ctx.body.pressureBar / 1.01325);
  const scaleH = clamp(8.5 / Math.max(0.25, gravityG), 3.0, 28.0);
  const pressureAtm = baseAtm * Math.exp(-altKm / scaleH);

  // Moisture: high near ITCZ/coasts, suppressed by subtropical high (~25° lat)
  const absLat = Math.abs(latDeg);
  const hadleyDry = Math.exp(-Math.pow((absLat - 25) / 11, 2)) * 0.42;
  const mNoise = fbm3D(dir[0] * 3.8 + 4.1, dir[1] * 3.8, dir[2] * 3.8, ctx.seed + 997, 2);
  const moisture = clamp(
    (ctx.hasOcean ? 0.58 : 0.12) + (mNoise - 0.5) * 0.45 - hadleyDry + (Math.cos(latRad) - 0.5) * 0.25,
    0.02,
    0.98
  );

  const solarFlux = Math.round(ctx.baseSolarFlux * clamp(Math.cos(latRad) * 0.85 + 0.15, 0.08, 1.0) * 100) / 100;

  // Mutually exclusive physical domain classification:
  //   1. Icecap: tempK < T_freeze - margin (catches polar caps + alpine plateaus)
  //   2. Ocean:  not frozen, elevation < seaLevel
  //   3. Land:   !isIce && !isWater
  const isIce = ctx.freezingK > 1 && tempK < ctx.freezingK - ICE_FREEZE_MARGIN_K;
  const isWater = !isIce && ctx.hasOcean && elevation < ctx.seaLevel;
  const domain: TileDomain = isIce ? 'ice' : isWater ? 'water' : 'land';

  return {
    dir,
    latDeg,
    lonDeg,
    elevation,
    slope,
    flatness,
    tempK,
    pressureAtm,
    moisture,
    solarFlux,
    isIce,
    isWater,
    domain,
  };
}

/**
 * Point-level habitability [0..1] for a SINGLE continuous sphere sample.
 * Used inside `avg(samplePointHabitability(s))` so mixed temperate/alpine tiles
 * reflect real variance rather than `habitability(avg(env))`.
 */
export function samplePointHabitability(
  sample: Pick<ContinuousFieldSample, 'tempK' | 'pressureAtm' | 'moisture' | 'isIce' | 'isWater'>,
  body: Pick<FieldBodyInput, 'isMolten'> & { gravityG?: number }
): number {
  if (sample.isWater || body.isMolten) return 0;
  // Bell-like comfort around 288 K with steep cliff outside [-15°C .. +40°C]
  const tempDiff = Math.abs(sample.tempK - 288);
  const tempScore = Math.exp(-Math.pow(tempDiff / 48, 2));
  // Atmospheric pressure comfort (optimal ~0.4..2.5 atm)
  const p = sample.pressureAtm;
  const pScore =
    p <= 0.001
      ? 0.04
      : p < 0.4
        ? 0.1 + (p / 0.4) * 0.72
        : p <= 2.5
          ? 1.0
          : clamp(1 - (p - 2.5) / 10, 0.15, 1.0);
  // Gravity comfort
  const gDiff = Math.abs((body.gravityG ?? 1) - 1);
  const gScore = clamp(1 - gDiff * 0.35, 0.35, 1.0);
  // Moisture comfort
  const mScore = sample.isIce ? 0.25 : 0.45 + 0.55 * clamp(sample.moisture, 0, 1);
  // Thin/vacuum atmosphere penalizes unassisted habitability (diurnal swings & radiation)
  const atmoMult = p < 0.001 ? 0.22 : p < 0.08 ? 0.46 + (p / 0.08) * 0.54 : 1.0;
  const raw = (tempScore * 0.48 + pScore * 0.28 + gScore * 0.12 + mScore * 0.12) * atmoMult;
  return clamp(sample.isIce ? raw * 0.45 : raw, 0.02, 0.96);
}

/**
 * Integrates `N` continuous samples belonging to a tile.
 * Crucially computes `habitability = avg(habitability(sample))` instead of
 * `habitability(avg(env))`, and keeps `buildableLand` (capacity) distinct from
 * `habitability` (efficiency).
 */
export function integrateTileSurfaceStats(
  samples: readonly ContinuousFieldSample[],
  body: FieldBodyInput,
  domainOverride?: TileDomain
): IntegratedTileStats {
  const n = samples.length;
  if (n === 0) {
    return {
      domain: domainOverride ?? 'land',
      isIce: domainOverride === 'ice',
      isWater: domainOverride === 'water',
      tempK: body.surfaceTempK,
      pressureAtm: Math.max(0, body.pressureBar / 1.01325),
      habitability: domainOverride === 'water' ? 0 : clamp(body.baseHabitability ?? 0.2, 0.02, 0.96),
      buildableLand: domainOverride === 'water' ? 0 : 0.55,
      maxDistricts: domainOverride === 'water' ? 0 : 3,
      potentials: { ore: 0.4, ice: 0.2, solar: 0.4, arable: 0.2, gas: 0.2, rare: 0.2 },
      sampleCount: 0,
    };
  }

  let sumTemp = 0;
  let sumPress = 0;
  let sumHab = 0;
  let sumFlat = 0;
  let sumSlope = 0;
  let sumMoist = 0;
  let sumSolar = 0;
  let iceCount = 0;
  let waterCount = 0;
  let nonWaterCount = 0;
  let sumPressNonWater = 0;

  for (let i = 0; i < n; i++) {
    const s = samples[i];
    sumTemp += s.tempK;
    sumPress += s.pressureAtm;
    if (!s.isWater) {
      nonWaterCount++;
      sumHab += samplePointHabitability(s, body);
      sumFlat += s.flatness;
      sumPressNonWater += s.pressureAtm;
    }
    sumSlope += s.slope;
    sumMoist += s.moisture;
    sumSolar += s.solarFlux;
    if (s.isIce) iceCount++;
    if (s.isWater) waterCount++;
  }

  const inv = 1 / n;
  const domain: TileDomain =
    domainOverride ??
    (iceCount > n * 0.5 ? 'ice' : waterCount > n * 0.5 ? 'water' : 'land');
  const isIce = domain === 'ice';
  const isWater = domain === 'water';

  const tempK = Math.round(sumTemp * inv);
  const invNonWater = nonWaterCount > 0 ? 1 / nonWaterCount : inv;
  const pressureAtm = Math.round((!isWater && nonWaterCount > 0 ? sumPressNonWater * invNonWater : sumPress * inv) * 1000) / 1000;
  const avgHab = isWater ? 0 : clamp((nonWaterCount > 0 ? sumHab * invNonWater : 0), 0.02, 0.96);
  const buildableLand = isWater ? 0 : Math.round(clamp((nonWaterCount > 0 ? sumFlat * invNonWater : 0.5), 0.08, 0.98) * 100) / 100;
  const maxDistricts = isWater ? 0 : clamp(Math.round(1 + buildableLand * 3), 1, 4);

  const avgSlope = sumSlope * inv;
  const avgMoist = sumMoist * inv;
  const avgSolar = sumSolar * inv;
  const dRich = (k: DepositResourceKey) => body.depositRichness?.[k] ?? 0.35;

  const potentials: TilePotentials = {
    ore: Math.round(clamp(dRich('metals') * 0.55 + avgSlope * 0.85 + 0.12, 0.05, 1) * 100) / 100,
    ice: Math.round(clamp((isIce ? 0.65 : isWater ? 0.35 : 0.05) + dRich('water') * 0.4 + clamp((273 - tempK) / 100, 0, 0.4), 0.02, 1) * 100) / 100,
    solar: Math.round(clamp(avgSolar * 0.52 * (1 - avgMoist * 0.25) + 0.06, 0.04, 1) * 100) / 100,
    arable: isWater || isIce
      ? 0
      : Math.round(clamp(avgHab * 0.7 + avgMoist * 0.35, 0.02, 1) * 100) / 100,
    gas: Math.round(clamp(dRich('gas') * 0.65 + dRich('nobleGases') * 0.25 + (isWater ? 0.25 : 0.05), 0.04, 1) * 100) / 100,
    rare: Math.round(clamp(dRich('lanthanides') * 0.5 + dRich('actinides') * 0.35 + avgSlope * 0.3, 0.04, 1) * 100) / 100,
  };

  return {
    domain,
    isIce,
    isWater,
    tempK,
    pressureAtm,
    habitability: Math.round(avgHab * 100) / 100,
    buildableLand,
    maxDistricts,
    potentials,
    sampleCount: n,
  };
}
