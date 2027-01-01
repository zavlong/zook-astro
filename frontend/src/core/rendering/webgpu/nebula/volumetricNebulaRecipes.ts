/**
 * Zook Astro — Volumetric Nebula Creation Studio Recipes, Palettes & Storage
 *
 * Pure data/config module powering deterministic parametric sculpting,
 * 4-layer decoupled seeds, 8 curated HDR Webb palettes, URL `#recipe=` sync,
 * Undo snapshots, JSON import/export, and the `localStorage` saved library.
 */

import type { VolumetricNebulaMorphology } from './volumetricNebulaTypes';

export interface NebulaCreationSliders {
  wind: number;
  outflow: number;
  flare: number;
  companion: number;
  spacing: number;
  turbulence: number;
  dust: number;
  excitation: number;
  evolution: number;
  thickness: number;
  filaments: number;
}

export interface NebulaLayerSeeds {
  form: number;
  pulses: number;
  threads: number;
  dust: number;
}

export interface NebulaLayerLocks {
  form: boolean;
  pulses: boolean;
  threads: boolean;
  dust: boolean;
}

export type NebulaLayerKey = keyof NebulaLayerSeeds;

export type WebbPaletteId =
  | 'original'
  | 'opal'
  | 'copper'
  | 'dusk'
  | 'jade'
  | 'porcelain'
  | 'ember'
  | 'pearl';

export interface WebbPaletteSpec {
  id: WebbPaletteId;
  label: string;
  innerColorHex: string;
  outerColorHex: string;
  accentColorHex: string;
  dustColorHex: string;
}

export const WEBB_PALETTES: readonly WebbPaletteSpec[] = [
  { id: 'original', label: 'Original', innerColorHex: '#5ee7ff', outerColorHex: '#a864e8', accentColorHex: '#f5b84c', dustColorHex: '#6b280c' },
  { id: 'opal', label: 'Opal', innerColorHex: '#67f5e0', outerColorHex: '#7c8cff', accentColorHex: '#f9a8d4', dustColorHex: '#3f2140' },
  { id: 'copper', label: 'Copper', innerColorHex: '#5ec8e8', outerColorHex: '#d97706', accentColorHex: '#fde047', dustColorHex: '#5a1e0a' },
  { id: 'dusk', label: 'Dusk', innerColorHex: '#93c5fd', outerColorHex: '#db2777', accentColorHex: '#fb923c', dustColorHex: '#4a1228' },
  { id: 'jade', label: 'Jade', innerColorHex: '#34d399', outerColorHex: '#0284c7', accentColorHex: '#fde68a', dustColorHex: '#18382e' },
  { id: 'porcelain', label: 'Porcelain', innerColorHex: '#e0f2fe', outerColorHex: '#818cf8', accentColorHex: '#f5d0a9', dustColorHex: '#333044' },
  { id: 'ember', label: 'Ember', innerColorHex: '#fbbf24', outerColorHex: '#dc2626', accentColorHex: '#fef08a', dustColorHex: '#450a0a' },
  { id: 'pearl', label: 'Pearl', innerColorHex: '#cbd5e1', outerColorHex: '#a78bfa', accentColorHex: '#fcd34d', dustColorHex: '#2f2738' },
];

export const WEBB_PALETTE_MAP: Readonly<Record<WebbPaletteId, WebbPaletteSpec>> =
  Object.fromEntries(WEBB_PALETTES.map((p) => [p.id, p])) as Record<WebbPaletteId, WebbPaletteSpec>;

export interface SliderSpec {
  key: keyof NebulaCreationSliders;
  label: string;
  ringLabel?: string;
  rebake: boolean;
  hint: string;
}

export const SLIDER_SPECS: readonly SliderSpec[] = [
  { key: 'wind', label: 'Wind contrast', rebake: true, hint: 'Waist pinch & axial wind shear' },
  { key: 'outflow', label: 'Outflow', ringLabel: 'Polar depth', rebake: true, hint: 'Lobe extension along symmetry axis' },
  { key: 'flare', label: 'Lobe flare', ringLabel: 'Aperture', rebake: true, hint: 'Cone opening angle or ring radius' },
  { key: 'companion', label: 'Companion', rebake: true, hint: 'Binary asymmetry & tilted lobe offset' },
  { key: 'spacing', label: 'Ejection spacing', rebake: true, hint: 'Concentric shock-shell ripple frequency' },
  { key: 'turbulence', label: 'Turbulence', rebake: true, hint: '3D domain warp & cliff erosion amplitude' },
  { key: 'dust', label: 'Dust', rebake: false, hint: 'Chromatic optical-depth extinction (instant)' },
  { key: 'excitation', label: 'Excitation', rebake: false, hint: 'Ionized plasma & rim brilliance (instant)' },
  { key: 'evolution', label: 'Evolution', rebake: true, hint: 'Inner hollow cavity expansion' },
  { key: 'thickness', label: 'Wall width', rebake: true, hint: 'Ionization shell & torus thickness' },
  { key: 'filaments', label: 'Filaments', rebake: false, hint: 'Fine ridged vein & crackle sharpness (instant)' },
];

