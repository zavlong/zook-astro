/**
 * Zook Astro — Deterministic Planetary Nebula & Supernova Remnant Generator
 *
 * Pure domain module: ZERO React, ZERO Three.js, ZERO DOM dependencies.
 * Uses an independent FNV-1a + Mulberry32 PRNG keyed on the system seed so
 * enabling planetary nebulae never shifts existing star or planet RNG streams.
 */

import type { PlanetaryNebulaData, PlanetaryNebulaMorphology } from '../data/starSystemData';
import type { RealisticStarNode } from '../../types/astrophysics';

export const PLANETARY_NEBULA_SPAWN_CHANCE = 0.01;

function fnv1aHash(str: string): number {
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

/**
 * Classifies a star as a stellar dead remnant ('WD', 'NS', or 'BH'), excluding SMBHs.
 */
export function classifyDeadStarRemnant(star: RealisticStarNode): 'WD' | 'NS' | 'BH' | null {
  const cat = (star.category || '').toLowerCase();
  const sp = (star.spectralType || '').trim();
  const spLow = sp.toLowerCase();

  if (
    star.mass > 999999 ||
    cat.includes('supermassive') ||
    spLow.includes('smbh')
  ) {
    return null;
  }

  if (
    cat.includes('black hole') ||
    spLow.includes('black hole') ||
    spLow === 'bh' ||
    spLow.startsWith('bh ') ||
    spLow.startsWith('bh(') ||
    spLow.includes('/ bh')
  ) {
    return 'BH';
  }

  if (
    cat.includes('neutron') ||
    spLow.includes('neutron') ||
    spLow.includes('pulsar') ||
    /\b(ns|psr)\b/.test(spLow)
  ) {
    return 'NS';
  }

  if (
    cat.includes('white dwarf') ||
    spLow.includes('white dwarf') ||
    /\bwd\b/.test(spLow) ||
    /^d[abcoqz]/i.test(sp)
  ) {
    return 'WD';
  }

  return null;
}

interface NebulaPalette {
  inner: string;
  outer: string;
  accent: string;
}

const WD_PALETTES: NebulaPalette[] = [
  { inner: '#22d3ee', outer: '#f43f5e', accent: '#a78bfa' }, // Helix/Ring [O III] + Hα
  { inner: '#34d399', outer: '#fb7185', accent: '#67e8f9' }, // Cat's Eye emerald-coral
  { inner: '#38bdf8', outer: '#e879f9', accent: '#fde047' }, // Butterfly cyan-magenta
  { inner: '#5eead4', outer: '#f97316', accent: '#c084fc' }, // Dumbbell teal-amber
];

const SNR_PALETTES: NebulaPalette[] = [
  { inner: '#60a5fa', outer: '#ef4444', accent: '#e879f9' }, // Crab synchrotron + Hα shock
  { inner: '#38bdf8', outer: '#f97316', accent: '#c084fc' }, // Vela X-ray + filament rim
  { inner: '#818cf8', outer: '#f43f5e', accent: '#22d3ee' }, // Pulsar wind violet-crimson
  { inner: '#2dd4bf', outer: '#dc2626', accent: '#fde68a' }, // Shocked oxygen-sulfur shell
];

const WD_NAMES_BY_MORPH: Record<Exclude<PlanetaryNebulaMorphology, 'crab-snr'>, string[]> = {
  ring: [
    'Helix-Class Ring Nebula',
    'Lyra Toroidal Nebula',
    'Southern Ring Emission Shell',
    'Annular Ionization Shroud',
  ],
  bipolar: [
    'Bipolar Ionization Shroud',
    'Hourglass Planetary Nebula',
    'Butterfly Outflow Nebula',
    'Twin-Lobe Bipolar Veil',
  ],
  'cats-eye': [
    "Cat's Eye Multi-Shell Nebula",
    'Saturn-Type Nested Shell',
    'Eskimo Concentric Nebula',
    'Spirograph Ionization Shell',
  ],
};

const SNR_NAMES = [
  'Crab-Type Remnant Nebula',
  'Vela Filamentary Shroud',
  'Pulsar Wind Synchrotron Shell',
  'Cassiopeia Shock Remnant',
  'Expanding Supernova Veil',
];

/**
 * Deterministically gives dead star systems (WD, NS, stellar BH) a small chance
 * (default 1%) to be enveloped in a planetary nebula or supernova remnant shell.
 */
export function generatePlanetaryNebulaForSystem(
  stars: RealisticStarNode[] | undefined,
  seedInput: number | string,
  chance: number = PLANETARY_NEBULA_SPAWN_CHANCE
): PlanetaryNebulaData | null {
  if (!stars || stars.length === 0) return null;

  const remnants: Array<{ star: RealisticStarNode; cls: 'WD' | 'NS' | 'BH' }> = [];
  for (let i = 0; i < stars.length; i++) {
    const cls = classifyDeadStarRemnant(stars[i]);
    if (cls) {
      remnants.push({ star: stars[i], cls });
    }
  }
  if (remnants.length === 0) return null;

  const seed = fnv1aHash(`${seedInput}::pn`);
  const rand = mulberry32(seed);

  if (rand() >= chance) return null;

  const picked = remnants[Math.floor(rand() * remnants.length)];
  const isSNR = picked.cls === 'NS' || picked.cls === 'BH';

  let morphology: PlanetaryNebulaMorphology;
  let name: string;
  let palette: NebulaPalette;
  let radiusLy: number;
  let expansionKmS: number;
  let ageKyr: number;

  if (isSNR) {
    morphology = 'crab-snr';
    name = SNR_NAMES[Math.floor(rand() * SNR_NAMES.length)];
    palette = SNR_PALETTES[Math.floor(rand() * SNR_PALETTES.length)];
    radiusLy = +(1.4 + rand() * 6.1).toFixed(2);
    expansionKmS = Math.round(450 + rand() * 2150);
    ageKyr = +(1.5 + rand() * 28.5).toFixed(1);
  } else {
    const roll = rand();
    morphology = roll < 0.38 ? 'ring' : roll < 0.72 ? 'bipolar' : 'cats-eye';
    const namePool = WD_NAMES_BY_MORPH[morphology];
    name = namePool[Math.floor(rand() * namePool.length)];
    palette = WD_PALETTES[Math.floor(rand() * WD_PALETTES.length)];
    radiusLy = +(0.18 + rand() * 1.72).toFixed(2);
    expansionKmS = Math.round(18 + rand() * 37);
    ageKyr = +(2.5 + rand() * 39.5).toFixed(1);
  }

  return {
    name,
    kind: isSNR ? 'supernova-remnant' : 'planetary-nebula',
    morphology,
    hostStarLabel: picked.star.label || 'A',
    hostRemnantClass: picked.cls,
    innerColorHex: palette.inner,
    outerColorHex: palette.outer,
    accentColorHex: palette.accent,
    radiusLy,
    expansionKmS,
    ageKyr,
    tiltX: +((rand() - 0.5) * 1.4).toFixed(3),
    tiltZ: +((rand() - 0.5) * 1.4).toFixed(3),
    seed: Math.round(rand() * 10000),
  };
}
