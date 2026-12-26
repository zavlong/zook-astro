/**
 * Zook Astro — Deterministic City & Spaceport Naming + Zipf Population Distribution
 *
 * Pure CPU module (zero DOM/React/WebGPU dependencies).
 * Produces unique, theme- & species-aware city names, spaceport names, and
 * proportional Zipf's-law city populations for any colonized planet or moon.
 */

import type { ColonyDesignation } from '../../../data/empireData';
import type { CityPoint } from './planetCityField';
import { cityHash01, cityHashU32 } from './planetCityField';

const ONSET_SYL = [
  'Al', 'Ar', 'As', 'Av', 'Bel', 'Cal', 'Cor', 'Cy', 'Del', 'Dor',
  'El', 'Er', 'Fal', 'Gal', 'Hel', 'Il', 'Ka', 'Kel', 'Kor', 'Ly',
  'Mar', 'Mer', 'Mir', 'Mor', 'Na', 'Ner', 'Nov', 'Or', 'Os', 'Pal',
  'Per', 'Quin', 'Rav', 'Sel', 'Ser', 'Sol', 'Tal', 'Tar', 'Thal', 'Tor',
  'Val', 'Var', 'Vel', 'Ver', 'Ves', 'Vor', 'Xan', 'Zar', 'Zen', 'Zeph',
];

const MID_SYL = [
  'a', 'an', 'ar', 'e', 'el', 'en', 'er', 'i', 'il', 'in',
  'o', 'on', 'or', 'u', 'ul', 'ur', 'ra', 're', 'ri', 'la',
  'le', 'li', 'na', 'ne', 'sa', 'se', 'ta', 'va', 've', 'ya',
];

const END_SYL = [
  'a', 'an', 'ar', 'ea', 'el', 'en', 'er', 'ia', 'is', 'on',
  'or', 'os', 'ra', 'um', 'us', 'yn', 'th', 'va', 'ix', 'ex',
];

const STANDARD_SUFFIX = ['', '', '', ' Prime', ' Landing', ' Haven', ' Reach', ' Hold', ' Crossing', ' Spire', ' Bay', ' Gate'];
const FLOATING_PREFIX = ['Port ', 'Atoll ', 'Drift ', 'Pelagis ', 'Coral ', ''] as const;
const FLOATING_SUFFIX = [' Atoll', ' Float', ' Anchorage', ' Reef', ' Platform', ' Quay', ''] as const;
const DOMED_SUFFIX = [' Dome', ' Citadel', ' Arcology', ' Enclave', ' Bastion', ' Vault', ''] as const;

const SPECIES_PREFIX: Record<number, readonly string[]> = {
  0: ['Hive ', 'Brood-', 'Carapace ', 'Nexus ', ''],
  1: ['Node-', 'Core ', 'Array ', 'Sector ', 'Grid '],
  2: ['Grove ', 'Canopy ', 'Bloom ', 'Sylvan ', ''],
  3: ['Mycelis ', 'Sporehold ', 'Cap ', 'Gill ', ''],
  4: ['Thalassa ', 'Brine ', 'Abyss ', 'Tide ', ''],
};

const SPACEPORT_SUFFIX = [
  'Starport',
  'Orbital Port',
  'Launch Complex',
  'Spaceport',
  'Skyport',
  'Transit Port',
];

function pick<T>(arr: readonly T[], hash: number): T {
  return arr[hash % arr.length];
}

export interface CityNameOptions {
  isFloating?: boolean;
  isDomed?: boolean;
  hasOceanPort?: boolean;
  archStyleId?: number;
  usedNames?: Set<string>;
}

/**
 * Generates a deterministic, unique city name anchored to `(planetSeed, siteIndex)`.
 */
export function generateCityName(
  planetSeed: number,
  siteIndex: number,
  opts: CityNameOptions = {}
): string {
  const used = opts.usedNames;
  for (let attempt = 0; attempt < 24; attempt++) {
    const h0 = cityHashU32(((planetSeed >>> 0) ^ Math.imul(siteIndex + 1, 0x9e3779b1) ^ Math.imul(attempt, 0x85ebca6b)) >>> 0);
    const h1 = cityHashU32((h0 ^ 0xc2b2ae35) >>> 0);
    const h2 = cityHashU32((h1 ^ 0x27d4eb2f) >>> 0);
    const h3 = cityHashU32((h2 ^ 0x165667b1) >>> 0);

    const useMid = (h3 & 3) !== 0;
    let stem = pick(ONSET_SYL, h0) + (useMid ? pick(MID_SYL, h1) : '') + pick(END_SYL, h2);
    // Clean up awkward doubled vowels/consonants
    stem = stem.replace(/([aeiou])\1/gi, '$1').replace(/([bcdfghjklmnpqrstvwxz])\1\1/gi, '$1$1');

    let full = stem;
    if (opts.archStyleId !== undefined && opts.archStyleId >= 0 && opts.archStyleId <= 4 && (h3 & 7) < 4) {
      full = pick(SPECIES_PREFIX[opts.archStyleId], h3 >>> 3) + stem;
    } else if (opts.isFloating && (h3 & 3) < 2) {
      const pf = pick(FLOATING_PREFIX, h3 >>> 2);
      full = pf ? pf + stem : stem + pick(FLOATING_SUFFIX, h3 >>> 5);
    } else if (opts.isDomed && (h3 & 3) < 2) {
      full = stem + pick(DOMED_SUFFIX, h3 >>> 4);
    } else if (siteIndex === 0 && (h3 & 1) === 0) {
      full = stem + (opts.isDomed ? ' Citadel' : opts.isFloating ? ' Atoll' : ' Prime');
    } else if (opts.hasOceanPort && (h3 & 3) === 0) {
      full = 'Port ' + stem;
    } else {
      full = stem + pick(STANDARD_SUFFIX, h3 >>> 4);
    }

    full = full.trim().replace(/\s+/g, ' ');
    if (attempt >= 12) full = `${full} ${['II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII'][attempt - 12]}`;
    if (!used || !used.has(full)) {
      used?.add(full);
      return full;
    }
  }
  const fallback = `Colony ${siteIndex + 1}`;
  used?.add(fallback);
  return fallback;
}