export interface NebulaRecipe {
  version: 1;
  preset: VolumetricNebulaMorphology;
  seed: number;
  layerSeeds: NebulaLayerSeeds;
  sliders: NebulaCreationSliders;
  palette: WebbPaletteId;
  exposure: number;
}

export interface SavedNebulaVersion {
  id: string;
  name: string;
  savedAt: string;
  thumbnail: string;
  recipe: NebulaRecipe;
}

const STUDIO_STORAGE_KEY = 'zook-astro.nebula-studio.v1';
const STUDIO_PRESETS: readonly VolumetricNebulaMorphology[] = [
  'bipolar',
  'ring',
  'nursery',
  'cats-eye',
  'crab-snr',
];

function clamp01(v: number, fallback = 0.5): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;
}

function clampUint32(v: number, fallback = 1): number {
  if (!Number.isFinite(v)) return fallback >>> 0;
  return (Math.floor(Math.abs(v)) % 0xffffffff) >>> 0;
}

function randUint32(): number {
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}

function deriveLayerSeeds(seed: number): NebulaLayerSeeds {
  const s = clampUint32(seed, 42);
  return {
    form: (Math.imul(s ^ 0x9e3779b9, 1664525) + 1013904223) >>> 0,
    pulses: (Math.imul(s ^ 0x85ebca6b, 2246822519) + 3266489917) >>> 0,
    threads: (Math.imul(s ^ 0xc2b2ae35, 668265263) + 2147483647) >>> 0,
    dust: (Math.imul(s ^ 0x27d4eb2f, 374761393) + 1274126177) >>> 0,
  };
}

export const DEFAULT_RECIPES_BY_MORPHOLOGY: Readonly<Record<VolumetricNebulaMorphology, NebulaRecipe>> = {
  bipolar: {
    version: 1,
    preset: 'bipolar',
    seed: 50703132,
    layerSeeds: deriveLayerSeeds(50703132),
    sliders: {
      wind: 0.42,
      outflow: 0.68,
      flare: 0.50,
      companion: 0.34,
      spacing: 0.51,
      turbulence: 0.52,
      dust: 0.58,
      excitation: 0.63,
      evolution: 0.57,
      thickness: 0.42,
      filaments: 0.73,
    },
    palette: 'original',
    exposure: 0.96,
  },
  ring: {
    version: 1,
    preset: 'ring',
    seed: 285117,
    layerSeeds: deriveLayerSeeds(285117),
    sliders: {
      wind: 0.25,
      outflow: 0.46,
      flare: 0.56,
      companion: 0.18,
      spacing: 0.48,
      turbulence: 0.44,
      dust: 0.54,
      excitation: 0.62,
      evolution: 0.68,
      thickness: 0.38,
      filaments: 0.68,
    },
    palette: 'original',
    exposure: 0.94,
  },
  nursery: {
    version: 1,
    preset: 'nursery',
    seed: 882377,
    layerSeeds: deriveLayerSeeds(882377),
    sliders: {
      wind: 0.30,
      outflow: 0.54,
      flare: 0.52,
      companion: 0.28,
      spacing: 0.46,
      turbulence: 0.62,
      dust: 0.64,
      excitation: 0.60,
      evolution: 0.48,
      thickness: 0.54,
      filaments: 0.72,
    },
    palette: 'copper',
    exposure: 0.95,
  },
  'cats-eye': {
    version: 1,
    preset: 'cats-eye',
    seed: 338513,
    layerSeeds: deriveLayerSeeds(338513),
    sliders: {
      wind: 0.45,
      outflow: 0.60,
      flare: 0.48,
      companion: 0.42,
      spacing: 0.66,
      turbulence: 0.38,
      dust: 0.48,
      excitation: 0.66,
      evolution: 0.54,
      thickness: 0.34,
      filaments: 0.70,
    },
    palette: 'opal',
    exposure: 0.94,
  },
  'crab-snr': {
    version: 1,
    preset: 'crab-snr',
    seed: 441923,
    layerSeeds: deriveLayerSeeds(441923),
    sliders: {
      wind: 0.50,
      outflow: 0.52,
      flare: 0.58,
      companion: 0.24,
      spacing: 0.58,
      turbulence: 0.74,
      dust: 0.52,
      excitation: 0.68,
      evolution: 0.62,
      thickness: 0.40,
      filaments: 0.84,
    },
    palette: 'ember',
    exposure: 0.95,
  },
  'sector-hii': {
    version: 1, preset: 'sector-hii', seed: 1001, layerSeeds: deriveLayerSeeds(1001),
    sliders: { wind: 0.3, outflow: 0.5, flare: 0.5, companion: 0.2, spacing: 0.4, turbulence: 0.55, dust: 0.5, excitation: 0.55, evolution: 0.5, thickness: 0.45, filaments: 0.65 },
    palette: 'original', exposure: 0.9,
  },
  'galaxy-disk': {
    version: 1, preset: 'galaxy-disk', seed: 4289, layerSeeds: deriveLayerSeeds(4289),
    sliders: { wind: 0.3, outflow: 0.5, flare: 0.5, companion: 0.2, spacing: 0.4, turbulence: 0.5, dust: 0.58, excitation: 0.58, evolution: 0.5, thickness: 0.45, filaments: 0.62 },
    palette: 'original', exposure: 0.96,
  },
};

