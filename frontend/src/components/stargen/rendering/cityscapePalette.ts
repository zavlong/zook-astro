/**
 * Shared types, PRNG, color helpers, sky palette derivation, and terrain ridge
 * drawing utilities for ColonyCityscapeView.
 */

import type { ColonyStatusReport } from '../../../core/data/empireData';
import type { RealisticPlanetBody } from '../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../types/astrophysics';

export interface CityscapeRenderContext {
  report: ColonyStatusReport;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  starColorHex: string;
  districtSeed: number;
}

export interface StarDot {
  x: number;
  y: number;
  r: number;
  phase: number;
  alpha: number;
}

export interface ShuttleTrail {
  y: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
  len: number;
  color: string;
}

export interface BeaconDot {
  x: number;
  y: number;
  phase: number;
  color: string;
}

export interface BuildingSpec {
  layer: 0 | 1 | 2;
  x: number;
  w: number;
  h: number;
  style:
    | 'tower'
    | 'needle'
    | 'ziggurat'
    | 'organic'
    | 'crystal'
    | 'monolith'
    | 'pylon'
    | 'silo'
    | 'gantry'
    | 'observatory';
  accent: boolean;
  windowsSeed: number;
  hasBridgeToNext?: boolean;
}

export interface DomeSpec {
  x: number;
  r: number;
  isAgri: boolean;
  hasTower: boolean;
}

export interface CityscapeScene {
  width: number;
  height: number;
  staticBuffer: HTMLCanvasElement;
  stars: StarDot[];
  shuttles: ShuttleTrail[];
  beacons: BeaconDot[];
  hasWater: boolean;
  horizonY: number;
  waterColor: string;
  hasAurora: boolean;
  auroraColor: string;
  empireColor: string;
}

export function fnv1a32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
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

export function hexToRgb(hex: string): [number, number, number] {
  const c = (hex || '#38bdf8').replace('#', '');
  const f = c.length === 3 ? `${c[0]}${c[0]}${c[1]}${c[1]}${c[2]}${c[2]}` : c;
  const n = parseInt(f, 16);
  if (Number.isNaN(n)) return [56, 189, 248];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(rgb: [number, number, number], a: number): string {
  return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${a.toFixed(3)})`;
}

export function lerpRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function deriveSkyPalette(
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  starColorHex: string
): {
  zenith: [number, number, number];
  mid: [number, number, number];
  horizon: [number, number, number];
  starVis: number;
} {
  const body = moon || planet;
  const pBar = body.pressureBar ?? 0;
  const gases = body.gases || {};
  const star = hexToRgb(starColorHex || '#fff4e6');

  if (pBar < 0.008) {
    return {
      zenith: [2, 4, 12],
      mid: [6, 10, 24],
      horizon: lerpRgb([18, 26, 46], star, 0.14),
      starVis: 1.0,
    };
  }

  const fCO2 = gases.CO2 ?? 0;
  const fCH4 = gases.CH4 ?? 0;
  const fSO2 = (gases.SO2 ?? 0) + (gases.H2S ?? 0) + (gases.H2SO4 ?? 0);
  const fN2 = gases.N2 ?? 0;

  let z: [number, number, number] = [10, 20, 48];
  let m: [number, number, number] = [24, 52, 92];
  let h: [number, number, number] = [120, 165, 208];

  if (fSO2 > 0.18) {
    z = [28, 22, 10];
    m = [76, 58, 18];
    h = [184, 152, 74];
  } else if (fCH4 > 0.08 && fN2 > 0.4) {
    z = [26, 16, 12];
    m = [86, 46, 22];
    h = [196, 126, 62];
  } else if (fCH4 > 0.08) {
    z = [6, 24, 38];
    m = [16, 72, 96];
    h = [86, 178, 198];
  } else if (fCO2 > 0.35) {
    z = pBar > 4 ? [36, 22, 10] : [28, 14, 16];
    m = pBar > 4 ? [96, 62, 26] : [86, 42, 34];
    h = pBar > 4 ? [208, 156, 86] : [188, 112, 82];
  }

  z = lerpRgb(z, [4, 8, 20], 0.55);
  m = lerpRgb(m, [8, 16, 34], 0.38);
  h = lerpRgb(h, star, 0.24);
  const starVis = Math.max(0.18, Math.min(0.92, 1.0 - Math.min(1, pBar / 2.2) * 0.62));
  return { zenith: z, mid: m, horizon: h, starVis };
}

export function drawRidgeLine(
  ctx: CanvasRenderingContext2D,
  w: number,
  baseY: number,
  amp: number,
  rng: () => number,
  color: string,
  jagged = 1.0,
  closeBottomY = 0
) {
  ctx.beginPath();
  ctx.moveTo(0, closeBottomY || baseY + 120);
  const steps = 42;
  let h = 0.4;
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * w;
    h += (rng() - 0.5) * 0.55 * jagged;
    h = Math.max(0.05, Math.min(1.0, h));
    const ridgePeak = Math.sin((i / steps) * Math.PI * (2.5 + jagged)) * 0.25 + 0.25;
    const y = baseY - (h * 0.72 + ridgePeak * 0.28) * amp;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, closeBottomY || baseY + 120);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}
