/**
 * Zook Astro — System Editor Presets, Constants & Client Formatting Helpers
 *
 * Pure UI option lists, gas normalization, and number formatting.
 * All physics recomputations run on Go (`POST /api/sectors/recompute-system`).
 */

export const PLANET_CLASSES = [
  'Terrestrial World',
  'Temperate Terrestrial World',
  'Temperate Aquatic Terrestrial World',
  'Sub-Earth World',
  'Super-Earth World',
  'Desert World',
  'Ocean World',
  'Temperate Aquatic Ocean World',
  'Venusian World',
  'Ice World',
  'Frozen World',
  'Cryo-Ammonia World',
  'Methane World',
  'Supercritical Water World',
  'Steam World',
  'Water Giant',
  'Sub-Neptune',
  'Gas Dwarf',
  'Ice Giant',
  'Warm Neptune',
  'Hot Neptune',
  'Class I Gas Giant',
  'Class II Gas Giant',
  'Class III Gas Giant',
  'Class III Hot Jupiter',
  'Class IV Hot Jupiter',
  'Class V Hot Jupiter',
  'Gas Giant Class I (Ammonia Clouds)',
  'Gas Giant Class II (Water Clouds)',
  'Gas Giant Class III (Cloudless)',
  'Gas Giant Class IV (Alkali Metals)',
  'Gas Giant Class V (Silicate Clouds)',
  'Hot Jupiter',
  'Molten World',
  'Lava World',
  'Carbon World',
  'Iron Core World',
  'Chthonian Stripped Giant Core',
];

export const MOON_CLASSES = [
  'Silicate Rocky Moon',
  'Temperate Rocky Moon',
  'Temperate Aquatic Rocky Moon',
  'Frozen Airless Moon',
  'Frozen Moon',
  'Ice Moon',
  'Cryo-Ammonia Moon',
  'Methane Moon',
  'Sub-Moon',
  'Captured Asteroid',
  'Supercritical Water Moon',
  'Steam Moon',
  'Molten Moon',
];

export const ATMOSPHERE_TYPES = [
  'Airless Vacuum',
  'Trace / Exosphere',
  'Thin Carbon Dioxide (Martian)',
  'Nitrogen-Oxygen (Earth-like)',
  'Dense Carbon Dioxide (Venusian)',
  'Hydrogen-Helium (Jovian)',
  'Primary Neptunian Envelope',
  'Methane-Nitrogen (Cryogenic Titan-like)',
  'Ammonia-Water (Reducing)',
  'Sulfur Dioxide & Volcanic',
  'Supercritical Steam-CO2 Envelope',
  'Silicate & Alkali Rock-Vapor Exosphere',
];

export const OCEAN_SOLVENTS = [
  'None (No Ocean / Dry)',
  'Water (H2O)',
  'Brine Water (H2O + Salts)',
  'Ammonia (NH3)',
  'Ammonia-Water (NH3-H2O)',
  'Methane (CH4)',
  'Hydrocarbons (CH4-C2H6)',
  'Supercritical H2O',
  'Supercritical CO2',
  'Sulfuric Acid (H2SO4)',
  'Sulfur Dioxide (SO2)',
  'Acidic Heavy Brine',
  'Silicate Magma',
];

export const HYDROSPHERE_STATES = [
  'Dry / Desiccated',
  'Liquid Oceans',
  'Shallow Seas & Endorheic Lakes',
  'Global Surface Liquid Ocean (100% Coverage)',
  'Subsurface Ocean (Ice Shell)',
  'Frozen Surface Ice Sheet',
  'Supercritical Fluid',
  'Surface Liquid Silicate Lava Seas',
];

export const BIOSPHERE_TYPES = [
  'Barren / Sterile',
  'Prebiotic Organic Soup',
  'Chemotrophic Archaea',
  'Extremophile Microbes',
  'Subsurface Cryo-Chemotrophic Microbes',
  'Photosynthetic Microcellular',
  'Multicellular Marine Ecosystem',
  'Terrestrial Flora & Fauna',
  'Complex Sentient Biosphere',
];

export const COMMON_ATMOSPHERIC_GASES: Array<{ code: string; name: string; mu: number }> = [
  { code: 'N2', name: 'Nitrogen (N₂)', mu: 28.0 },
  { code: 'O2', name: 'Oxygen (O₂)', mu: 32.0 },
  { code: 'CO2', name: 'Carbon Dioxide (CO₂)', mu: 44.0 },
  { code: 'H2O', name: 'Water Vapor (H₂O)', mu: 18.0 },
  { code: 'Ar', name: 'Argon (Ar)', mu: 40.0 },
  { code: 'CH4', name: 'Methane (CH₄)', mu: 16.0 },
  { code: 'NH3', name: 'Ammonia (NH₃)', mu: 17.0 },
  { code: 'H2', name: 'Hydrogen (H₂)', mu: 2.0 },
  { code: 'He', name: 'Helium (He)', mu: 4.0 },
  { code: 'SO2', name: 'Sulfur Dioxide (SO₂)', mu: 64.1 },
  { code: 'CO', name: 'Carbon Monoxide (CO)', mu: 28.0 },
  { code: 'H2S', name: 'Hydrogen Sulfide (H₂S)', mu: 34.1 },
  { code: 'Ne', name: 'Neon (Ne)', mu: 20.2 },
  { code: 'H2SO4', name: 'Sulfuric Acid (H₂SO₄)', mu: 98.1 },
  { code: 'SiO', name: 'Silicon Monoxide (SiO)', mu: 44.1 },
  { code: 'Na_K', name: 'Sodium-Potassium Vapor (Na/K)', mu: 31.0 },
  { code: 'Fe_Mg', name: 'Iron-Magnesium Vapor (Fe/Mg)', mu: 40.0 },
  { code: 'Cl2', name: 'Chlorine (Cl₂)', mu: 70.9 },
];