export function cloneRecipe(r: NebulaRecipe): NebulaRecipe {
  return {
    ...r,
    layerSeeds: { ...r.layerSeeds },
    sliders: { ...r.sliders },
  };
}

export function resolvePaletteColors(
  paletteId: WebbPaletteId,
  fallback?: { innerColorHex: string; outerColorHex: string; accentColorHex: string; dustColorHex: string }
): WebbPaletteSpec {
  if (paletteId === 'original' && fallback) {
    return { id: 'original', label: 'Original', ...fallback };
  }
  return WEBB_PALETTE_MAP[paletteId] ?? WEBB_PALETTES[0];
}

export function isRecipeModifiedFromPreset(r: NebulaRecipe): boolean {
  const base = DEFAULT_RECIPES_BY_MORPHOLOGY[r.preset];
  if (!base) return true;
  if (r.seed !== base.seed || r.palette !== base.palette) return true;
  for (const k of ['form', 'pulses', 'threads', 'dust'] as const) {
    if (r.layerSeeds[k] !== base.layerSeeds[k]) return true;
  }
  for (const spec of SLIDER_SPECS) {
    if (Math.abs(r.sliders[spec.key] - base.sliders[spec.key]) > 0.005) return true;
  }
  return false;
}

export function shuffleMainSeed(cur: NebulaRecipe, locks: NebulaLayerLocks): NebulaRecipe {
  const nextSeed = randUint32();
  const derived = deriveLayerSeeds(nextSeed);
  return {
    ...cur,
    seed: nextSeed,
    layerSeeds: {
      form: locks.form ? cur.layerSeeds.form : derived.form,
      pulses: locks.pulses ? cur.layerSeeds.pulses : derived.pulses,
      threads: locks.threads ? cur.layerSeeds.threads : derived.threads,
      dust: locks.dust ? cur.layerSeeds.dust : derived.dust,
    },
    sliders: { ...cur.sliders },
  };
}

export function shuffleLayerSeed(cur: NebulaRecipe, layer: NebulaLayerKey): NebulaRecipe {
  return {
    ...cur,
    layerSeeds: {
      ...cur.layerSeeds,
      [layer]: randUint32(),
    },
    sliders: { ...cur.sliders },
  };
}

export function varyRecipe(cur: NebulaRecipe, locks: NebulaLayerLocks): NebulaRecipe {
  const seeded = shuffleMainSeed(cur, locks);
  const jitter = (base: number, amp: number) => clamp01(base + (Math.random() * 2 - 1) * amp);
  return {
    ...seeded,
    sliders: {
      ...seeded.sliders,
      wind: jitter(0.45, 0.35),
      outflow: jitter(0.58, 0.28),
      flare: jitter(0.52, 0.28),
      companion: jitter(0.32, 0.28),
      spacing: jitter(0.52, 0.28),
      turbulence: jitter(0.54, 0.26),
      evolution: jitter(0.55, 0.24),
      thickness: jitter(0.42, 0.20),
    },
  };
}

