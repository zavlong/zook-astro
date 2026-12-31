/**
 * Zook Astro: Early Space Age — Tile Population, GDP & Scaled Monthly Economy Overview
 *
 * Pure headless helper (zero React, zero DOM, zero Three.js).
 * Computes realistic Year-2000 Earth populations (plus off-world colony estimates)
 * and exact district monthly input/output/research flows matching `economyTick.ts`.
 */

import { DISTRICTS } from './catalog';
import type {
  DistrictType,
  FactionState,
  GameResourceKey,
  GameState,
  ResearchMap,
  ResourceMap,
  VoronoiCell,
  WorldBody,
} from './types';

const SUBSCRIPT_DIGITS: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
};

const GAS_FORMULA_MAP: Record<string, string> = {
  nitrogen: 'N₂',
  n2: 'N₂',
  oxygen: 'O₂',
  o2: 'O₂',
  'carbon dioxide': 'CO₂',
  co2: 'CO₂',
  hydrogen: 'H₂',
  h2: 'H₂',
  helium: 'He',
  he: 'He',
  methane: 'CH₄',
  ch4: 'CH₄',
  ammonia: 'NH₃',
  nh3: 'NH₃',
  argon: 'Ar',
  ar: 'Ar',
  'sulfur dioxide': 'SO₂',
  so2: 'SO₂',
  water: 'H₂O',
  'water vapor': 'H₂O',
  h2o: 'H₂O',
  'carbon monoxide': 'CO',
  co: 'CO',
  neon: 'Ne',
  ne: 'Ne',
};

export function formatGasFormula(gasKey: string): string {
  const trimmed = gasKey.trim();
  const mapped = GAS_FORMULA_MAP[trimmed.toLowerCase()];
  if (mapped) return mapped;
  return trimmed.replace(/([A-Za-z])(\d+)/g, (_, ch: string, digits: string) =>
    ch + digits.split('').map((d) => SUBSCRIPT_DIGITS[d] ?? d).join('')
  );
}

export function formatPopulation(pop: number): string {
  if (pop <= 0) return 'Uninhabited';
  if (pop >= 1_000_000) return `${(pop / 1_000_000).toFixed(pop >= 10_000_000 ? 1 : 2)}M`;
  if (pop >= 1_000) return `${Math.round(pop / 1_000)}K`;
  return `${Math.round(pop)}`;
}

export function formatGdpBillions(billions: number): string {
  if (billions <= 0) return '$0';
  if (billions >= 1_000) return `$${(billions / 1_000).toFixed(2)}T`;
  if (billions >= 10) return `$${billions.toFixed(1)}B`;
  if (billions >= 1) return `$${billions.toFixed(2)}B`;
  return `$${Math.max(1, Math.round(billions * 1000))}M`;
}

/** Metro/regional Year-2000 anchor populations (in millions) for Earth tiles. */
const EARTH_CITY_POP_M: Record<string, number> = {
  tokyo: 34.5,
  osaka: 18.6,
  seoul: 21.1,
  beijing: 12.6,
  shanghai: 14.2,
  chongqing: 11.4,
  'guangzhou/shenzhen': 14.8,
  guangzhou: 14.8,
  harbin: 6.4,
  "xi'an": 7.1,
  manila: 13.4,
  jakarta: 15.2,
  bangkok: 9.8,
  mumbai: 16.4,
  delhi: 15.7,
  kolkata: 13.1,
  dhaka: 10.3,
  bengaluru: 6.2,
  hyderabad: 5.9,
  patna: 4.5,
  karachi: 10.1,
  lahore: 6.3,
  kabul: 2.8,
  tehran: 10.4,
  baghdad: 5.6,
  riyadh: 4.1,
  jeddah: 2.9,
  dubai: 1.6,
  'tel aviv': 2.8,
  istanbul: 10.2,
  ankara: 3.7,
  cairo: 13.6,
  lagos: 9.5,
  kinshasa: 6.8,
  johannesburg: 6.1,
  khartoum: 4.0,
  luanda: 3.6,
  tunis: 2.4,
  nairobi: 2.9,
  casablanca: 3.5,
  'addis ababa': 2.9,
  dakar: 2.3,
  'dar es salaam': 2.6,
  'new york': 17.8,
  'los angeles': 11.8,
  chicago: 8.3,
  toronto: 4.8,
  'mexico city': 18.5,
  'santo domingo': 2.9,
  vancouver: 2.2,
  houston: 4.5,
  atlanta: 4.2,
  denver: 2.4,
  'são paulo': 17.1,
  'buenos aires': 12.6,
  manaus: 1.8,
  lima: 7.4,
  bogotá: 6.8,
  santiago: 5.5,
  belém: 1.9,
  caracas: 3.2,
  'porto alegre': 3.7,
  salvador: 3.1,
  london: 8.3,
  paris: 9.7,
  madrid: 5.2,
  berlin: 4.3,
  athens: 3.5,
  rome: 3.7,
  warsaw: 2.7,
  'frankfurt/ruhr': 5.8,
  stockholm: 1.8,
  vienna: 2.2,
  moscow: 12.2,
  'saint petersburg': 4.9,
  kyiv: 3.1,
  tashkent: 2.8,
  almaty: 1.5,
  baku: 2.1,
  minsk: 1.8,
  novosibirsk: 1.6,
  yekaterinburg: 1.5,
  sydney: 4.1,
  melbourne: 3.4,
  perth: 1.5,
};

