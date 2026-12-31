/**
 * Zook Astro — Shared Planetary Temperature & Horizontal Heat Redistribution Model
 *
 * Single source of truth mirrored identically in `planetClimateSim.wgsl`,
 * `samplePlanet.wgsl`, and Go `backend-go/internal/engines/surface_model`.
 *
 * Formula:
 *   T_sea   = max(15, T_eq * (1 + damping * g(lat, lon)) + deltaT_GH)
 *   T_local = applyClampedLapseRate(T_sea, altKm, params)
 *
 * Where:
 *   - `T_eq` is radiative equilibrium temperature (absorbed stellar flux).
 *   - `deltaT_GH = T_surf - T_eq` is added uniformly as the greenhouse blanket.
 *   - `g(lat, lon)` has an area-weighted global spherical mean of 0 so the global
 *     mean surface temperature strictly matches `T_surf`.
 *   - `damping` decreases strongly with atmospheric pressure `P`, IR optical
 *     depth `tau_IR`, low-MMW H2/He heat transport, and ocean heat capacity.
 *   - Vertical lapse rate is kept independent of horizontal damping so mountains
 *     still cool properly with altitude.
 */

const INV_MEAN_COS_LAT = Math.PI / 4; // Exact area-weighted spherical mean of cos(|lat|)
const MEAN_SIN_ABS_LAT = 0.5; // Exact area-weighted spherical mean of sin(|lat|)

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Estimates infrared optical depth `tau_IR` from the grey Eddington relation:
 *   `tau_IR = (4/3) * ((T_surf / T_eq)^4 - 1)` when `T_surf > T_eq > 10 K`.
 */
export function computeOpticalDepthIR(tEqK: number, tSurfK: number): number {
  if (!Number.isFinite(tEqK) || !Number.isFinite(tSurfK) || tEqK <= 10 || tSurfK <= tEqK) {
    return 0;
  }
  const ratio = tSurfK / tEqK;
  return Math.max(0.01, (4 / 3) * (Math.pow(ratio, 4) - 1));
}

/**
 * Computes effective low-molecular-weight heat-transport gas fraction:
 *   `fLight = clamp(frac(H2) + 0.5 * frac(He), 0, 1)`
 * Auto-normalizes if gas map entries sum > 1.5 (percent units).
 */
export function computeLightGasFraction(
  gases: Record<string, number> | null | undefined
): number {
  if (!gases) return 0;
  let total = 0;
  let h2 = 0;
  let he = 0;
  for (const [k, raw] of Object.entries(gases)) {
    const val = Number.isFinite(raw) && raw > 0 ? raw : 0;
    total += val;
    const upper = k.toUpperCase();
    if (upper === 'H2') h2 += val;
    else if (upper === 'HE') he += val;
  }
  if (total <= 0) return 0;
  const scale = total > 1.5 ? 1 / total : 1;
  return clamp((h2 + 0.5 * he) * scale, 0, 1);
}

/**
 * Computes horizontal heat-redistribution `damping` in `(0, 1]`.
 *
 * Calibrated anchors:
 *   - Airless vacuum (`P=0, tau=0, ocean=0`): `1.000`
 *   - Earth (`1 bar, tau=0.84, ocean=0.71`):  `~0.43–0.46` (~48–52 K equator-to-pole)
 *   - Thick 3.6 bar high-GH temperate world:  `~0.24` (noticeably flatter)
 *   - 9.4 bar 67% H2 ocean/Hycean (`tau=305`): `~0.025` (a few K pole-to-equator)
 *   - 53.9 bar tidally locked CO2 (`tau=19.7`): `~0.010` (within a few K day-to-night)
 */