export function validateRecipe(raw: unknown): NebulaRecipe | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const preset = STUDIO_PRESETS.includes(obj.preset as VolumetricNebulaMorphology)
    ? (obj.preset as VolumetricNebulaMorphology)
    : 'bipolar';
  const base = DEFAULT_RECIPES_BY_MORPHOLOGY[preset];
  const ls = (obj.layerSeeds && typeof obj.layerSeeds === 'object' ? obj.layerSeeds : {}) as Record<string, unknown>;
  const sl = (obj.sliders && typeof obj.sliders === 'object' ? obj.sliders : {}) as Record<string, unknown>;
  const pal = typeof obj.palette === 'string' && obj.palette in WEBB_PALETTE_MAP
    ? (obj.palette as WebbPaletteId)
    : base.palette;

  return {
    version: 1,
    preset,
    seed: clampUint32(Number(obj.seed), base.seed),
    layerSeeds: {
      form: clampUint32(Number(ls.form), base.layerSeeds.form),
      pulses: clampUint32(Number(ls.pulses), base.layerSeeds.pulses),
      threads: clampUint32(Number(ls.threads), base.layerSeeds.threads),
      dust: clampUint32(Number(ls.dust), base.layerSeeds.dust),
    },
    sliders: {
      wind: clamp01(Number(sl.wind), base.sliders.wind),
      outflow: clamp01(Number(sl.outflow), base.sliders.outflow),
      flare: clamp01(Number(sl.flare), base.sliders.flare),
      companion: clamp01(Number(sl.companion), base.sliders.companion),
      spacing: clamp01(Number(sl.spacing), base.sliders.spacing),
      turbulence: clamp01(Number(sl.turbulence), base.sliders.turbulence),
      dust: clamp01(Number(sl.dust), base.sliders.dust),
      excitation: clamp01(Number(sl.excitation), base.sliders.excitation),
      evolution: clamp01(Number(sl.evolution), base.sliders.evolution),
      thickness: clamp01(Number(sl.thickness), base.sliders.thickness),
      filaments: clamp01(Number(sl.filaments), base.sliders.filaments),
    },
    palette: pal,
    exposure: Number.isFinite(Number(obj.exposure))
      ? Math.max(0.4, Math.min(2.0, Number(obj.exposure)))
      : base.exposure,
  };
}

export function encodeRecipeHash(recipe: NebulaRecipe): string {
  return `#recipe=${encodeURIComponent(JSON.stringify(recipe))}`;
}

export function decodeRecipeHash(hash: string): NebulaRecipe | null {
  if (!hash || !hash.includes('recipe=')) return null;
  const idx = hash.indexOf('recipe=');
  const raw = hash.slice(idx + 7).split('&')[0];
  if (!raw || raw.length > 16384) return null;
  try {
    return validateRecipe(JSON.parse(decodeURIComponent(raw)));
  } catch {
    return null;
  }
}

export function loadSavedNebulae(): SavedNebulaVersion[] {
  try {
    const raw = window.localStorage.getItem(STUDIO_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item): SavedNebulaVersion | null => {
        if (!item || typeof item !== 'object') return null;
        const r = validateRecipe((item as Record<string, unknown>).recipe);
        if (!r) return null;
        return {
          id: String((item as Record<string, unknown>).id ?? ''),
          name: String((item as Record<string, unknown>).name ?? r.preset).slice(0, 64),
          savedAt: String((item as Record<string, unknown>).savedAt ?? ''),
          thumbnail: String((item as Record<string, unknown>).thumbnail ?? ''),
          recipe: r,
        };
      })
      .filter((v): v is SavedNebulaVersion => Boolean(v && v.id));
  } catch {
    return [];
  }
}

export function saveNebulaVersion(
  name: string,
  recipe: NebulaRecipe,
  thumbnail: string
): SavedNebulaVersion[] {
  const entry: SavedNebulaVersion = {
    id: `neb-${Date.now()}-${Math.floor(Math.random() * 1e5)}`,
    name: name.trim().slice(0, 64) || `${recipe.preset} · ${recipe.seed}`,
    savedAt: new Date().toLocaleDateString(),
    thumbnail,
    recipe: cloneRecipe(recipe),
  };
  const next = [entry, ...loadSavedNebulae()].slice(0, 24);
  try {
    window.localStorage.setItem(STUDIO_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota exhaustion
  }
  return next;
}

export function deleteSavedNebula(id: string): SavedNebulaVersion[] {
  const next = loadSavedNebulae().filter((v) => v.id !== id);
  try {
    window.localStorage.setItem(STUDIO_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}
