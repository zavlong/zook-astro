/**
 * Zook Astro: Early Space Age — Deterministic Per-Tile Habitability & Resource Distribution
 *
 * Pure headless helper (zero React, zero DOM, zero Three.js).
 * Guarantees every single Voronoi tile (Earth, Mars, Moon, oceans, procedural) has:
 *   1. A physically grounded local habitability score [0..1] (0 for ocean).
 *   2. A deterministic natural resource deposit mix (3–5 deposits, summing to 100%).
 *   3. Color ramp helpers for 3D Globe & 2D Flat Map `Habitability` / `Resources` modes.
 */

import { clamp, lerp } from '../../core/math/mathUtils';
import { hexToRgbObj, rgbToHex } from '../../core/math/colorUtils';
import type { DepositResourceKey, VoronoiCell, WorldBody } from './types';

export const DEPOSIT_RESOURCE_KEYS: readonly DepositResourceKey[] = [
  'water',
  'ammonia',
  'oxygen',
  'gas',
  'organics',
  'silicates',
  'metals',
  'actinides',
  'lanthanides',
  'nobleGases',
];

export const DEPOSIT_COLOR_HEX: Record<DepositResourceKey, string> = {
  water: '#38bdf8',
  ammonia: '#818cf8',
  oxygen: '#7dd3fc',
  gas: '#a78bfa',
  organics: '#d99b52',
  silicates: '#cbd5e1',
  metals: '#94a3b8',
  actinides: '#a3e635',
  lanthanides: '#f472b6',
  nobleGases: '#fde047',
};

const DEPOSIT_SET: ReadonlySet<string> = new Set(DEPOSIT_RESOURCE_KEYS);

export type TileBodyInput = Pick<
  WorldBody,
  'depositRichness' | 'isHomeworld' | 'name'
> & { baseHabitability?: number; pressureBar?: number };

export interface TileResourceEntry {
  resource: DepositResourceKey;
  abundance: number;
  pct: number;
  isPrimary: boolean;
}

function hash01(seedStr: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0) / 4294967295;
}

/**
 * Computes deterministic local habitability [0..1] for any tile.
 * Ocean tiles return 0.
 * Earth spans ~0.14 (polar ice sheets) to ~0.94 (temperate coasts).
 * Mars spans ~0.12..0.38; Moon spans ~0.08..0.22.
 */
export function computeTileHabitability(
  cell: Pick<VoronoiCell, 'id' | 'baseName' | 'name' | 'lat' | 'lon' | 'isOcean' | 'isCoastal' | 'climateTempK' | 'biome'>,
  body: TileBodyInput
): number {
  if (cell.isOcean) return 0;

  const key = (cell.baseName ?? cell.name).toLowerCase();
  const absLat = Math.abs(cell.lat);
  const bLower = cell.biome.toLowerCase();
  const hVar = (hash01(`hab:${body.name}:${key}:${cell.id}`) - 0.5) * 0.08;

  if (body.isHomeworld) {
    // Anchor around Earth comfort temperature (288 K)
    const tempDelta = Math.abs(cell.climateTempK - 288);
    let score = 0.86 - Math.min(0.55, tempDelta * 0.011);

    if (bLower.includes('ice sheet') || absLat > 68) {
      score = Math.min(score, 0.22);
    } else if (bLower.includes('hyper-arid') || (bLower.includes('desert') && !bLower.includes('river'))) {
      score -= 0.24;
    } else if (bLower.includes('semi-arid') || bLower.includes('steppe')) {
      score -= 0.1;
    } else if (bLower.includes('subarctic') || bLower.includes('taiga')) {
      score -= 0.12;
    } else if (bLower.includes('rainforest')) {
      score -= 0.08;
    } else if (bLower.includes('temperate') || bLower.includes('mediterranean') || bLower.includes('monsoon')) {
      score += 0.06;
    } else if (bLower.includes('highland') || bLower.includes('alpine')) {
      score -= 0.06;
    }

    if (cell.isCoastal && absLat < 62) score += 0.07;
    return Math.round(clamp(score + hVar, 0.12, 0.94) * 100) / 100;
  }

  // Off-world bodies (Mars, Moon, Ceres, procedural worlds)
  const nameLower = body.name.toLowerCase();
  const baseHab = clamp(body.baseHabitability ?? 0.2, 0.05, 0.95);
  const tempComfort = 1 - clamp(Math.abs(cell.climateTempK - 288) / 260, 0, 1);

  let local = baseHab * 0.65 + tempComfort * 0.25;
  if (bLower.includes('ice') || bLower.includes('polar')) {
    local *= absLat > 68 ? 0.72 : 0.88;
  } else if (bLower.includes('basin') || bLower.includes('valley') || bLower.includes('plain') || bLower.includes('mare')) {
    local += 0.06;
  } else if (bLower.includes('highland') || bLower.includes('crater') || bLower.includes('peak')) {
    local -= 0.03;
  }
  if (cell.isCoastal) local += 0.05;

  if (nameLower === 'mars') {
    return Math.round(clamp(local * 0.8 + 0.08 + hVar * 0.8, 0.12, 0.38) * 100) / 100;
  }
  if (nameLower === 'moon' || nameLower === 'luna') {
    return Math.round(clamp(local * 0.45 + 0.06 + hVar * 0.5, 0.08, 0.22) * 100) / 100;
  }
  return Math.round(clamp(local + hVar, 0.06, 0.94) * 100) / 100;
}

