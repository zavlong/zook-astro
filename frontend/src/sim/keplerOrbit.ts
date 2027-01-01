/**
 * Zook Astro — Pure 3D Keplerian Orbital Mechanics Helper
 *
 * Zero React, zero DOM, zero Three.js dependencies.
 * Matches `solveKeplerE` and `sampleOrbitPoint3D` in
 * `src/components/stargen/generation/system3DMath.ts` bit-for-bit so headless
 * physics, intercept solving, CCD, and 3D rendering share identical 3D orbits
 * including eccentricity (`e`) and orbital inclination (`incDeg`).
 */

export interface KeplerOrbitElements {
  semiMajorAxisAU: number;
  ecc?: number;
  incDeg?: number;
  omegaNodeDeg?: number;
  argPeriDeg?: number;
}

export interface Coord3DAU {
  xAU: number;
  yAU: number;
  zAU: number;
}

/**
 * Solves Kepler's Equation `M = E - e sin(E)` with 5 Newton-Raphson iterations.
 */
export function solveKeplerEccentricAnomaly(meanAnomaly: number, ecc: number): number {
  const e = Math.max(0, Math.min(0.92, ecc));
  const twoPi = Math.PI * 2;
  let M = meanAnomaly % twoPi;
  if (M > Math.PI) M -= twoPi;
  else if (M < -Math.PI) M += twoPi;
  let E = M;
  for (let i = 0; i < 5; i++) {
    const f = E - e * Math.sin(E) - M;
    const fp = 1 - e * Math.cos(E);
    E -= f / Math.max(1e-4, fp);
  }
  return E;
}

/**
 * Computes exact 3D inclined elliptical orbital coordinates (+Y up) in AU
 * around the host star at local origin.
 */
export function sampleKeplerOrbit3DAU(
  aAU: number,
  ecc: number,
  incDeg: number,
  omegaNodeDeg: number,
  argPeriDeg: number,
  meanAnomaly: number
): Coord3DAU {
  const e = Math.max(0, Math.min(0.9, ecc || 0));
  const E = solveKeplerEccentricAnomaly(meanAnomaly, e);
  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const bScale = Math.sqrt(Math.max(0.05, 1 - e * e));

  const xp = aAU * (cosE - e);
  const yp = aAU * bScale * sinE;

  const inc = ((incDeg || 0) * Math.PI) / 180;
  const omega = ((omegaNodeDeg || 0) * Math.PI) / 180;
  const arg = ((argPeriDeg || 0) * Math.PI) / 180;

  const cO = Math.cos(omega);
  const sO = Math.sin(omega);
  const cW = Math.cos(arg);
  const sW = Math.sin(arg);
  const cI = Math.cos(inc);
  const sI = Math.sin(inc);

  const xAU = (cO * cW - sO * sW * cI) * xp + (-cO * sW - sO * cW * cI) * yp;
  const zAU = (sO * cW + cO * sW * cI) * xp + (-sO * sW + cO * cW * cI) * yp;
  const yAU = sW * sI * xp + cW * sI * yp;
  return { xAU, yAU, zAU };
}

/**
 * Analytic 3D orbital velocity vector in AU/month corresponding to
 * `sampleKeplerOrbit3DAU` via `dE/dM = 1 / (1 - e cos E)`.
 */
export function computeKeplerOrbitVelocity3DAU(
  aAU: number,
  ecc: number,
  incDeg: number,
  omegaNodeDeg: number,
  argPeriDeg: number,
  meanAnomaly: number,
  omegaRadPerMonth: number
): Coord3DAU {
  const e = Math.max(0, Math.min(0.9, ecc || 0));
  const E = solveKeplerEccentricAnomaly(meanAnomaly, e);
  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const bScale = Math.sqrt(Math.max(0.05, 1 - e * e));

  const dEdM = 1 / Math.max(1e-4, 1 - e * cosE);
  const dxpdM = -aAU * sinE * dEdM;
  const dypdM = aAU * bScale * cosE * dEdM;

  const inc = ((incDeg || 0) * Math.PI) / 180;
  const omega = ((omegaNodeDeg || 0) * Math.PI) / 180;
  const arg = ((argPeriDeg || 0) * Math.PI) / 180;

  const cO = Math.cos(omega);
  const sO = Math.sin(omega);
  const cW = Math.cos(arg);
  const sW = Math.sin(arg);
  const cI = Math.cos(inc);
  const sI = Math.sin(inc);

  return {
    xAU: ((cO * cW - sO * sW * cI) * dxpdM + (-cO * sW - sO * cW * cI) * dypdM) * omegaRadPerMonth,
    zAU: ((sO * cW + cO * sW * cI) * dxpdM + (-sO * sW + cO * cW * cI) * dypdM) * omegaRadPerMonth,
    yAU: (sW * sI * dxpdM + cW * sI * dypdM) * omegaRadPerMonth,
  };
}