const OFFWORLD_DISTRICT_POP: Record<DistrictType, number> = {
  urban_research: 240_000,
  agriculture: 95_000,
  spaceport: 120_000,
  alloys: 110_000,
  electronics: 130_000,
  data_center: 55_000,
  polymers: 85_000,
  energy: 45_000,
  extraction: 70_000,
  deep_mining: 60_000,
};

const DISTRICT_GDP_B: Record<DistrictType, number> = {
  urban_research: 145,
  data_center: 120,
  electronics: 110,
  spaceport: 95,
  alloys: 82,
  polymers: 64,
  energy: 58,
  extraction: 52,
  deep_mining: 74,
  agriculture: 38,
};

export interface TileOverview {
  population: number;
  populationLabel: string;
  gdpBillions: number;
  gdpLabel: string;
  effectiveInputs: Partial<ResourceMap>;
  effectiveOutputs: Partial<ResourceMap>;
  effectiveResearch: Partial<ResearchMap>;
  hasEconomy: boolean;
}

export function computeTileOverview(
  cell: VoronoiCell,
  body: WorldBody,
  owner: FactionState | null,
  state: GameState
): TileOverview {
  if (cell.isOcean) {
    return {
      population: 0,
      populationLabel: 'Ocean',
      gdpBillions: 0,
      gdpLabel: '$0',
      effectiveInputs: {},
      effectiveOutputs: {},
      effectiveResearch: {},
      hasEconomy: false,
    };
  }

  const yearsElapsed = state.month / 12;
  const activeDistrict = cell.district ?? cell.construction?.item ?? null;
  let population = 0;

  if (body.isHomeworld) {
    const cityKey = cell.name.toLowerCase();
    const baseM = EARTH_CITY_POP_M[cityKey];
    if (baseM !== undefined) {
      population = baseM * 1_000_000;
    } else if (Math.abs(cell.lat) > 66) {
      population = 12_000; // Polar outpost / research stations
    } else {
      population = 2_400_000;
    }
    population *= Math.pow(1.0085, yearsElapsed);
    if (cell.district) population *= 1.15;
  } else if (cell.district) {
    population = OFFWORLD_DISTRICT_POP[cell.district] * Math.pow(1.018, yearsElapsed);
  } else if (cell.construction) {
    population = 15_000;
  } else {
    population = 0;
  }

  const effectiveInputs: Partial<ResourceMap> = {};
  const effectiveOutputs: Partial<ResourceMap> = {};
  const effectiveResearch: Partial<ResearchMap> = {};

  if (activeDistrict) {
    const def = DISTRICTS[activeDistrict];
    const traits = owner?.traits ?? [];
    const unlocked = owner?.unlockedTechs ?? [];

    const alloyMult = unlocked.includes('advanced_alloys') ? 1.2 : 1.0;
    const nobleMult =
      (unlocked.includes('heavy_noble_distillation') ? 1.35 : 1.0) *
      (traits.includes('cryo_engineering') ? 1.15 : 1.0);
    const elecTraitMult = traits.includes('semiconductor_cluster') ? 1.12 : 1.0;
    const extractTraitMult = traits.includes('deep_crust_refining') ? 1.12 : 1.0;
    const agroTraitMult = traits.includes('closed_loop_agronomy') ? 1.15 : 1.0;
    const hydroYieldMult =
      (unlocked.includes('hydroponic_cultivars') ? 1.2 : 1.0) *
      (unlocked.includes('rad_hardened_biospheres') ? 1.15 : 1.0);
    const extremophileMult = unlocked.includes('extremophile_bioreactors') ? 1.2 : 1.0;
    const waterTraitMult = traits.includes('cryo_engineering') ? 1.15 : 1.0;

    for (const [kRaw, v] of Object.entries(def.inputs)) {
      const k = kRaw as GameResourceKey;
      if (typeof v === 'number' && v > 0) effectiveInputs[k] = Math.round(v * 100) / 100;
    }

    for (const [kRaw, v] of Object.entries(def.outputs)) {
      const k = kRaw as GameResourceKey;
      if (typeof v !== 'number' || v <= 0) continue;
      let m = 1.0;
      if (cell.bonusResource === k) m *= cell.bonusMultiplier;
      if (k in body.depositRichness) {
        m *= 0.65 + (body.depositRichness[k as keyof typeof body.depositRichness] ?? 1.0) * 0.55;
      }
      if (k === 'alloys') m *= alloyMult;
      if (k === 'nobleGases') m *= nobleMult;
      if (k === 'electronics') m *= elecTraitMult;
      if (k === 'metals' || k === 'silicates') m *= extractTraitMult;
      if (k === 'food' || k === 'organics') m *= agroTraitMult;
      if (k === 'food' || k === 'oxygen') m *= hydroYieldMult;
      if (k === 'ammonia' || k === 'organics') m *= extremophileMult;
      if (k === 'water') m *= waterTraitMult;
      if (body.isHomeworld) {
        if (k === 'lanthanides') m *= state.homeworldDepletion.lanthanideReserveFrac;
        if (k === 'actinides') m *= state.homeworldDepletion.actinideReserveFrac;
        if (k === 'nobleGases') m *= state.homeworldDepletion.nobleGasReserveFrac;
      }
      effectiveOutputs[k] = Math.round(v * m * 10) / 10;
    }

    const homeResearchMult = body.isHomeworld
      ? (unlocked.includes('closed_loop_arcology') ? 1.25 : 1.0) *
        (unlocked.includes('machine_intelligence') ? 1.2 : 1.0) *
        (traits.includes('orbital_finance') ? 1.12 : 1.0)
      : 1.0;
    const physicsTechMult = unlocked.includes('orbital_optics') ? 1.15 : 1.0;
    const engineeringTechMult = unlocked.includes('zero_g_drydocks') ? 1.15 : 1.0;
    const mathTechMult = unlocked.includes('autonomous_logistics') ? 1.15 : 1.0;
    const biologyTechMult =
      (unlocked.includes('space_medicine') ? 1.15 : 1.0) *
      (unlocked.includes('rad_hardened_biospheres') ? 1.15 : 1.0);

    if (def.research.physics) effectiveResearch.physics = Math.round(def.research.physics * homeResearchMult * physicsTechMult * 10) / 10;
    if (def.research.materials) effectiveResearch.materials = Math.round(def.research.materials * homeResearchMult * 10) / 10;
    if (def.research.engineering) effectiveResearch.engineering = Math.round(def.research.engineering * homeResearchMult * engineeringTechMult * 10) / 10;
    if (def.research.mathematics) effectiveResearch.mathematics = Math.round(def.research.mathematics * homeResearchMult * mathTechMult * 10) / 10;
    if (def.research.biology) effectiveResearch.biology = Math.round(def.research.biology * homeResearchMult * biologyTechMult * 10) / 10;
  }

  let gdpBillions = 0;
  if (body.isHomeworld) {
    // Regional economic weight scaled by realistic per-capita factor + active district
    const perCapitaK = Math.abs(cell.lat) > 66 ? 12 : cell.lon < -30 || (cell.lon > -12 && cell.lon < 35 && cell.lat > 36) || (cell.lon > 125 && cell.lat > 28) ? 34 : 11;
    gdpBillions = (population * perCapitaK * 1000) / 1e9;
    if (cell.district) gdpBillions += DISTRICT_GDP_B[cell.district] * 0.45;
  } else if (cell.district) {
    gdpBillions = DISTRICT_GDP_B[cell.district] * (0.85 + cell.bonusMultiplier * 0.25);
  } else if (cell.construction) {
    gdpBillions = 4.2;
  }

  return {
    population: Math.round(population),
    populationLabel: formatPopulation(population),
    gdpBillions: Math.round(gdpBillions * 100) / 100,
    gdpLabel: formatGdpBillions(gdpBillions),
    effectiveInputs,
    effectiveOutputs,
    effectiveResearch,
    hasEconomy: Boolean(activeDistrict),
  };
}