/**
 * Computes deterministic natural resource deposits (3–5 entries) for ANY tile,
 * weighted by body `depositRichness`, biome, latitude, and `cell.bonusResource`.
 */
export function computeTileResourceDeposits(
  cell: Pick<VoronoiCell, 'id' | 'baseName' | 'name' | 'lat' | 'lon' | 'isOcean' | 'isCoastal' | 'climateTempK' | 'biome' | 'bonusResource' | 'bonusMultiplier'>,
  body: TileBodyInput
): Partial<Record<DepositResourceKey, number>> {
  const bLower = cell.biome.toLowerCase();
  const absLat = Math.abs(cell.lat);
  const key = (cell.baseName ?? cell.name).toLowerCase();

  const candidates: Array<{ res: DepositResourceKey; score: number }> = [];
  for (const res of DEPOSIT_RESOURCE_KEYS) {
    const bodyRich = body.depositRichness?.[res] ?? 0.3;
    const roll = hash01(`dep:${body.name}:${key}:${cell.id}:${res}`);
    let w = Math.max(0.08, bodyRich) * (0.45 + roll * 0.95);

    if (cell.isOcean) {
      if (res === 'water') w += 1.4;
      if (res === 'gas' || res === 'organics') w += 0.65;
      if (res === 'metals' || res === 'silicates' || res === 'lanthanides') w *= 0.45;
    } else {
      if (bLower.includes('ice') || bLower.includes('polar') || bLower.includes('tundra') || absLat > 60) {
        if (res === 'water' || res === 'oxygen') w += 0.7;
      }
      if (bLower.includes('desert') || bLower.includes('arid') || bLower.includes('regolith') || bLower.includes('crater')) {
        if (res === 'silicates' || res === 'metals') w += 0.55;
        if (res === 'lanthanides' || res === 'actinides') w += 0.25;
      }
      if (bLower.includes('highland') || bLower.includes('mountain') || bLower.includes('alpine')) {
        if (res === 'metals' || res === 'silicates' || res === 'actinides') w += 0.55;
      }
      if (bLower.includes('rainforest') || bLower.includes('plains') || bLower.includes('pampas') || bLower.includes('delta') || bLower.includes('monsoon')) {
        if (res === 'organics' || res === 'water' || res === 'ammonia') w += 0.55;
      }
      if (bLower.includes('volcanic') || bLower.includes('mare')) {
        if (res === 'metals' || res === 'silicates' || res === 'nobleGases') w += 0.4;
      }
      if (cell.isCoastal && (res === 'water' || res === 'gas' || res === 'organics')) {
        w += 0.22;
      }
    }

    candidates.push({ res, score: w });
  }

  candidates.sort((a, b) => b.score - a.score);

  const primaryOverride: DepositResourceKey | null =
    cell.bonusResource && DEPOSIT_SET.has(cell.bonusResource)
      ? (cell.bonusResource as DepositResourceKey)
      : body.isHomeworld && key === 'minsk'
        ? 'organics'
        : null;

  const targetCount = 3 + (hash01(`depCount:${body.name}:${key}:${cell.id}`) > 0.65 ? 2 : hash01(`depCount2:${body.name}:${key}:${cell.id}`) > 0.35 ? 1 : 0);
  const chosen: Array<{ res: DepositResourceKey; score: number }> = [];

  if (primaryOverride) {
    const match = candidates.find((c) => c.res === primaryOverride);
    const boosted = Math.max(1.25, (match?.score ?? 1.0) * 1.15, cell.bonusMultiplier ?? 1.25);
    chosen.push({ res: primaryOverride, score: boosted });
  }

  for (const cand of candidates) {
    if (chosen.length >= targetCount) break;
    if (chosen.some((x) => x.res === cand.res)) continue;
    chosen.push(cand);
  }

  // Ensure primary override strictly dominates other deposits
  if (primaryOverride && chosen.length > 1) {
    const maxOther = Math.max(...chosen.slice(1).map((c) => c.score));
    if (chosen[0].score <= maxOther) {
      chosen[0].score = maxOther * 1.18;
    }
  }

  const out: Partial<Record<DepositResourceKey, number>> = {};
  for (const item of chosen) {
    out[item.res] = Math.round(clamp(item.score, 0.15, 2.2) * 100) / 100;
  }
  return out;
}