export function computeHorizontalTempDamping(input: {
  pressureBar: number;
  tauIR: number;
  lightGasFrac?: number;
  oceanCoverageFrac?: number;
}): number {
  const pBar = Math.max(0, Number.isFinite(input.pressureBar) ? input.pressureBar : 0);
  const tau = Math.max(0, Number.isFinite(input.tauIR) ? input.tauIR : 0);
  const fLight = clamp(input.lightGasFrac ?? 0, 0, 1);
  const oceanCov = clamp(input.oceanCoverageFrac ?? 0, 0, 1);

  const gasTransportMult = 1.0 + 3.2 * fLight;
  const pEff = pBar * gasTransportMult;
  return (
    1.0 /
    (1.0 +
      0.45 * pEff +
      0.025 * pEff * pEff +
      0.65 * Math.log1p(tau) +
      0.45 * oceanCov)
  );
}

/**
 * Evaluates area-weighted zero-mean horizontal perturbation `g(lat, lon)` on the unit sphere.
 *   - Rotating standard: `0.44 * (cos(|lat|) - PI/4)` (mean 0 over sphere)
 *   - High-obliquity inverted: `0.22 * (sin(|lat|) - 0.5)` (mean 0 over sphere)
 *   - Tidally locked: `0.62 * (cosPsi + 0.12 * P2(cosPsi))` (mean 0 over sphere)
 */
export function evalZeroMeanTempPerturbation(input: {
  latRad: number;
  isTidallyLocked: boolean;
  cosPsi?: number;
  invBlend?: number;
}): number {
  if (input.isTidallyLocked) {
    const c = clamp(input.cosPsi ?? 0, -1, 1);
    return 0.62 * (c + 0.12 * (1.5 * c * c - 0.5));
  }
  const absLat = Math.abs(input.latRad);
  const gStd = 0.44 * (Math.cos(absLat) - INV_MEAN_COS_LAT);
  const gInv = 0.22 * (Math.sin(absLat) - MEAN_SIN_ABS_LAT);
  const inv = clamp(input.invBlend ?? 0, 0, 1);
  return gStd * (1 - inv) + gInv * inv;
}

/**
 * Exact TypeScript mirror of `applyClampedLapseRate` in `samplePlanet.wgsl`.
 */
export function applyClampedLapseRateCpu(
  tClimateK: number,
  altKm: number,
  tRefK: number,
  lapseRate: number,
  gravityG: number
): number {
  if (lapseRate <= 0.001 || altKm <= 0.0) {
    return Math.max(15.0, tClimateK);
  }
  const gravityScale = clamp(gravityG, 0.25, 3.0);
  const lapseKPerKm = (lapseRate / 8.0) * (0.65 + 0.35 * gravityScale);
  const tropoKm = clamp(14.0 / gravityScale, 6.0, 28.0);
  const effAltKm = tropoKm * (1.0 - Math.exp(-altKm / tropoKm));
  const exosphereFloorK = Math.max(35.0, tRefK * 0.68);
  const maxDropK = Math.max(0.0, tClimateK - exosphereFloorK);
  const dropK = Math.min(effAltKm * lapseKPerKm, maxDropK);
  return Math.max(15.0, tClimateK - dropK);
}

/**
 * Evaluates local surface temperature using the decoupled `T_eq` + uniform greenhouse
 * baseline formula and independent vertical lapse rate.
 */
export function evalLocalSurfaceTempK(input: {
  tEqK: number;
  tSurfK: number;
  damping: number;
  latRad: number;
  isTidallyLocked?: boolean;
  cosPsi?: number;
  invBlend?: number;
  altKm?: number;
  lapseRate?: number;
  gravityG?: number;
}): number {
  const tEq = Math.max(15, input.tEqK);
  const tSurf = Math.max(15, input.tSurfK);
  const deltaTGH = tSurf - tEq;
  const g = evalZeroMeanTempPerturbation({
    latRad: input.latRad,
    isTidallyLocked: Boolean(input.isTidallyLocked),
    cosPsi: input.cosPsi,
    invBlend: input.invBlend,
  });
  const tSea = Math.max(15, tEq * (1 + clamp(input.damping, 0, 1) * g) + deltaTGH);
  if (input.altKm && input.altKm > 0 && input.lapseRate !== undefined) {
    return applyClampedLapseRateCpu(
      tSea,
      input.altKm,
      tSurf,
      input.lapseRate,
      input.gravityG ?? 1.0
    );
  }
  return tSea;
}
