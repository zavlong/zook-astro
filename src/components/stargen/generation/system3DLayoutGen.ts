/**
 * Zook Astro — Pure 3D Star System Layout, Orbit & Belt Generator
 *
 * Pure generation layer: ZERO Three.js, ZERO React, ZERO DOM dependencies.
 * Transforms renderer-agnostic `RealisticStarSystemResult` into deterministic
 * 3D Keplerian orbital paths, disciplined hierarchical multi-star separations,
 * strictly exterior P-type circumbinary zones, and surface-view-matched
 * planetary color palettes.
 */

import type {
  RealisticBeltBody,
  RealisticPlanetBody,
  RealisticPlanetaryZone,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import { getStarSpectralPalette } from '../../../core/data/starPaletteData';
import { teffToHex } from '../../../core/astrophysics/colors';
import { derivePlanetarySurfaceVisualPalette } from '../surface/surfaceGenMath';
import {
  computeSystem2DLayout,
  getMoonAngularVelRadPerYr,
  getZoneBodyAngularVelRadPerYr,
  keplerAngularVelRadPerYr,
} from '../math/kepler';

export type System3DScaleMode = 'true' | 'sqrt' | 'compressed';

export interface System3DStarSpec {
  starIdx: number;
  label: string;
  star: RealisticStarNode;
  colorHex: string;
  visualRadius: number;
  isBlackHole: boolean;
  isSMBH: boolean;
  isAccretingBH: boolean;
  isNeutron: boolean;
  isWhiteDwarf: boolean;
  isBrownDwarf: boolean;
  jetSeed: number;
  bdBeltHex?: string;
  bdDeepBeltHex?: string;
  bdCoreHex?: string;
  bdLimbHex?: string;
  bdSeed?: number;
  hasLight: boolean;
}

export interface System3DMoonSpec {
  zoneIdx: number;
  bodyIdx: number;
  moonIdx: number;
  moon: RealisticMoon;
  orbitRadiusScene: number;
  ecc: number;
  incDeg: number;
  omegaNodeDeg: number;
  argPeriDeg: number;
  initialMeanAnomaly: number;
  angularSpeedRadPerYr: number;
  visualRadius: number;
  baseColorHex: string;
  secondColorHex: string;
  oceanColorHex: string;
  iceCapColorHex: string;
  cloudColorHex: string;
  cloudOpacity: number;
  oceanCoverage: number;
  isIcyWorld: boolean;
  isSupercritical: boolean;
  hasOcean: boolean;
  hasLava: boolean;
  hasClouds: boolean;
  atmosphereColorHex: string;
  atmosphereOpacity: number;
  orbitPositions: Float32Array;
  seed: number;
}

export interface System3DPlanetSpec {
  zoneIdx: number;
  bodyIdx: number;
  planetIndexInZone: number;
  planet: RealisticPlanetBody;
  label: string;
  orbitRadiusScene: number;
  ecc: number;
  incDeg: number;
  omegaNodeDeg: number;
  argPeriDeg: number;
  initialMeanAnomaly: number;
  angularSpeedRadPerYr: number;
  axialTiltRad: number;
  rotationSpeedRadPerSec: number;
  isTidallyLocked: boolean;
  visualRadius: number;
  baseColorHex: string;
  secondColorHex: string;
  oceanColorHex: string;
  iceCapColorHex: string;
  cloudColorHex: string;
  cloudOpacity: number;
  oceanCoverage: number;
  isIcyWorld: boolean;
  isIceGiant: boolean;
  isSupercritical: boolean;
  gasFrac: number;
  iceFrac: number;
  rockFrac: number;
  hasOcean: boolean;
  hasLava: boolean;
  hasClouds: boolean;
  atmosphereColorHex: string;
  atmosphereOpacity: number;
  hasRings: boolean;
  ringInnerRadius: number;
  ringOuterRadius: number;
  ringColorHex: string;
  ringOpacity: number;
  isHabitable: boolean;
  habitableKind: 'none' | 'water' | 'ammonia';
  orbitPositions: Float32Array;
  moons: System3DMoonSpec[];
  seed: number;
}

export interface System3DBeltSpec {
  zoneIdx: number;
  bodyIdx: number;
  belt: RealisticBeltBody;
  label: string;
  positions: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
  count: number;
  angularSpeedRadPerYr: number;
  isIcy: boolean;
}

export interface System3DZoneSpec {
  zoneIdx: number;
  title: string;
  hostStarLabel: string;
  hostStarColorHex: string;
  kind: 'star' | 'circumbinary';
  anchorKey: string;
  hzInnerScene: number;
  hzOuterScene: number;
  ammoniaHzInnerScene: number;
  ammoniaHzOuterScene: number;
  snowLineScene: number;
  planets: System3DPlanetSpec[];
  belts: System3DBeltSpec[];
}

export interface System3DSplitKinematic {
  pair: string;
  parentBaryKey: string | null;
  child1Key: string;
  child2Key: string;
  r1Scene: number;
  r2Scene: number;
  angularVel: number;
  initialAngle: number;
  orbit1Positions: Float32Array;
  orbit2Positions: Float32Array;
}

export interface System3DBlueprint {
  scaleMode: System3DScaleMode;
  stars: System3DStarSpec[];
  zones: System3DZoneSpec[];
  splitKinematics: System3DSplitKinematic[];
  defaultCameraDistance: number;
  maxExtentScene: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function planetIndexToLetter(n: number): string {
  if (n >= 1 && n <= 25) return String.fromCharCode(97 + n); // 1 -> 'b', 2 -> 'c', ...
  return `p${n}`;
}

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizePairKey(raw: string): string {
  return raw.replace(/[\s+()]/g, '').replace(/ptype/gi, '').toUpperCase();
}

function parseZoneAnchor(zone: { title: string; starLabel?: string }): {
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

function getSplitAngularVel(a_AU: number, mTot: number): number {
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
  if (mode === 'true') {
    return Math.min(2800, a * linearUnitsPerAU);
  }
  if (mode === 'sqrt') {
    return Math.min(960, Math.sqrt(a) * sqrtUnitsPerSqrtAU);
  }
  return 19.5 * Math.log1p(a * 6.0);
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

function isStarBlackHole(star: RealisticStarNode): { isBH: boolean; isSMBH: boolean } {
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

const SOLAR_TO_EARTH_RADII = 109.076;

function getStarPhysicalEarthRadii(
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

/**
 * Unified sphere-radius scaling for stars, planets, and moons.
 * Preserves exact physical ratios in Linear mode (1 R☉ ≈ 109.08 R⊕),
 * square-root ratios in Sqrt mode (r ∝ √R), and compressed ratios in Log mode.
 */
function bodyEarthRadiiToScene(
  rEarth: number,
  mode: System3DScaleMode,
  linearBodyScale: number,
  sqrtBodyScale: number,
  isCompactRemnant = false
): number {
  const r = Math.max(0.01, rEarth);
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
 * from `blueprint.splitKinematics` so stars orbit using the exact same scene-unit
 * separations that bound exterior circumbinary P-type shells.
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
    // splitKinematics is ordered parent-first so parent barycenters are always ready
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
    // Ensure any unmapped star has a defined position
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

function buildZoneSpec(
  zone: RealisticPlanetaryZone,
  zoneIdx: number,
  kind: 'star' | 'circumbinary',
  anchorKey: string,
  minInnerR: number,
  hostRadius: number,
  scaleMode: System3DScaleMode,
  linearUnitsPerAU: number,
  sqrtUnitsPerSqrtAU: number,
  linearBodyScale: number,
  sqrtBodyScale: number,
  sysSeed: number,
  hStars: RealisticStarNode[],
  systemName: string,
  isMultiStar: boolean
): { spec: System3DZoneSpec; outerExtent: number } {
  const hostStarLabel =
    zone.starLabel || (zone.title.startsWith('Star ') ? zone.title.charAt(5) : 'A');
  const rawBodies = zone.bodies || [];
  const firstBodyA = rawBodies.reduce(
    (mn, b) => (b.a > 0 && b.a < mn ? b.a : mn),
    zone.a_in > 0 ? zone.a_in : Infinity
  );
  const aRefAU =
    kind === 'circumbinary'
      ? Math.max(0.01, Math.min(zone.a_in || firstBodyA || 0.5, Number.isFinite(firstBodyA) ? firstBodyA : 0.5))
      : 0;
  const aRefScene =
    kind === 'circumbinary'
      ? auToSceneRadius(aRefAU, scaleMode, linearUnitsPerAU, sqrtUnitsPerSqrtAU)
      : 0;

  const mapRadius = (aAU: number): number => {
    const base = auToSceneRadius(aAU, scaleMode, linearUnitsPerAU, sqrtUnitsPerSqrtAU);
    if (kind === 'circumbinary') {
      return Math.max(base, minInnerR + Math.max(0, base - aRefScene));
    }
    return Math.max(
      scaleMode === 'true' ? hostRadius + 0.35 : scaleMode === 'sqrt' ? hostRadius + 1.2 : minInnerR,
      base
    );
  };

  const lum = Math.max(1e-4, zone.lum || 1);
  const sqrtLum = Math.sqrt(lum);
  const hzInAU = Math.max(0.01, 0.85 * sqrtLum);
  const hzOutAU = Math.max(0.02, 1.65 * sqrtLum);
  const nh3InAU = Math.max(0.02, 1.7 * sqrtLum);
  const nh3OutAU = Math.max(0.04, 4.2 * sqrtLum);
  const snowAU = Math.max(0.02, zone.a_snow || 2.7 * sqrtLum);

  let hzInnerScene = 0;
  let hzOuterScene = 0;
  if (!(kind === 'circumbinary' && hzOutAU < (zone.a_in || 0) * 0.85)) {
    hzInnerScene = mapRadius(hzInAU);
    hzOuterScene = mapRadius(hzOutAU);
    if (kind === 'circumbinary') {
      hzInnerScene = Math.max(minInnerR - 1.5, hzInnerScene);
      hzOuterScene = Math.max(hzInnerScene + 1.2, hzOuterScene);
    } else if (hzOuterScene < hzInnerScene + 0.45) {
      hzOuterScene = hzInnerScene + 0.45;
    }
  }

  let ammoniaHzInnerScene = 0;
  let ammoniaHzOuterScene = 0;
  if (!(kind === 'circumbinary' && nh3OutAU < (zone.a_in || 0) * 0.85)) {
    ammoniaHzInnerScene = mapRadius(nh3InAU);
    ammoniaHzOuterScene = mapRadius(nh3OutAU);
    if (kind === 'circumbinary') {
      ammoniaHzInnerScene = Math.max(minInnerR - 1.5, ammoniaHzInnerScene);
      ammoniaHzOuterScene = Math.max(ammoniaHzInnerScene + 1.2, ammoniaHzOuterScene);
    } else if (ammoniaHzOuterScene < ammoniaHzInnerScene + 0.45) {
      ammoniaHzOuterScene = ammoniaHzInnerScene + 0.45;
    }
    if (hzOuterScene > 0 && ammoniaHzInnerScene < hzOuterScene + 0.08) {
      ammoniaHzInnerScene = hzOuterScene + 0.08;
      if (ammoniaHzOuterScene < ammoniaHzInnerScene + 0.45) {
        ammoniaHzOuterScene = ammoniaHzInnerScene + 0.45;
      }
    }
  }

  let snowLineScene = 0;
  if (!(kind === 'circumbinary' && snowAU < (zone.a_in || 0) * 0.85)) {
    snowLineScene = mapRadius(snowAU);
  }

  // Sort bodies ascending by semi-major axis so monotonic collision spacing keeps orbital order
  const indexedBodies = rawBodies
    .map((body, bodyIdx) => ({ body, bodyIdx }))
    .sort((a, b) => (a.body.a || 0) - (b.body.a || 0));

  const planets: System3DPlanetSpec[] = [];
  const belts: System3DBeltSpec[] = [];
  const isTrueScale = scaleMode === 'true';
  const isSqrtScale = scaleMode === 'sqrt';
  let prevReach =
    kind === 'circumbinary'
      ? minInnerR - 1.5
      : hostRadius + (isTrueScale ? 0.35 : isSqrtScale ? 1.0 : 1.4);
  let outerExtent = Math.max(hostRadius + 2.2, kind === 'circumbinary' ? minInnerR : 0);
  let pCounter = 0;

  for (const { body, bodyIdx } of indexedBodies) {
    if (body.kind === 'belt') {
      const mappedA = mapRadius(body.a);
      const wScene = clamp(mappedA * 0.075, 0.9, 3.8);
      const aScene = Math.max(mappedA, prevReach + wScene * 0.5 + 1.2);
      const isIcy =
        body.role.toLowerCase().includes('kuiper') ||
        body.role.toLowerCase().includes('icy') ||
        body.a >= (zone.a_snow || 2.7);
      const buf = buildBeltCloudBuffers(
        aScene,
        wScene,
        body.incDeg || 0,
        (sysSeed ^ (zoneIdx * 7919 + bodyIdx * 104729)) >>> 0,
        isIcy
      );
      belts.push({
        zoneIdx,
        bodyIdx,
        belt: body,
        label: body.role || (isIcy ? 'Kuiper Belt' : 'Asteroid Belt'),
        ...buf,
        angularSpeedRadPerYr: keplerAngularVelRadPerYr(body.a, zone.mass || 1),
        isIcy,
      });
      prevReach = Math.max(prevReach, aScene + wScene * 0.5);
      outerExtent = Math.max(outerExtent, aScene + wScene * 0.5 + 0.8);
      continue;
    }

    pCounter++;
    const pRand = mulberry32((sysSeed ^ (zoneIdx * 4099 + bodyIdx * 2654435761)) >>> 0);
    const palette = derivePlanetarySurfaceVisualPalette(body, null, zone, hStars);
    const rEarth = Math.max(0.15, body.radiusEarth || 1);
    const isGiantVisual =
      palette.isGasGiant ||
      palette.isIceGiant ||
      palette.isSupercritical ||
      (body.gasFrac ?? 0) >= 0.15;
    const visualRadius = bodyEarthRadiiToScene(
      rEarth,
      scaleMode,
      linearBodyScale,
      sqrtBodyScale
    );

    const hasRings = Boolean(body.ringSystem || body.rings);
    const ringInnerRp = body.ringSystem?.innerRadiusRp ?? 1.42;
    const ringOuterRp = body.ringSystem?.outerRadiusRp ?? 2.35;
    const ringOuterRadius = visualRadius * clamp(ringOuterRp, 1.95, 2.95);
    const ringIce = body.ringSystem?.iceFrac ?? 0.6;
    const ringColorHex =
      ringIce > 0.55 ? '#cbd5e1' : ringIce > 0.25 ? '#d6c3a5' : '#94a3b8';

    const moons: System3DMoonSpec[] = (body.moons || []).slice(0, 6).map((moon, moonIdx) => {
      const mRand = mulberry32((sysSeed ^ (zoneIdx * 997 + bodyIdx * 131 + moonIdx * 8191)) >>> 0);
      const mPalette = derivePlanetarySurfaceVisualPalette(body, moon, zone, hStars);
      const moonREarth =
        moon.radiusKm > 0 ? moon.radiusKm / 6371 : Math.max(0.005, moon.radiusEarth || 0.2);
      const mRad = bodyEarthRadiiToScene(
        moonREarth,
        scaleMode,
        linearBodyScale,
        sqrtBodyScale
      );
      const moonBaseR = hasRings
        ? ringOuterRadius +
          Math.max(isTrueScale ? 0.04 : 0.18, visualRadius * (isTrueScale ? 0.75 : 0.55))
        : visualRadius * (isTrueScale ? 2.4 : 1.9) + mRad * 1.8 + (isTrueScale ? 0.02 : 0.12);
      const moonStepR = Math.max(
        mRad * 3.0,
        visualRadius * (isTrueScale ? 1.45 : 0.75) + (isTrueScale ? 0.02 : 0.14)
      );
      const moonOrbitR = moonBaseR + moonIdx * moonStepR;
      return {
        zoneIdx,
        bodyIdx,
        moonIdx,
        moon,
        orbitRadiusScene: moonOrbitR,
        ecc: Math.max(0, Math.min(0.3, moon.e || 0)),
        incDeg: Math.max(-18, Math.min(18, moon.incDeg || (mRand() - 0.5) * 10)),
        omegaNodeDeg: mRand() * 360,
        argPeriDeg: mRand() * 360,
        initialMeanAnomaly: mRand() * Math.PI * 2,
        angularSpeedRadPerYr: getMoonAngularVelRadPerYr(moon, moonIdx),
        visualRadius: mRad,
        baseColorHex: mPalette.baseColorHex,
        secondColorHex: mPalette.secondColorHex,
        oceanColorHex: mPalette.oceanColorHex,
        iceCapColorHex: mPalette.iceCapColorHex,
        cloudColorHex: mPalette.cloudColorHex,
        cloudOpacity: mPalette.cloudOpacity,
        oceanCoverage: mPalette.oceanCoverage,
        isIcyWorld: mPalette.isIcyWorld,
        isSupercritical: mPalette.isSupercritical,
        hasOcean: mPalette.hasOcean,
        hasLava: mPalette.hasLava,
        hasClouds: mPalette.hasClouds,
        atmosphereColorHex: mPalette.atmosphereColorHex,
        atmosphereOpacity: mPalette.atmosphereOpacity,
        orbitPositions: buildOrbitLinePositions(
          moonOrbitR,
          Math.max(0, Math.min(0.3, moon.e || 0)),
          Math.max(-18, Math.min(18, moon.incDeg || 0)),
          0,
          0,
          64
        ),
        seed: mRand() * 100,
      };
    });

    const moonMaxReach =
      moons.length > 0
        ? moons[moons.length - 1].orbitRadiusScene +
          moons[moons.length - 1].visualRadius +
          Math.max(0.04, visualRadius * 0.4)
        : hasRings
        ? ringOuterRadius + Math.max(0.04, visualRadius * 0.25)
        : visualRadius * 1.25 + 0.04;

    const ecc = Math.max(0, Math.min(0.65, body.e || 0));
    const periFactor = Math.max(0.18, 1 - ecc);
    const minPeriFromStar =
      hostRadius * (isTrueScale ? 1.85 : isSqrtScale ? 1.75 : 1.65) + visualRadius * 1.4;
    const minSemiMajorFromStar = minPeriFromStar / periFactor;

    const minClearance = Math.max(
      mapRadius(body.a),
      kind === 'circumbinary'
        ? minInnerR + visualRadius
        : Math.max(
            minSemiMajorFromStar,
            hostRadius +
              visualRadius +
              (isTrueScale ? Math.max(0.15, visualRadius * 0.5) : isSqrtScale ? 1.2 : 2.4)
          ),
      prevReach +
        (isTrueScale
          ? Math.max(visualRadius, 0.04) + Math.max(0.12, visualRadius * 0.6)
          : isSqrtScale
          ? Math.max(visualRadius, 0.4) + 0.9
          : Math.max(visualRadius, 0.5) + 1.5)
    );
    const orbitRadiusScene = minClearance;
    prevReach = Math.max(
      prevReach,
      orbitRadiusScene + Math.min(moonMaxReach, isTrueScale ? Math.max(visualRadius * 3, 0.6) : 2.6)
    );
    outerExtent = Math.max(outerExtent, orbitRadiusScene + moonMaxReach);

    const incDeg = Math.max(-25, Math.min(25, body.incDeg || 0));
    const omegaNodeDeg = body.omegaNodeDeg ?? pRand() * 360;
    const argPeriDeg = body.argPeriDeg ?? pRand() * 360;

    const bio = (body.hydrosphere?.biosphere || '').toLowerCase();
    const pClassLower = (body.planetClass || '').toLowerCase();
    const isAmmoniaSolvent =
      body.hydrosphere?.solvent === 'NH3-H2O' || pClassLower.includes('ammonia');
    const hasActiveBio =
      bio.length > 0 && bio !== 'none' && !bio.includes('barren') && !bio.includes('sterile');
    const habitableKind: 'none' | 'water' | 'ammonia' =
      palette.hasOcean && isAmmoniaSolvent
        ? 'ammonia'
        : palette.hasOcean &&
          (hasActiveBio || (body.surfaceTempK >= 220 && body.surfaceTempK <= 330))
        ? 'water'
        : 'none';
    const isHabitable = habitableKind !== 'none';

    const rawName = (body as { name?: string }).name?.trim();
    const letter = planetIndexToLetter(pCounter);
    const planetLabel =
      rawName ||
      (!isMultiStar
        ? `${systemName} ${letter}`
        : kind === 'circumbinary'
        ? `${systemName} ${anchorKey} ${letter}`
        : `${systemName} ${hostStarLabel} ${letter}`);

    const isTidallyLocked = Boolean(
      body.spinState?.toLowerCase().includes('locked') || body.spinState?.includes('1:1')
    );

    planets.push({
      zoneIdx,
      bodyIdx,
      planetIndexInZone: pCounter,
      planet: body,
      label: planetLabel,
      orbitRadiusScene,
      ecc,
      incDeg,
      omegaNodeDeg,
      argPeriDeg,
      initialMeanAnomaly: pRand() * Math.PI * 2,
      angularSpeedRadPerYr: getZoneBodyAngularVelRadPerYr(body, zone.mass || 1),
      axialTiltRad: ((body.axialTiltDeg || 0) * Math.PI) / 180,
      rotationSpeedRadPerSec: isTidallyLocked
        ? 0
        : clamp(8 / Math.max(6, Math.abs(body.rotationHours || 24)), 0.12, 1.4),
      isTidallyLocked,
      visualRadius,
      baseColorHex: palette.baseColorHex,
      secondColorHex: palette.secondColorHex,
      oceanColorHex: palette.oceanColorHex,
      iceCapColorHex: palette.iceCapColorHex,
      cloudColorHex: palette.cloudColorHex,
      cloudOpacity: palette.cloudOpacity,
      oceanCoverage: palette.oceanCoverage,
      isIcyWorld: palette.isIcyWorld,
      isIceGiant: palette.isIceGiant,
      isSupercritical: palette.isSupercritical,
      gasFrac: isGiantVisual ? Math.max(body.gasFrac || 0, 0.2) : body.gasFrac || 0,
      iceFrac: body.iceFrac || 0,
      rockFrac: body.rockFrac || 0,
      hasOcean: palette.hasOcean,
      hasLava: palette.hasLava,
      hasClouds: palette.hasClouds,
      atmosphereColorHex: palette.atmosphereColorHex,
      atmosphereOpacity: palette.atmosphereOpacity,
      hasRings,
      ringInnerRadius: visualRadius * clamp(ringInnerRp, 1.32, 1.75),
      ringOuterRadius,
      ringColorHex,
      ringOpacity: clamp((body.ringSystem?.opticalDepth ?? 0.55) * 0.9, 0.35, 0.85),
      isHabitable,
      habitableKind,
      orbitPositions: buildOrbitLinePositions(orbitRadiusScene, ecc, incDeg, omegaNodeDeg, argPeriDeg, 128),
      moons,
      seed: pRand() * 100,
    });
  }

function hexToRgb01Local(hex: string): [number, number, number] {
  const clean = (hex || '#fff4e6').replace('#', '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [1, 1, 1];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function rgb01ToHexLocal(r: number, g: number, b: number): string {
  const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return `#${toByte(r).toString(16).padStart(2, '0')}${toByte(g).toString(16).padStart(2, '0')}${toByte(b).toString(16).padStart(2, '0')}`;
}

function getStarLightHex(s: RealisticStarNode): string {
  if (isStarBlackHole(s).isBH) return '#ffd6a8';
  return s.colorHex || teffToHex(s.Teff, s.category.includes('Brown Dwarf'));
}

function resolveZoneSunlightHex(
  kind: 'star' | 'circumbinary',
  hostStarLabel: string,
  anchorKey: string,
  hStars: RealisticStarNode[]
): string {
  if (!hStars || hStars.length === 0) return '#fff4e6';
  if (kind === 'star') {
    const match =
      hStars.find((s) => s.label === hostStarLabel) ||
      hStars.find((s) => s.label === anchorKey) ||
      hStars[0];
    return getStarLightHex(match);
  }
  const subset = hStars.filter((s) => s.label && anchorKey.includes(s.label));
  const pool = subset.length > 0 ? subset : hStars;
  let sumW = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  for (const s of pool) {
    const w = Math.max(1e-4, Number.isFinite(s.lumNum) ? s.lumNum : 0.01);
    const [sr, sg, sb] = hexToRgb01Local(getStarLightHex(s));
    r += sr * w;
    g += sg * w;
    b += sb * w;
    sumW += w;
  }
  if (sumW <= 0) return '#fff4e6';
  return rgb01ToHexLocal(r / sumW, g / sumW, b / sumW);
}

  return {
    spec: {
      zoneIdx,
      title: zone.title,
      hostStarLabel,
      hostStarColorHex: resolveZoneSunlightHex(kind, hostStarLabel, anchorKey, hStars),
      kind,
      anchorKey,
      hzInnerScene,
      hzOuterScene,
      ammoniaHzInnerScene,
      ammoniaHzOuterScene,
      snowLineScene,
      planets,
      belts,
    },
    outerExtent,
  };
}

/**
 * Builds the complete hierarchical static blueprint for the 3D Star System Orrery.
 * Pass 1: build S-type circumstellar zones around each star.
 * Pass 2: compute bottom-up binary/trinary/quadruple separations with guaranteed clearance.
 * Pass 3: build every P-type circumbinary zone strictly EXTERIOR to its inner pair.
 */
export function buildSystem3DBlueprint(
  systemResult: RealisticStarSystemResult,
  scaleMode: System3DScaleMode = 'true'
): System3DBlueprint {
  const sysSeed = hashString(systemResult.step1?.id || systemResult.step1?.name || 'system');
  const systemName = (systemResult.step1?.name || 'System').trim();
  const hStars = systemResult.hierarchy?.stars || [];
  const isMultiStar = hStars.length > 1;
  const splits = systemResult.hierarchy?.splits || [];
  const rawZones = systemResult.zones || [];

  // Unified system-wide body scales so stars, planets, and moons share the same physical curve
  const maxStarREarth = Math.max(
    10,
    ...hStars.map((s) => {
      const { isBH, isSMBH } = isStarBlackHole(s);
      return getStarPhysicalEarthRadii(s, isBH, isSMBH);
    })
  );
  const linearBodyScale = clamp(3.5 / maxStarREarth, 0.0008, 0.0075);
  const sqrtBodyScale = clamp(8.0 / Math.sqrt(maxStarREarth), 0.08, 0.22);

  // System-adaptive linear & square-root orbital scales with physical star-radius safety floor
  let maxBodyAU = 0;
  for (const z of rawZones) {
    for (const b of z.bodies || []) {
      if (b.a > maxBodyAU) maxBodyAU = b.a;
    }
  }
  const baseLinearAU = clamp(
    360 / Math.max(0.35, Math.min(45, maxBodyAU > 0 ? maxBodyAU : 10)),
    14.0,
    220.0
  );
  const maxStarVisualLinear = maxStarREarth * linearBodyScale;
  const maxStarAU = Math.max(0.003, maxStarREarth / 23454.8);
  const minStarSafeLinearAU = clamp((maxStarVisualLinear / maxStarAU) * 0.3, 14.0, 180.0);
  const linearUnitsPerAU = Math.max(baseLinearAU, minStarSafeLinearAU);

  const sqrtUnitsPerSqrtAU = clamp(
    240 / Math.sqrt(Math.max(0.25, Math.min(50, maxBodyAU > 0 ? maxBodyAU : 10))),
    32.0,
    145.0
  );

  const stars: System3DStarSpec[] = hStars.map((star, idx) => {
    const { isBH, isSMBH } = isStarBlackHole(star);
    const sp = (star.spectralType || '').toLowerCase();
    const cat = (star.category || '').toLowerCase();
    const isNeutron =
      cat.includes('neutron') ||
      sp.includes('neutron') ||
      sp.includes('pulsar') ||
      sp.includes('psr');
    const starLabelUpper = (star.label || String.fromCharCode(65 + idx)).toUpperCase();
    const hasZoneDebris =
      (systemResult.zones || []).some((z) => {
        const titleUpper = (z.title || '').toUpperCase();
        const matchesStar =
          titleUpper.includes(`STAR ${starLabelUpper}`) ||
          (hStars.length === 1);
        return (
          matchesStar &&
          (z.bodies || []).some((b) => b.kind === 'belt' || b.kind === 'planet')
        );
      });
    const isAccretingBH =
      isSMBH || (isBH && (hStars.length > 1 || hasZoneDebris || (star.Teff || 0) >= 20000));
    const isWhiteDwarf =
      cat.includes('white dwarf') || sp.includes('white dwarf') || /^d[abcoqz]/i.test(sp);
    const starPal = getStarSpectralPalette(star);
    const isBrownDwarf =
      !isBH && !isSMBH && !isNeutron && !isWhiteDwarf && starPal.isBrownDwarf;
    return {
      starIdx: idx,
      label: star.label || String.fromCharCode(65 + idx),
      star,
      colorHex: isBrownDwarf ? starPal.baseHex : (star.colorHex || '#fff4ea'),
      visualRadius: bodyEarthRadiiToScene(
        getStarPhysicalEarthRadii(star, isBH, isSMBH),
        scaleMode,
        linearBodyScale,
        sqrtBodyScale,
        isBH || isNeutron
      ),
      isBlackHole: isBH,
      isSMBH,
      isAccretingBH,
      isNeutron,
      isWhiteDwarf,
      isBrownDwarf,
      jetSeed: (((sysSeed ^ (idx * 6151 + 97)) >>> 0) % 1000) / 10,
      bdBeltHex: starPal.penumbraHex,
      bdDeepBeltHex: starPal.umbraHex,
      bdCoreHex: starPal.coreHex,
      bdLimbHex: starPal.limbHex,
      bdSeed: (((sysSeed ^ (idx * 7919 + 131)) >>> 0) % 1000) / 10,
      hasLight: !isBH && !isSMBH,
    };
  });

  const starMass = (lbl: string) =>
    Math.max(0.05, stars.find((s) => s.label.toUpperCase() === lbl)?.star.mass || 1.0);
  const starRadius = (lbl: string) =>
    stars.find((s) => s.label.toUpperCase() === lbl)?.visualRadius || 1.8;

  const builtZones: (System3DZoneSpec | null)[] = new Array(rawZones.length).fill(null);
  const starOuterExtent: Record<string, number> = {};
  const circZonesByPair = new Map<string, { zone: RealisticPlanetaryZone; zoneIdx: number }[]>();

  for (const s of stars) {
    starOuterExtent[s.label.toUpperCase()] = s.visualRadius + 2.2;
  }

  // Pass 1: Build all S-type circumstellar zones first
  rawZones.forEach((zone, zoneIdx) => {
    const { kind, anchorKey } = parseZoneAnchor(zone);
    if (kind === 'circumbinary') {
      const list = circZonesByPair.get(anchorKey) || [];
      list.push({ zone, zoneIdx });
      circZonesByPair.set(anchorKey, list);
      return;
    }
    const sr = starRadius(anchorKey);
    const { spec, outerExtent } = buildZoneSpec(
      zone,
      zoneIdx,
      'star',
      anchorKey,
      sr + 3.2,
      sr,
      scaleMode,
      linearUnitsPerAU,
      sqrtUnitsPerSqrtAU,
      linearBodyScale,
      sqrtBodyScale,
      sysSeed,
      hStars,
      systemName,
      isMultiStar
    );
    builtZones[zoneIdx] = spec;
    starOuterExtent[anchorKey] = Math.max(starOuterExtent[anchorKey] || 0, outerExtent);
  });

  // Pass 2 & 3: Compute bottom-up hierarchical separations & strictly exterior P-type zones
  const pairEnclosedRadius: Record<string, number> = {};
  const splitKinematics: System3DSplitKinematic[] = [];
  let maxExtentScene = 28;

  const buildCircZonesForPair = (pairKey: string) => {
    const entries = circZonesByPair.get(pairKey);
    if (!entries || entries.length === 0) return;
    const normKey = normalizePairKey(pairKey);
    let minInnerR = (pairEnclosedRadius[normKey] ?? 18) + 10.0;
    for (const { zone, zoneIdx } of entries) {
      if (builtZones[zoneIdx]) continue;
      const { spec, outerExtent } = buildZoneSpec(
        zone,
        zoneIdx,
        'circumbinary',
        normKey,
        minInnerR,
        0,
        scaleMode,
        linearUnitsPerAU,
        sqrtUnitsPerSqrtAU,
        linearBodyScale,
        sqrtBodyScale,
        sysSeed,
        hStars,
        systemName,
        isMultiStar
      );
      builtZones[zoneIdx] = spec;
      pairEnclosedRadius[normKey] = Math.max(pairEnclosedRadius[normKey] || 0, outerExtent);
      minInnerR = outerExtent + 4.0;
    }
  };

  const makeSplit = (
    pairKey: string,
    parentBaryKey: string | null,
    c1Key: string,
    c2Key: string,
    m1: number,
    m2: number,
    R1: number,
    R2: number,
    aAU: number,
    initialAngle: number
  ): System3DSplitKinematic => {
    const mTot = Math.max(0.05, m1 + m2);
    const sepScene = Math.max(
      auToSceneRadius(aAU, scaleMode, linearUnitsPerAU, sqrtUnitsPerSqrtAU),
      R1 + R2 + 6.5
    );
    const r1Scene = sepScene * (m2 / mTot);
    const r2Scene = sepScene * (m1 / mTot);
    pairEnclosedRadius[pairKey] = Math.max(r1Scene + R1, r2Scene + R2);
    return {
      pair: pairKey,
      parentBaryKey,
      child1Key: c1Key,
      child2Key: c2Key,
      r1Scene,
      r2Scene,
      angularVel: getSplitAngularVel(aAU, mTot),
      initialAngle,
      orbit1Positions: buildOrbitLinePositions(r1Scene, 0, 0, 0, 0, 128),
      orbit2Positions: buildOrbitLinePositions(r2Scene, 0, 0, 0, 0, 128),
    };
  };

  if (stars.length === 1) {
    maxExtentScene = Math.max(maxExtentScene, starOuterExtent['A'] || 24);
  } else if (stars.length === 2 && splits[0]) {
    const sp = splits[0];
    const mA = starMass('A');
    const mB = starMass('B');
    const kAB = makeSplit(
      'AB',
      null,
      'A',
      'B',
      mA,
      mB,
      starOuterExtent['A'] || 4,
      starOuterExtent['B'] || 4,
      sp.a_AU,
      -0.28
    );
    splitKinematics.push(kAB);
    buildCircZonesForPair('AB');
    maxExtentScene = Math.max(maxExtentScene, pairEnclosedRadius['AB'] || 30);
  } else if (stars.length === 3 && splits.length >= 2) {
    const outerSp = splits[0];
    const innerSp = splits[1];
    const mA = starMass('A');
    const mB = starMass('B');
    const mC = starMass('C');

    if (outerSp.pair === 'AB + C') {
      const kAB = makeSplit(
        'AB',
        'AB',
        'A',
        'B',
        mA,
        mB,
        starOuterExtent['A'] || 4,
        starOuterExtent['B'] || 4,
        innerSp.a_AU,
        1.15
      );
      buildCircZonesForPair('AB');
      const kOuter = makeSplit(
        'ABC',
        null,
        'AB',
        'C',
        mA + mB,
        mC,
        pairEnclosedRadius['AB'] || 14,
        starOuterExtent['C'] || 4,
        outerSp.a_AU,
        -0.18
      );
      // Parent-first ordering for evaluation
      splitKinematics.push(kOuter, kAB);
      buildCircZonesForPair('ABC');
      maxExtentScene = Math.max(maxExtentScene, pairEnclosedRadius['ABC'] || 40);
    } else {
      const kBC = makeSplit(
        'BC',
        'BC',
        'B',
        'C',
        mB,
        mC,
        starOuterExtent['B'] || 4,
        starOuterExtent['C'] || 4,
        innerSp.a_AU,
        1.15
      );
      buildCircZonesForPair('BC');
      const kOuter = makeSplit(
        'ABC',
        null,
        'A',
        'BC',
        mA,
        mB + mC,
        starOuterExtent['A'] || 4,
        pairEnclosedRadius['BC'] || 14,
        outerSp.a_AU,
        -0.18
      );
      splitKinematics.push(kOuter, kBC);
      buildCircZonesForPair('ABC');
      maxExtentScene = Math.max(maxExtentScene, pairEnclosedRadius['ABC'] || 40);
    }
  } else if (stars.length >= 4 && splits.length >= 3) {
    const outerSp = splits[0];
    const spAB = splits[1];
    const spCD = splits[2];
    const mA = starMass('A');
    const mB = starMass('B');
    const mC = starMass('C');
    const mD = starMass('D');

    const kAB = makeSplit(
      'AB',
      'AB',
      'A',
      'B',
      mA,
      mB,
      starOuterExtent['A'] || 4,
      starOuterExtent['B'] || 4,
      spAB.a_AU,
      1.1
    );
    buildCircZonesForPair('AB');

    const kCD = makeSplit(
      'CD',
      'CD',
      'C',
      'D',
      mC,
      mD,
      starOuterExtent['C'] || 4,
      starOuterExtent['D'] || 4,
      spCD.a_AU,
      -1.1
    );
    buildCircZonesForPair('CD');

    const kOuter = makeSplit(
      'ABCD',
      null,
      'AB',
      'CD',
      mA + mB,
      mC + mD,
      pairEnclosedRadius['AB'] || 14,
      pairEnclosedRadius['CD'] || 14,
      outerSp.a_AU,
      -0.15
    );
    splitKinematics.push(kOuter, kAB, kCD);
    buildCircZonesForPair('ABCD');
    maxExtentScene = Math.max(maxExtentScene, pairEnclosedRadius['ABCD'] || 50);
  }

  // Fallback for any remaining unbuilt circumbinary zone (e.g. non-standard pair name)
  rawZones.forEach((zone, zoneIdx) => {
    if (builtZones[zoneIdx]) return;
    const { anchorKey } = parseZoneAnchor(zone);
    const minInnerR = (pairEnclosedRadius[anchorKey] ?? maxExtentScene) + 10.0;
    const { spec, outerExtent } = buildZoneSpec(
      zone,
      zoneIdx,
      'circumbinary',
      anchorKey,
      minInnerR,
      0,
      scaleMode,
      linearUnitsPerAU,
      sqrtUnitsPerSqrtAU,
      linearBodyScale,
      sqrtBodyScale,
      sysSeed,
      hStars,
      systemName,
      isMultiStar
    );
    builtZones[zoneIdx] = spec;
    maxExtentScene = Math.max(maxExtentScene, outerExtent);
  });

  const zones = builtZones.filter((z): z is System3DZoneSpec => z !== null);
  const defaultCameraDistance = clamp(maxExtentScene * 1.15, 36, 1400);

  return {
    scaleMode,
    stars,
    zones,
    splitKinematics,
    defaultCameraDistance,
    maxExtentScene,
  };
}
