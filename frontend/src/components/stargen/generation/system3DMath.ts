/**
 * Pure orbital kinematics, Kepler solver, scale conversions, and belt buffer
 * math for 3D Star System layouts (zero React, zero Three.js).
 */

import type { RealisticStarSystemResult } from '../../../core/data/starSystemData';
import type { RealisticStarNode } from '../../../types/astrophysics';
import { computeSystem2DLayout, keplerAngularVelRadPerYr } from '../math/kepler';
import type { System3DBlueprint, System3DScaleMode } from './system3DTypes';

export const SOLAR_TO_EARTH_RADII = 109.076;
export const JUPITER_EARTH_RADII = 11.209;
export const GAME_STAR_LOG_COEFF = 0.32;
export const GAME_SUN_VISUAL_RADIUS =
  GAME_STAR_LOG_COEFF * Math.log1p(SOLAR_TO_EARTH_RADII * 2.0);
export const GAME_PLANET_LOG_COEFF =
  GAME_SUN_VISUAL_RADIUS / Math.log1p(JUPITER_EARTH_RADII * 2.0);

export function clamp3D(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function planetIndexToLetter(n: number): string {
  if (n >= 1 && n <= 25) return String.fromCharCode(97 + n);
  return `p${n}`;
}

export function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizePairKey(raw: string): string {
  return raw.replace(/[\s+()]/g, '').replace(/ptype/gi, '').toUpperCase();
}

export function parseZoneAnchor(zone: { title: string; starLabel?: string }): {
  kind: 'star' | 'circumbinary';
  anchorKey: string;
} {
  const t = (zone.title || '').trim();
  if (t.startsWith('Circumbinary ')) {
    const pairName = t
      .replace('Circumbinary ', '')
      .replace(/\s*\(P-Type\)/i, '')
      .trim();
    return { kind: 'circumbinary', anchorKey: normalizePairKey(pairName) };
  }
  if (t.startsWith('Star ')) {
    return { kind: 'star', anchorKey: t.charAt(5).toUpperCase() };
  }
  const lbl = (zone.starLabel || 'A').trim().toUpperCase();
  if (lbl.length > 1 && /[A-D]/.test(lbl)) {
    return { kind: 'circumbinary', anchorKey: normalizePairKey(lbl) };
  }
  return { kind: 'star', anchorKey: lbl || 'A' };
}

export function getSplitAngularVel(a_AU: number, mTot: number): number {
  return keplerAngularVelRadPerYr(a_AU, mTot);
}

/**
 * Converts local physical semi-major axis (AU) into disciplined 3D scene units.
 */
export function auToSceneRadius(
  aAU: number,
  mode: System3DScaleMode,
  linearUnitsPerAU = 14,
  sqrtUnitsPerSqrtAU = 32
): number {
  const a = Math.max(0, aAU);
  if (mode === 'game') {
    return Math.min(8000, a * linearUnitsPerAU);
  }
  if (mode === 'true') {
    return Math.min(2800, a * linearUnitsPerAU);
  }
  if (mode === 'sqrt') {
    return Math.min(960, Math.sqrt(a) * sqrtUnitsPerSqrtAU);
  }
  return 19.5 * Math.log1p(a * 6.0);
}

/**
 * Exact inverse of `auToSceneRadius`: converts a 3D scene radial distance back to AU.
 */
export function sceneRadiusToAU(
  rScene: number,
  mode: System3DScaleMode,
  linearUnitsPerAU = 14,
  sqrtUnitsPerSqrtAU = 32
): number {
  const r = Math.max(0, rScene);
  if (mode === 'game' || mode === 'true') {
    return r / Math.max(1e-4, linearUnitsPerAU);
  }
  if (mode === 'sqrt') {
    const s = r / Math.max(1e-4, sqrtUnitsPerSqrtAU);
    return s * s;
  }
  return Math.max(0, (Math.exp(r / 19.5) - 1) / 6.0);
}

/**
 * Converts a star-relative ecliptic 3D scene point (x, z) to physical AU coordinates (xAU, zAU).
 */
export function scenePointToAU(
  x: number,
  z: number,
  blueprint: Pick<System3DBlueprint, 'scaleMode' | 'linearUnitsPerAU' | 'sqrtUnitsPerSqrtAU'>
): { xAU: number; zAU: number } {
  const rScene = Math.hypot(x, z);
  if (rScene < 1e-6) return { xAU: 0, zAU: 0 };
  const rAU = sceneRadiusToAU(
    rScene,
    blueprint.scaleMode,
    blueprint.linearUnitsPerAU,
    blueprint.sqrtUnitsPerSqrtAU
  );
  const scale = rAU / rScene;
  return {
    xAU: Math.round(x * scale * 1000) / 1000,
    zAU: Math.round(z * scale * 1000) / 1000,
  };
}

/**
 * Converts physical ecliptic AU coordinates (xAU, zAU) into star-relative 3D scene coordinates [x, z].
 */
export function auPointToScene(
  xAU: number,
  zAU: number,
  blueprint: Pick<System3DBlueprint, 'scaleMode' | 'linearUnitsPerAU' | 'sqrtUnitsPerSqrtAU'>
): [number, number] {
  const rAU = Math.hypot(xAU, zAU);
  if (rAU < 1e-6) return [0, 0];
  const rScene = auToSceneRadius(
    rAU,
    blueprint.scaleMode,
    blueprint.linearUnitsPerAU,
    blueprint.sqrtUnitsPerSqrtAU
  );
  const scale = rScene / rAU;
  return [xAU * scale, zAU * scale];
}

/**
 * Converts full 3D heliocentric AU coordinates `(xAU, yAU, zAU)` into star-relative
 * 3D scene coordinates `[x, y, z]`, matching `sampleOrbitPoint3D` bit-for-bit in
 * linear `'game'` and `'true'` scale modes.
 */
export function auPoint3DToScene(
  xAU: number,
  yAU: number,
  zAU: number,
  blueprint: Pick<System3DBlueprint, 'scaleMode' | 'linearUnitsPerAU' | 'sqrtUnitsPerSqrtAU'>
): [number, number, number] {
  const rAU = Math.hypot(xAU, yAU, zAU);
  if (rAU < 1e-6) return [0, 0, 0];
  const rScene = auToSceneRadius(
    rAU,
    blueprint.scaleMode,
    blueprint.linearUnitsPerAU,
    blueprint.sqrtUnitsPerSqrtAU
  );
  const scale = rScene / rAU;
  return [xAU * scale, yAU * scale, zAU * scale];
}

/**
 * Solves Kepler's Equation M = E - e sin(E) with 5 Newton-Raphson iterations.
 */
export function solveKeplerE(meanAnomaly: number, ecc: number): number {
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
 * Computes exact 3D inclined elliptical orbital coordinates (+Y up) around local origin.
 */
export function sampleOrbitPoint3D(
  aScene: number,
  e: number,
  incDeg: number,
  omegaNodeDeg: number,
  argPeriDeg: number,
  meanAnomaly: number
): [number, number, number] {
  const ecc = Math.max(0, Math.min(0.9, e));
  const E = solveKeplerE(meanAnomaly, ecc);
  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const bScale = Math.sqrt(Math.max(0.05, 1 - ecc * ecc));

  const xp = aScene * (cosE - ecc);
  const yp = aScene * bScale * sinE;

  const inc = (incDeg * Math.PI) / 180;
  const omega = (omegaNodeDeg * Math.PI) / 180;
  const arg = (argPeriDeg * Math.PI) / 180;

  const cO = Math.cos(omega);
  const sO = Math.sin(omega);
  const cW = Math.cos(arg);
  const sW = Math.sin(arg);
  const cI = Math.cos(inc);
  const sI = Math.sin(inc);

  const x = (cO * cW - sO * sW * cI) * xp + (-cO * sW - sO * cW * cI) * yp;
  const z = (sO * cW + cO * sW * cI) * xp + (-sO * sW + cO * cW * cI) * yp;
  const y = sW * sI * xp + cW * sI * yp;
  return [x, y, z];
}

/**
 * Builds closed line-segment vertices for a 3D inclined elliptical orbit.
 */
export function buildOrbitLinePositions(
  aScene: number,
  e: number,
  incDeg: number,
  omegaNodeDeg: number,
  argPeriDeg: number,
  segments = 128
): Float32Array {
  const out = new Float32Array(segments * 2 * 3);
  let ptr = 0;
  let prev = sampleOrbitPoint3D(aScene, e, incDeg, omegaNodeDeg, argPeriDeg, 0);
  for (let i = 1; i <= segments; i++) {
    const M = (i / segments) * Math.PI * 2;
    const curr = sampleOrbitPoint3D(aScene, e, incDeg, omegaNodeDeg, argPeriDeg, M);
    out[ptr++] = prev[0];
    out[ptr++] = prev[1];
    out[ptr++] = prev[2];
    out[ptr++] = curr[0];
    out[ptr++] = curr[1];
    out[ptr++] = curr[2];
    prev = curr;
  }
  return out;
}

/**
 * Generates deterministic 3D rocky or icy asteroid/Kuiper belt point buffers.
 */
export function buildBeltCloudBuffers(
  aScene: number,
  widthScene: number,
  incDeg: number,
  seed: number,
  isIcy: boolean
): { positions: Float32Array; colors: Float32Array; sizes: Float32Array; count: number } {
  const rand = mulberry32(seed);
  const count = isIcy ? 540 : 380;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const incRad = (incDeg * Math.PI) / 180;
  const cI = Math.cos(incRad);
  const sI = Math.sin(incRad);
  const halfW = Math.max(0.45, widthScene * 0.5);

  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    const radialOffset = (rand() + rand() - 1) * halfW;
    const r = Math.max(1.2, aScene + radialOffset);
    const localX = Math.cos(theta) * r;
    const localZ = Math.sin(theta) * r;
    const localY = (rand() - 0.5) * Math.max(0.32, halfW * 0.36);

    positions[i * 3] = localX;
    positions[i * 3 + 1] = localY * cI - localZ * sI;
    positions[i * 3 + 2] = localY * sI + localZ * cI;

    const shade = 0.52 + rand() * 0.48;
    if (isIcy) {
      colors[i * 3] = 0.56 * shade;
      colors[i * 3 + 1] = 0.74 * shade;
      colors[i * 3 + 2] = 0.94 * shade;
    } else {
      colors[i * 3] = 0.68 * shade;
      colors[i * 3 + 1] = 0.58 * shade;
      colors[i * 3 + 2] = 0.48 * shade;
    }
    sizes[i] = rand() > 0.92 ? 2.2 + rand() * 1.2 : 0.9 + rand() * 1.1;
  }

  return { positions, colors, sizes, count };
}

export function isStarBlackHole(star: RealisticStarNode): { isBH: boolean; isSMBH: boolean } {
  const sp = (star.spectralType || '').toLowerCase();
  const cat = (star.category || '').toLowerCase();
  const isSMBH = star.mass > 999999 || sp.includes('smbh');
  const isBH =
    !isSMBH &&
    (cat.includes('black hole') ||
      sp.includes('black hole') ||
      sp === 'bh' ||
      sp.startsWith('bh ') ||
      sp.startsWith('bh(') ||
      sp.includes('/ bh'));
  return { isBH, isSMBH };
}

export function getStarPhysicalEarthRadii(
  star: RealisticStarNode,
  isBH: boolean,
  isSMBH: boolean
): number {
  if (isSMBH) {
    return Math.max(4.244, star.radius || 4.244) * SOLAR_TO_EARTH_RADII;
  }
  if (star.radius && star.radius > 0) {
    return star.radius * SOLAR_TO_EARTH_RADII;
  }
  if (isBH) {
    return 0.0002 * SOLAR_TO_EARTH_RADII;
  }
  return Math.pow(Math.max(0.08, star.mass || 1), 0.78) * SOLAR_TO_EARTH_RADII;
}

export function bodyEarthRadiiToScene(
  rEarth: number,
  mode: System3DScaleMode,
  linearBodyScale: number,
  sqrtBodyScale: number,
  isCompactRemnant = false,
  isStar = false
): number {
  const r = Math.max(0.01, rEarth);
  if (mode === 'game') {
    if (isStar) {
      return Math.max(isCompactRemnant ? 0.25 : 0.35, GAME_STAR_LOG_COEFF * Math.log1p(r * 2.0));
    }
    return Math.max(0.08, GAME_PLANET_LOG_COEFF * Math.log1p(r * 2.0));
  }
  if (mode === 'true') {
    return Math.max(isCompactRemnant ? 0.015 : 0.00015, r * linearBodyScale);
  }
  if (mode === 'sqrt') {
    return Math.max(isCompactRemnant ? 0.14 : 0.005, Math.sqrt(r) * sqrtBodyScale);
  }
  return Math.max(isCompactRemnant ? 0.25 : 0.01, 0.32 * Math.log1p(r * 2.0));
}

/**
 * Evaluates hierarchical 3D positions of all stars and planetary zones directly
 * from `blueprint.splitKinematics`.
 */
export function evaluateBlueprintCenters3D(
  blueprint: System3DBlueprint,
  timeYr: number
): {
  starPos3D: Record<string, [number, number, number]>;
  zoneCenters3D: [number, number, number][];
  baryPos3D: Record<string, [number, number, number]>;
} {
  const posMap: Record<string, [number, number, number]> = {};

  if (blueprint.stars.length <= 1 || blueprint.splitKinematics.length === 0) {
    for (const s of blueprint.stars) {
      posMap[s.label.toUpperCase()] = [0, 0, 0];
    }
  } else {
    for (const sp of blueprint.splitKinematics) {
      const parentPos = sp.parentBaryKey ? posMap[sp.parentBaryKey] || [0, 0, 0] : [0, 0, 0];
      const ang = sp.initialAngle + timeYr * sp.angularVel;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      posMap[sp.child1Key] = [
        parentPos[0] - sp.r1Scene * ca,
        parentPos[1],
        parentPos[2] - sp.r1Scene * sa,
      ];
      posMap[sp.child2Key] = [
        parentPos[0] + sp.r2Scene * ca,
        parentPos[1],
        parentPos[2] + sp.r2Scene * sa,
      ];
    }
    blueprint.stars.forEach((s) => {
      const key = s.label.toUpperCase();
      if (!posMap[key]) posMap[key] = [0, 0, 0];
    });
  }

  const starPos3D: Record<string, [number, number, number]> = {};
  for (const s of blueprint.stars) {
    starPos3D[s.label] = posMap[s.label.toUpperCase()] || [0, 0, 0];
  }
  const zoneCenters3D = blueprint.zones.map((z) => posMap[z.anchorKey] || [0, 0, 0]);
  return { starPos3D, zoneCenters3D, baryPos3D: posMap };
}

/**
 * Backward-compatible helper delegating to the 2D AU layout when called outside a blueprint.
 */
export function evaluateZoneAndStarCenters3D(
  systemResult: RealisticStarSystemResult,
  timeYr: number,
  scaleMode: System3DScaleMode
): {
  starPos3D: Record<string, [number, number, number]>;
  zoneCenters3D: [number, number, number][];
} {
  const layout = computeSystem2DLayout(systemResult, timeYr);
  const mapAU = (x: number, y: number): [number, number, number] => {
    const rAU = Math.hypot(x, y);
    if (rAU < 1e-5) return [0, 0, 0];
    const rScene = auToSceneRadius(rAU, scaleMode);
    const s = rScene / rAU;
    return [x * s, 0, y * s];
  };

  const starPos3D: Record<string, [number, number, number]> = {};
  for (const [label, p] of Object.entries(layout.starPos)) {
    starPos3D[label] = mapAU(p.x, p.y);
  }
  const zoneCenters3D = layout.zoneCenters.map((p) => mapAU(p.x, p.y));
  return { starPos3D, zoneCenters3D };
}
