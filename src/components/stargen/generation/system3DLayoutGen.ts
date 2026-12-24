/**
 * Zook Astro — Pure 3D Star System Layout, Orbit & Belt Generator
 *
 * Pure generation layer: ZERO Three.js, ZERO React, ZERO DOM dependencies.
 * Transforms renderer-agnostic `RealisticStarSystemResult` into deterministic
 * 3D Keplerian orbital paths, star/planet/moon/belt specs, and multi-star
 * barycentric kinematics for any 3D backend.
 */

import type {
  RealisticBeltBody,
  RealisticPlanetBody,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import { getPlanetVisualColor } from '../../../core/generation/realisticStarGen';
import { hexToRgb } from '../../../core/math/colorUtils';
import type { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import { computeSystem2DLayout } from '../math/kepler';

export type System3DScaleMode = 'compressed' | 'true';

export interface System3DStarSpec {
  starIdx: number;
  label: string;
  star: RealisticStarNode;
  colorHex: string;
  visualRadius: number;
  isBlackHole: boolean;
  isSMBH: boolean;
  isNeutron: boolean;
  isWhiteDwarf: boolean;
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
  visualRadius: number;
  baseColorHex: string;
  secondColorHex: string;
  oceanColorHex: string;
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
  hzInnerScene: number;
  hzOuterScene: number;
  snowLineScene: number;
  planets: System3DPlanetSpec[];
  belts: System3DBeltSpec[];
}

export interface System3DBlueprint {
  scaleMode: System3DScaleMode;
  stars: System3DStarSpec[];
  zones: System3DZoneSpec[];
  defaultCameraDistance: number;
  maxExtentScene: number;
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

function shiftHex(hex: string, dr: number, dg: number, db: number, scale = 1.0): string {
  const [r, g, b] = hexToRgb(hex || '#94a3b8');
  const clampB = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${[clampB((r + dr) * scale), clampB((g + dg) * scale), clampB((b + db) * scale)]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}

/**
 * Converts physical semi-major axis in AU into navigable 3D scene units.
 */
export function auToSceneRadius(aAU: number, mode: System3DScaleMode): number {
  const a = Math.max(0, aAU);
  if (mode === 'true') {
    return Math.min(680, a * 18);
  }
  return 16 * Math.log1p(a * 4.5);
}

/**
 * Solves Kepler's Equation M = E - e sin(E) with 4 Newton-Raphson iterations.
 */
export function solveKeplerE(meanAnomaly: number, ecc: number): number {
  const e = Math.max(0, Math.min(0.92, ecc));
  let E = meanAnomaly;
  for (let i = 0; i < 4; i++) {
    const f = E - e * Math.sin(E) - meanAnomaly;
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

  // Position in orbital plane (periapsis along +X)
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

  // Standard 3D rotation mapped to Y-up (X, Z = ecliptic plane, Y = inclination height)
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
  const halfW = Math.max(1.2, widthScene * 0.5);

  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    const radialOffset = (rand() + rand() - 1) * halfW;
    const r = Math.max(1.5, aScene + radialOffset);
    const localX = Math.cos(theta) * r;
    const localZ = Math.sin(theta) * r;
    const localY = (rand() - 0.5) * Math.max(0.6, halfW * 0.42);

    // Tilt gently around X by belt inclination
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
    sizes[i] = rand() > 0.92 ? 2.4 + rand() * 1.4 : 1.0 + rand() * 1.2;
  }

  return { positions, colors, sizes, count };
}

function classifyOceanColor(solvent: string | undefined, tempK: number): string {
  const s = (solvent || '').toLowerCase();
  if (tempK >= 700 || s.includes('lava') || s.includes('magma')) return '#ff5a1f';
  if (s.includes('methane') || s.includes('ethane') || s.includes('hydrocarbon')) return '#4a3f28';
  if (s.includes('ammonia') || s.includes('nh3')) return '#2b6cb0';
  if (s.includes('sulfuric') || s.includes('acid')) return '#84a92c';
  if (s.includes('nitrogen') || s.includes('n2')) return '#486a8a';
  return '#1558a8';
}

function pickAtmosphereColor(planet: RealisticPlanetBody): { color: string; opacity: number } {
  const pBar = planet.pressureBar ?? 0;
  if (pBar < 0.05 && planet.gasFrac < 0.15) return { color: '#38bdf8', opacity: 0 };
  const gases = planet.gases || {};
  const co2 = gases.CO2 ?? gases.co2 ?? 0;
  const ch4 = gases.CH4 ?? gases.ch4 ?? 0;
  const n2 = gases.N2 ?? gases.n2 ?? 0;
  const so2 = gases.SO2 ?? gases.so2 ?? 0;
  if (planet.surfaceTempK > 700) return { color: '#ff7a33', opacity: 0.45 };
  if (so2 > 0.08) return { color: '#d4b84a', opacity: 0.48 };
  if (ch4 > 0.05) return { color: '#f59e0b', opacity: 0.46 };
  if (co2 > 0.45) return { color: '#d99566', opacity: 0.42 };
  if (n2 > 0.4 || planet.hydrosphere?.solvent) return { color: '#4da6ff', opacity: 0.52 };
  if (planet.gasFrac >= 0.15) {
    return {
      color: shiftHex(getPlanetVisualColor(planet), 20, 20, 30, 1.05),
      opacity: 0.36,
    };
  }
  return { color: '#7dd3fc', opacity: Math.min(0.45, 0.2 + pBar * 0.08) };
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

function computeStarVisualRadius(star: RealisticStarNode, isBH: boolean, isSMBH: boolean): number {
  if (isSMBH) return 6.2;
  if (isBH) return 3.2;
  const sp = (star.spectralType || '').toLowerCase();
  const cat = (star.category || '').toLowerCase();
  if (cat.includes('neutron') || sp.includes('neutron') || sp.includes('pulsar')) return 1.35;
  if (cat.includes('white dwarf') || sp.includes('white dwarf') || /^d[abcoqz]/i.test(sp)) return 1.55;
  const r = Math.max(0.08, star.radius || Math.pow(Math.max(0.08, star.mass || 1), 0.78));
  return Math.max(2.1, Math.min(6.4, 2.3 + Math.sqrt(r) * 1.15));
}

/**
 * Computes renderer-agnostic 3D positions of all stars and planetary zone centers at `timeYr`.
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
    // Keep wide multi-star separations generous so zones do not collapse into each other
    const s = scaleMode === 'compressed' ? rScene * 2.1 / rAU : rScene / rAU;
    return [x * s, 0, y * s];
  };

  const starPos3D: Record<string, [number, number, number]> = {};
  for (const [label, p] of Object.entries(layout.starPos)) {
    starPos3D[label] = mapAU(p.x, p.y);
  }
  const zoneCenters3D = layout.zoneCenters.map((p) => mapAU(p.x, p.y));
  return { starPos3D, zoneCenters3D };
}

/**
 * Builds the complete static blueprint for the 3D Star System Orrery.
 */
export function buildSystem3DBlueprint(
  systemResult: RealisticStarSystemResult,
  scaleMode: System3DScaleMode = 'compressed'
): System3DBlueprint {
  const sysSeed = hashString(systemResult.step1?.id || systemResult.step1?.name || 'system');
  const hStars = systemResult.hierarchy?.stars || [];

  const stars: System3DStarSpec[] = hStars.map((star, idx) => {
    const { isBH, isSMBH } = isStarBlackHole(star);
    const sp = (star.spectralType || '').toLowerCase();
    const cat = (star.category || '').toLowerCase();
    const isNeutron = cat.includes('neutron') || sp.includes('neutron') || sp.includes('pulsar');
    const isWhiteDwarf =
      cat.includes('white dwarf') || sp.includes('white dwarf') || /^d[abcoqz]/i.test(sp);
    return {
      starIdx: idx,
      label: star.label || String.fromCharCode(65 + idx),
      star,
      colorHex: star.colorHex || '#fff4ea',
      visualRadius: computeStarVisualRadius(star, isBH, isSMBH),
      isBlackHole: isBH,
      isSMBH,
      isNeutron,
      isWhiteDwarf,
      hasLight: !isBH && !isSMBH,
    };
  });

  let maxExtentScene = 42;
  const zones: System3DZoneSpec[] = (systemResult.zones || []).map((zone, zoneIdx) => {
    const hostStarLabel = zone.starLabel || (zone.title.startsWith('Star ') ? zone.title.charAt(5) : 'A');
    const lum = Math.max(1e-4, zone.lum || 1);
    const sqrtLum = Math.sqrt(lum);
    const hzInnerScene = auToSceneRadius(Math.max(0.01, 0.95 * sqrtLum), scaleMode);
    const hzOuterScene = auToSceneRadius(Math.max(0.02, 1.37 * sqrtLum), scaleMode);
    const snowLineScene = auToSceneRadius(Math.max(0.02, zone.a_snow || 2.7 * sqrtLum), scaleMode);

    const planets: System3DPlanetSpec[] = [];
    const belts: System3DBeltSpec[] = [];
    let pCounter = 0;

    (zone.bodies || []).forEach((body, bodyIdx) => {
      if (body.kind === 'belt') {
        const aScene = auToSceneRadius(body.a, scaleMode);
        const wScene = Math.max(
          2.2,
          auToSceneRadius(body.a + Math.max(0.15, body.beltWidth || body.a * 0.18), scaleMode) - aScene
        );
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
        const periodYr = Math.pow(Math.max(0.05, body.a), 1.5) / Math.sqrt(Math.max(0.05, zone.mass || 1));
        belts.push({
          zoneIdx,
          bodyIdx,
          belt: body,
          label: body.role || (isIcy ? 'Kuiper Belt' : 'Asteroid Belt'),
          ...buf,
          angularSpeedRadPerYr: (Math.PI * 2) / Math.max(0.5, periodYr * 6),
          isIcy,
        });
        maxExtentScene = Math.max(maxExtentScene, aScene + wScene);
        return;
      }

      pCounter++;
      const pRand = mulberry32((sysSeed ^ (zoneIdx * 4099 + bodyIdx * 2654435761)) >>> 0);
      const orbitRadiusScene = Math.max(
        (stars[0]?.visualRadius || 3.0) + 5.0,
        auToSceneRadius(body.a, scaleMode)
      );
      const periodYr = Math.max(
        0.05,
        (body.orbitalPeriodDays ? body.orbitalPeriodDays / 365.25 : Math.pow(Math.max(0.02, body.a), 1.5))
      );
      const ecc = Math.max(0, Math.min(0.65, body.e || 0));
      const incDeg = Math.max(-25, Math.min(25, body.incDeg || 0));
      const omegaNodeDeg = body.omegaNodeDeg ?? pRand() * 360;
      const argPeriDeg = body.argPeriDeg ?? pRand() * 360;

      const baseColorHex = getPlanetVisualColor(body);
      const hasLava = body.surfaceTempK >= 700 || (body.planetClass || '').toLowerCase().includes('lava');
      const hasOcean =
        !hasLava &&
        body.gasFrac < 0.15 &&
        Boolean(body.hydrosphere && body.hydrosphere.solvent && !body.hydrosphere.solvent.toLowerCase().includes('none'));
      const oceanColorHex = classifyOceanColor(body.hydrosphere?.solvent, body.surfaceTempK);
      const secondColorHex =
        body.gasFrac >= 0.15
          ? shiftHex(baseColorHex, -28, -22, -16, 0.78)
          : hasOcean
          ? shiftHex(baseColorHex, 24, 18, -14, 0.96)
          : shiftHex(baseColorHex, -22, -20, -18, 0.68);
      const hasClouds =
        body.gasFrac < 0.15 &&
        ((body.pressureBar ?? 0) >= 0.2 || Boolean(body.hydrosphere?.solvent)) &&
        body.surfaceTempK < 650;

      const atm = pickAtmosphereColor(body);
      const visualRadius =
        body.gasFrac >= 0.15
          ? Math.max(1.25, Math.min(3.4, 0.85 + Math.pow(Math.max(1, body.radiusEarth || 4), 0.42)))
          : Math.max(0.58, Math.min(1.55, 0.52 + Math.pow(Math.max(0.2, body.radiusEarth || 1), 0.48) * 0.42));

      const hasRings = Boolean(body.ringSystem || body.rings);
      const ringInnerRp = body.ringSystem?.innerRadiusRp ?? 1.45;
      const ringOuterRp = body.ringSystem?.outerRadiusRp ?? 2.45;
      const ringIce = body.ringSystem?.iceFrac ?? 0.6;
      const ringColorHex =
        ringIce > 0.55 ? '#cbd5e1' : ringIce > 0.25 ? '#d6c3a5' : '#94a3b8';

      const bio = (body.hydrosphere?.biosphere || '').toLowerCase();
      const isHabitable =
        hasOcean &&
        ((bio.length > 0 && bio !== 'none' && !bio.includes('barren') && !bio.includes('sterile')) ||
          (body.surfaceTempK >= 220 && body.surfaceTempK <= 330));

      const moons: System3DMoonSpec[] = (body.moons || []).slice(0, 6).map((moon, moonIdx) => {
        const mRand = mulberry32((sysSeed ^ (zoneIdx * 997 + bodyIdx * 131 + moonIdx * 8191)) >>> 0);
        const moonOrbitR =
          (hasRings ? visualRadius * Math.min(3.1, ringOuterRp) + 0.9 : visualRadius + 1.1) +
          moonIdx * (0.72 + Math.min(0.6, visualRadius * 0.18));
        const mBaseHex =
          moon.iceFrac > 0.5
            ? '#cbd5e1'
            : moon.surfaceTempK >= 600
            ? '#c2410c'
            : '#9ca3af';
        const mHasLava = moon.surfaceTempK >= 650;
        const mHasOcean =
          !mHasLava &&
          Boolean(moon.hydrosphere?.solvent && !moon.hydrosphere.solvent.toLowerCase().includes('none'));
        const mPeriodYr = Math.max(0.01, (moon.periodDays || 10 + moonIdx * 12) / 365.25);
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
          angularSpeedRadPerYr: Math.min(12, (Math.PI * 2) / Math.max(0.04, mPeriodYr * 8)),
          visualRadius: Math.max(0.18, Math.min(0.45, 0.18 + Math.sqrt(Math.max(0.01, moon.radiusEarth || 0.2)) * 0.24)),
          baseColorHex: mBaseHex,
          secondColorHex: shiftHex(mBaseHex, -18, -18, -18, 0.72),
          oceanColorHex: classifyOceanColor(moon.hydrosphere?.solvent, moon.surfaceTempK),
          hasOcean: mHasOcean,
          hasLava: mHasLava,
          hasClouds: (moon.pressureBar ?? 0) >= 0.2 && moon.surfaceTempK < 600,
          atmosphereColorHex: '#7dd3fc',
          atmosphereOpacity: (moon.pressureBar ?? 0) >= 0.08 ? 0.34 : 0,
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

      const moonMaxReach = moons.length > 0 ? moons[moons.length - 1].orbitRadiusScene + 1 : visualRadius * 2;
      maxExtentScene = Math.max(maxExtentScene, orbitRadiusScene + moonMaxReach);

      planets.push({
        zoneIdx,
        bodyIdx,
        planetIndexInZone: pCounter,
        planet: body,
        label: body.role ? `${body.role}` : `${zone.starLabel || 'A'} ${pCounter}`,
        orbitRadiusScene,
        ecc,
        incDeg,
        omegaNodeDeg,
        argPeriDeg,
        initialMeanAnomaly: pRand() * Math.PI * 2,
        angularSpeedRadPerYr: Math.min(8, (Math.PI * 2) / Math.max(0.25, periodYr)),
        axialTiltRad: ((body.axialTiltDeg || 0) * Math.PI) / 180,
        rotationSpeedRadPerSec: body.spinState?.toLowerCase().includes('locked')
          ? 0.05
          : Math.max(0.12, Math.min(1.4, 8 / Math.max(6, Math.abs(body.rotationHours || 24)))),
        visualRadius,
        baseColorHex,
        secondColorHex,
        oceanColorHex,
        gasFrac: body.gasFrac || 0,
        iceFrac: body.iceFrac || 0,
        rockFrac: body.rockFrac || 0,
        hasOcean,
        hasLava,
        hasClouds,
        atmosphereColorHex: atm.color,
        atmosphereOpacity: atm.opacity,
        hasRings,
        ringInnerRadius: visualRadius * Math.max(1.32, Math.min(1.85, ringInnerRp)),
        ringOuterRadius: visualRadius * Math.max(2.05, Math.min(3.15, ringOuterRp)),
        ringColorHex,
        ringOpacity: Math.max(0.35, Math.min(0.85, (body.ringSystem?.opticalDepth ?? 0.55) * 0.9)),
        isHabitable,
        orbitPositions: buildOrbitLinePositions(orbitRadiusScene, ecc, incDeg, omegaNodeDeg, argPeriDeg, 128),
        moons,
        seed: pRand() * 100,
      });
    });

    return {
      zoneIdx,
      title: zone.title,
      hostStarLabel,
      hzInnerScene,
      hzOuterScene,
      snowLineScene,
      planets,
      belts,
    };
  });

  return {
    scaleMode,
    stars,
    zones,
    defaultCameraDistance: Math.max(55, Math.min(240, maxExtentScene * 1.15)),
    maxExtentScene,
  };
}