export const ATMOSPHERE_PRESETS: Record<
  string,
  { pressureBar: number; albedo?: number; gases: Record<string, number> }
> = {
  'Airless Vacuum': { pressureBar: 0, albedo: 0.14, gases: {} },
  'Trace / Exosphere': { pressureBar: 0.001, albedo: 0.16, gases: { CO2: 0.6, N2: 0.25, Ar: 0.15 } },
  'Thin Carbon Dioxide (Martian)': { pressureBar: 0.008, albedo: 0.22, gases: { CO2: 0.953, N2: 0.027, Ar: 0.016, O2: 0.004 } },
  'Nitrogen-Oxygen (Earth-like)': { pressureBar: 1.013, albedo: 0.3, gases: { N2: 0.7808, O2: 0.2095, Ar: 0.0093, CO2: 0.0004 } },
  'Dense Carbon Dioxide (Venusian)': { pressureBar: 92.0, albedo: 0.75, gases: { CO2: 0.965, N2: 0.035 } },
  'Hydrogen-Helium (Jovian)': { pressureBar: 10.0, albedo: 0.52, gases: { H2: 0.75, He: 0.24, CH4: 0.01 } },
  'Primary Neptunian Envelope': { pressureBar: 15.0, albedo: 0.35, gases: { H2: 0.72, He: 0.23, CH4: 0.035, NH3: 0.015 } },
  'Methane-Nitrogen (Cryogenic Titan-like)': { pressureBar: 1.45, albedo: 0.22, gases: { N2: 0.942, CH4: 0.056, H2: 0.002 } },
  'Ammonia-Water (Reducing)': { pressureBar: 2.4, albedo: 0.38, gases: { N2: 0.68, NH3: 0.18, CH4: 0.08, H2O: 0.04, H2: 0.02 } },
  'Sulfur Dioxide & Volcanic': { pressureBar: 1.8, albedo: 0.42, gases: { SO2: 0.58, CO2: 0.3, N2: 0.08, H2S: 0.04 } },
  'Supercritical Steam-CO2 Envelope': { pressureBar: 260.0, albedo: 0.62, gases: { H2O: 0.72, CO2: 0.22, N2: 0.06 } },
  'Silicate & Alkali Rock-Vapor Exosphere': { pressureBar: 0.08, albedo: 0.08, gases: { SiO: 0.48, O2: 0.25, Na_K: 0.22, Fe_Mg: 0.05 } },
};

export interface StarBlankFieldFlags {
  spectralTypeBlank?: boolean;
  massBlank?: boolean;
  radiusBlank?: boolean;
  teffBlank?: boolean;
  lumBlank?: boolean;
}

export interface PlanetBlankFieldFlags {
  aBlank?: boolean;
  eBlank?: boolean;
  periodBlank?: boolean;
  incBlank?: boolean;
  rotBlank?: boolean;
  tiltBlank?: boolean;
  massBlank?: boolean;
  radiusBlank?: boolean;
  gravityBlank?: boolean;
  densityBlank?: boolean;
  rockBlank?: boolean;
  iceBlank?: boolean;
  gasBlank?: boolean;
  pressureBlank?: boolean;
  albedoBlank?: boolean;
  teqBlank?: boolean;
  ghBlank?: boolean;
  tsurfBlank?: boolean;
}

export function isNoOceanSolvent(solvent?: string | null): boolean {
  if (!solvent) return true;
  const s = solvent.trim().toLowerCase();
  return s === '' || s === 'none' || s.startsWith('none ') || s.includes('no ocean');
}

export function ensureNormalizedGasRecord(gases?: Record<string, number> | null): Record<string, number> {
  if (!gases) return {};
  const entries = Object.entries(gases).filter(
    ([k, v]) => k.trim() !== '' && typeof v === 'number' && !Number.isNaN(v) && v >= 0
  );
  if (entries.length === 0) return {};
  const maxVal = Math.max(...entries.map(([, v]) => v));
  const sumVal = entries.reduce((acc, [, v]) => acc + v, 0);
  const scale = maxVal > 1.001 || sumVal > 1.5 ? 0.01 : 1.0;
  const out: Record<string, number> = {};
  for (const [k, v] of entries) {
    out[k] = +(v * scale).toFixed(5);
  }
  return out;
}

export function normalizeGasesTo100(gases: Record<string, number>): Record<string, number> {
  const clean = ensureNormalizedGasRecord(gases);
  const keys = Object.keys(clean);
  if (keys.length === 0) return {};
  const total = keys.reduce((acc, k) => acc + Math.max(0, clean[k]), 0);
  if (total <= 0) return clean;
  const out: Record<string, number> = {};
  for (const k of keys) {
    out[k] = +(Math.max(0, clean[k]) / total).toFixed(4);
  }
  return out;
}

export function formatCleanNumber(val: number, maxSigFigs = 4): number {
  if (!Number.isFinite(val) || val === 0) return 0;
  if (Math.abs(val) >= 100) return +val.toFixed(1);
  if (Math.abs(val) >= 1) return +val.toFixed(3);
  return +val.toPrecision(maxSigFigs);
}