export function getTileResourceDistribution(
  cell: VoronoiCell,
  body: TileBodyInput
): TileResourceEntry[] {
  const deps = cell.resourceDeposits ?? computeTileResourceDeposits(cell, body);
  const entries = (Object.entries(deps) as Array<[DepositResourceKey, number]>)
    .filter(([, v]) => typeof v === 'number' && v > 0)
    .sort((a, b) => b[1] - a[1]);

  if (entries.length === 0) {
    return [{ resource: 'silicates', abundance: 0.4, pct: 100, isPrimary: true }];
  }

  const total = entries.reduce((s, [, v]) => s + v, 0);
  const rawPcts = entries.map(([, v]) => (v / total) * 100);
  const floored = rawPcts.map((p) => Math.floor(p));
  let remainder = 100 - floored.reduce((s, p) => s + p, 0);
  const order = rawPcts
    .map((p, i) => ({ i, frac: p - floored[i] }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < remainder; k++) {
    floored[order[k % order.length].i] += 1;
  }

  return entries.map(([resource, abundance], i) => ({
    resource,
    abundance,
    pct: floored[i],
    isPrimary: i === 0,
  }));
}

function lerpHex(aHex: string, bHex: string, t: number): string {
  const c = clamp(t, 0, 1);
  const a = hexToRgbObj(aHex);
  const b = hexToRgbObj(bHex);
  return rgbToHex(lerp(a.r, b.r, c), lerp(a.g, b.g, c), lerp(a.b, b.b, c));
}

const HAB_STOPS: ReadonlyArray<{ t: number; hex: string }> = [
  { t: 0.0, hex: '#7f1d1d' },
  { t: 0.25, hex: '#dc2626' },
  { t: 0.5, hex: '#f59e0b' },
  { t: 0.75, hex: '#84cc16' },
  { t: 1.0, hex: '#10b981' },
];

export function habitabilityToHex(hab01: number): string {
  const t = clamp(hab01, 0, 1);
  for (let i = 0; i < HAB_STOPS.length - 1; i++) {
    const a = HAB_STOPS[i];
    const b = HAB_STOPS[i + 1];
    if (t <= b.t) {
      return lerpHex(a.hex, b.hex, (t - a.t) / (b.t - a.t));
    }
  }
  return HAB_STOPS[HAB_STOPS.length - 1].hex;
}

export function resourceModeTileHex(
  cell: VoronoiCell,
  body: TileBodyInput,
  filter: DepositResourceKey | 'dominant'
): { hex: string; active: boolean } {
  const deps = cell.resourceDeposits ?? computeTileResourceDeposits(cell, body);
  if (filter === 'dominant') {
    let topRes: DepositResourceKey = 'silicates';
    let topVal = -1;
    for (const [k, v] of Object.entries(deps) as Array<[DepositResourceKey, number]>) {
      if (v > topVal) {
        topVal = v;
        topRes = k;
      }
    }
    return { hex: DEPOSIT_COLOR_HEX[topRes], active: true };
  }

  const val = deps[filter] ?? 0;
  if (val <= 0.01) {
    return { hex: '#1e293b', active: false };
  }
  const intensity = clamp((val - 0.15) / 1.35, 0.22, 1.0);
  return {
    hex: lerpHex('#1e293b', DEPOSIT_COLOR_HEX[filter], intensity),
    active: true,
  };
}