/**
 * Generates a deterministic spaceport name derived from its host city.
 */
export function generateSpaceportName(
  cityName: string,
  planetSeed: number,
  siteIndex: number
): string {
  const h = cityHashU32(((planetSeed >>> 0) ^ Math.imul(siteIndex + 7, 0x27d4eb2f)) >>> 0);
  const base = cityName.replace(/\s+(Prime|Citadel|Dome|Atoll)$/i, '');
  return `${base} ${pick(SPACEPORT_SUFFIX, h)}`;
}

function defaultPlanetPopulationForDesignation(designation?: ColonyDesignation): number {
  switch (designation) {
    case 'Capital': return 6_000_000_000;
    case 'Industrial Hub': return 2_500_000_000;
    case 'Colony': return 1_200_000_000;
    case 'Agri-World': return 900_000_000;
    case 'Mining Outpost': return 180_000_000;
    case 'Research Station': return 45_000_000;
    default: return 0;
  }
}

/**
 * Distributes planetary urban population across cities using a realistic Zipf's-law
 * power curve weighted by each city's footprint radius and domed/floating status.
 * Guaranteed `sum(result) <= totalPop` for valid `totalPop > 0`.
 */
export function distributeCityPopulations(
  sites: readonly CityPoint[],
  colonyPopulation: number | undefined,
  designation: ColonyDesignation | undefined,
  planetSeed: number
): number[] {
  const n = sites.length;
  if (n === 0) return [];

  const totalPop =
    typeof colonyPopulation === 'number' && Number.isFinite(colonyPopulation) && colonyPopulation > 0
      ? Math.floor(colonyPopulation)
      : defaultPlanetPopulationForDesignation(designation);
  if (totalPop <= 0) return new Array(n).fill(0);

  const hasHarshSurface = sites.every((s) => s.isDomed || s.isFloating);
  let urbanShare = hasHarshSurface ? 0.92 : 0.78;
  if (designation === 'Agri-World' && !hasHarshSurface) urbanShare = 0.55;
  else if (designation === 'Research Station') urbanShare = 0.90;
  const urbanBudget = Math.max(n, Math.floor(totalPop * urbanShare));

  const weights: number[] = [];
  let sumW = 0;
  for (let i = 0; i < n; i++) {
    const jitter = 0.82 + 0.36 * cityHash01(((planetSeed >>> 0) ^ Math.imul(i + 19, 0x85ebca6b)) >>> 0);
    const sizeBoost = Math.max(0.55, (sites[i].suburbRadius || 0.006) / 0.006);
    const w = (1 / Math.pow(i + 1, 0.88)) * jitter * Math.pow(sizeBoost, 0.35);
    weights.push(w);
    sumW += w;
  }

  const out: number[] = [];
  let allocated = 0;
  for (let i = 0; i < n; i++) {
    const share = Math.max(1, Math.floor((weights[i] / Math.max(sumW, 1e-6)) * urbanBudget));
    const capped = Math.min(share, Math.max(0, totalPop - allocated));
    out.push(capped);
    allocated += capped;
  }
  return out;
}

/**
 * Formats a city population concisely for map tooltips and dossier rosters.
 */
export function formatCityPopulation(pop: number | undefined): string {
  if (typeof pop !== 'number' || !Number.isFinite(pop) || pop <= 0) return '—';
  if (pop >= 1e9) return `${(pop / 1e9).toFixed(2)}B`;
  if (pop >= 1e6) return `${(pop / 1e6).toFixed(pop >= 1e8 ? 0 : 1)}M`;
  if (pop >= 1e3) return `${(pop / 1e3).toFixed(pop >= 1e5 ? 0 : 1)}K`;
  return Math.round(pop).toLocaleString();
}
