/**
 * Zook Astro — Authoritative Biosphere & Flora Tier Classifier
 *
 * Splits raw `hydrosphere.biosphere` strings/objects into physically grounded
 * rendering tiers so sterile, microbial-crust, marine-only, unshielded algal-mat,
 * vacuum, toxic, molten, and frozen ice worlds never spawn vascular land forests,
 * shrubs, or grass.
 */

export type BiosphereFloraTier =
  | 'none'
  | 'microbial'
  | 'marine-only'
  | 'terrestrial-complex';

export interface BiosphereClassification {
  tier: BiosphereFloraTier;
  /** True for any real life (microbial, marine-only, or terrestrial-complex). */
  hasBiosphere: boolean;
  /** True ONLY when multicellular land flora can physically exist on the surface. */
  hasTerrestrialFlora: boolean;
  /** True when aquatic/pelagic/benthic flora can exist in liquid oceans. */
  hasMarineFlora: boolean;
  /** True when life is strictly unicellular/microbial/endolithic. */
  isUnicellularOnly: boolean;
}

export interface ClassifyBiosphereInput {
  biosphereRaw: unknown;
  isNoSurface: boolean;
  isMolten: boolean;
  isIcy: boolean;
  isVenusianShroud: boolean;
  hasLiquid: boolean;
  pressureBar: number;
  tempK: number;
  freezingPointK: number;
  solventKey: string;
}

const STERILE_RE = /^(none|null|barren|sterile|abiotic|no\s+life|no\s+biosphere|dead)\b/i;
const MICROBIAL_RE =
  /unicellular|microbial|prokaryotic|archaean|white dwarf relic|high radiation crust|subsurface|chemosynthetic|endolithic/i;
const MARINE_ONLY_RE =
  /pelagic|benthic|marine biosphere|deep-water|deep pelagic|algal mat|shelf-algal|sub-iceberg|iceberg shelf|surface unshielded/i;
const CONTINENTAL_AND_MARINE_RE = /continental\s*&\s*marine/i;
const UNSHIELDED_OR_ALGAL_RE = /algal mat|surface unshielded|pelagic\s*&\s*benthic|sub-iceberg|iceberg shelf/i;
const XEROPHYTIC_RE = /xerophytic/i;

const HOSTILE_SOLVENTS = new Set(['H2SO4', 'SO2', 'CO2', 'CH4-C2H6', 'N2']);

export function normalizeBiosphereDescription(raw: unknown): string {
  if (raw == null || raw === false) return '';
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || STERILE_RE.test(trimmed)) return '';
    return trimmed;
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const candidate = obj.description ?? obj.type ?? obj.complexity ?? '';
    const str = String(candidate).trim();
    if (!str || STERILE_RE.test(str)) return '';
    return str;
  }
  return '';
}

const NONE_RESULT: BiosphereClassification = {
  tier: 'none',
  hasBiosphere: false,
  hasTerrestrialFlora: false,
  hasMarineFlora: false,
  isUnicellularOnly: false,
};

function canSupportComplexTerrestrialFlora(input: ClassifyBiosphereInput): boolean {
  if (input.isNoSurface || input.isMolten) return false;
  // Vacuum / ultra-thin atmosphere cannot sustain vascular land plants.
  if (input.pressureBar < 0.06) return false;
  // Toxic sulfuric / condensed CO2 / cryogenic hydrocarbon / Venusian shrouds.
  if (input.isVenusianShroud || HOSTILE_SOLVENTS.has(input.solventKey)) return false;

  if (input.solventKey === 'NH3-H2O') {
    return input.tempK >= 195 && input.tempK <= 268;
  }

  // Water/brine/perchlorate/CO2-aqueous terrestrial flora require liquid-range warmth.
  if (input.isIcy && input.tempK < input.freezingPointK + 2) return false;
  if (input.tempK < 266 || input.tempK >= 345) return false;
  return true;
}

export function classifyPlanetBiosphere(input: ClassifyBiosphereInput): BiosphereClassification {
  if (input.isNoSurface || input.isMolten) {
    return NONE_RESULT;
  }

  const desc = normalizeBiosphereDescription(input.biosphereRaw);
  if (!desc) {
    return NONE_RESULT;
  }

  const terrestrialViable = canSupportComplexTerrestrialFlora(input);

  // Unicellular / microbial / subsurface-only / endolithic worlds.
  if (MICROBIAL_RE.test(desc) && !XEROPHYTIC_RE.test(desc)) {
    return {
      tier: 'microbial',
      hasBiosphere: true,
      hasTerrestrialFlora: false,
      hasMarineFlora: false,
      isUnicellularOnly: true,
    };
  }

  // Marine-only, pelagic/benthic, unshielded algal-mat, or floating-iceberg-shelf worlds.
  if (
    MARINE_ONLY_RE.test(desc) &&
    (!CONTINENTAL_AND_MARINE_RE.test(desc) || UNSHIELDED_OR_ALGAL_RE.test(desc))
  ) {
    return {
      tier: 'marine-only',
      hasBiosphere: true,
      hasTerrestrialFlora: false,
      hasMarineFlora: input.hasLiquid,
      isUnicellularOnly: false,
    };
  }

  // Complex terrestrial candidate — enforce hard physical surface habitability guards.
  if (!terrestrialViable) {
    if (input.hasLiquid && !input.isVenusianShroud && !HOSTILE_SOLVENTS.has(input.solventKey)) {
      return {
        tier: 'marine-only',
        hasBiosphere: true,
        hasTerrestrialFlora: false,
        hasMarineFlora: true,
        isUnicellularOnly: false,
      };
    }
    return {
      tier: 'microbial',
      hasBiosphere: true,
      hasTerrestrialFlora: false,
      hasMarineFlora: false,
      isUnicellularOnly: true,
    };
  }

  return {
    tier: 'terrestrial-complex',
    hasBiosphere: true,
    hasTerrestrialFlora: true,
    hasMarineFlora: input.hasLiquid,
    isUnicellularOnly: false,
  };
}
