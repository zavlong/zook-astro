/**
 * Zook Astro — Species-Relative Habitability Model (Spawn-Time Only)
 *
 * IMPORTANT PERFORMANCE INVARIANT:
 * Invoke `computeHabitability` strictly ONCE when spawning a colony (never in
 * per-frame render loops, terrain/biome shaders, or for uncolonized worlds).
 * Cache the returned `[0.0 .. 1.0]` score on the spawned colony record.
 */

import type { SectorEmpire } from '../data/empireData';
import type { RealisticPlanetBody } from '../data/starSystemData';
import { clamp } from '../math/mathUtils';
import type { RealisticMoon } from '../../types/astrophysics';
import type {
  HabitabilityOptions,
  HabitabilityPlanetEnv,
  NonAqueousLiquid,
  SpeciesBiology,
  SpeciesHomeworldProfile,
  SpeciesSolvent,
} from './colonyEconomyTypes';

const BAR_TO_ATM = 0.986923;
const EXCESS_PRESSURE_SCALE = 0.35;
const VACUUM_PENALTY = Math.pow(Math.log(2), 1.5) * EXCESS_PRESSURE_SCALE;

interface GasPenaltyPair {
  neg: number;
  pos: number;
}

interface BiologyPenaltyTable {
  o2: GasPenaltyPair;
  co2: GasPenaltyPair;
  so2: GasPenaltyPair;
}

const BIOLOGY_PENALTIES: Record<'standard' | 'plantoid' | 'fungoid', BiologyPenaltyTable> = {
  standard: {
    o2: { neg: 12.0, pos: 1.5 },
    co2: { neg: 0.8, pos: 6.0 },
    so2: { neg: 0.0, pos: 40.0 },
  },
  plantoid: {
    o2: { neg: 7.0, pos: 1.2 },
    co2: { neg: 4.5, pos: 3.0 },
    so2: { neg: 0.0, pos: 40.0 },
  },
  fungoid: {
    o2: { neg: 9.0, pos: 1.5 },
    co2: { neg: 0.5, pos: 4.5 },
    so2: { neg: 0.0, pos: 40.0 },
  },
};

function asymmetricPenalty(delta: number, pair: GasPenaltyPair): number {
  return delta < 0 ? -delta * pair.neg : delta * pair.pos;
}

/**
 * Computes deterministic species-relative habitability in `[0.0 .. 1.0]`.
 *
 * Anchors:
 * - Homeworld = `1.00`
 * - Temperate gas giant / barren / thick SO₂ or NH₃ = `0.30`
 * - Molten / frozen extremes = `0.00`
 * - Synthetic species ignore reactive gas toxicity and keep `atmoScore >= 0.75`
 */
export function computeHabitability(
  planet: HabitabilityPlanetEnv,
  speciesHomeworld: SpeciesHomeworldProfile,
  options?: HabitabilityOptions
): number {
  options?.onEvaluated?.();

  if (planet.isMolten || planet.isFrozen) {
    return 0.0;
  }

  const climateScore = clamp(
    1.0 - Math.abs(planet.tempK - speciesHomeworld.tempK) / 120.0,
    0.0,
    1.0
  );
  if (climateScore <= 0.0) {
    return 0.0;
  }

  const homeP = Math.max(1e-4, speciesHomeworld.totalPressureAtm);
  const planetP = Math.max(0.0, planet.totalPressureAtm);
  const pRatio = planetP / homeP;

  // Synthetic override: ignore reactive gas toxicity, mild total-pressure penalty only.
  if (speciesHomeworld.biology === 'synthetic') {
    const atmoScore =
      pRatio <= 1e-6
        ? 0.75
        : Math.max(0.75, Math.exp(-Math.abs(Math.log(pRatio)) * 0.12));
    return clamp(climateScore * atmoScore, 0.0, 1.0);
  }

  // Gas giant / barren floor (requires full domes or cloud cities).
  if (planet.isGasGiant || planet.isBarren || planetP <= 0.001) {
    return clamp(climateScore * 0.30, 0.0, 1.0);
  }

  const tableKey: 'standard' | 'plantoid' | 'fungoid' =
    speciesHomeworld.biology === 'plantoid'
      ? 'plantoid'
      : speciesHomeworld.biology === 'fungoid'
        ? 'fungoid'
        : 'standard';
  const table = BIOLOGY_PENALTIES[tableKey];

  let reactivePenalty = 0.0;
  reactivePenalty += asymmetricPenalty(planet.o2 - speciesHomeworld.o2, table.o2);
  reactivePenalty += asymmetricPenalty(planet.co2 - speciesHomeworld.co2, table.co2);
  reactivePenalty += asymmetricPenalty(planet.so2 - speciesHomeworld.so2, table.so2);

  // Solvent swap: water-native treats NH3 as toxic; ammonia-native treats H2O as toxic.
  if (speciesHomeworld.solvent === 'ammonia') {
    reactivePenalty += asymmetricPenalty(planet.h2o - speciesHomeworld.h2o, {
      neg: 0.0,
      pos: 25.0,
    });
    reactivePenalty += asymmetricPenalty(planet.nh3 - speciesHomeworld.nh3, {
      neg: 0.5,
      pos: 0.5,
    });
  } else {
    reactivePenalty += asymmetricPenalty(planet.nh3 - speciesHomeworld.nh3, {
      neg: 0.0,
      pos: 25.0,
    });
    reactivePenalty += asymmetricPenalty(planet.h2o - speciesHomeworld.h2o, {
      neg: 0.5,
      pos: 0.5,
    });
  }

  // Inert gases (N2, H2, CH4, noble gases) act strictly via raw total pressure ratio.
  const pressurePenalty =
    pRatio < 1.0
      ? (1.0 - pRatio) * VACUUM_PENALTY
      : Math.pow(Math.log(pRatio), 1.5) * EXCESS_PRESSURE_SCALE;

  const atmoScore = 0.30 + 0.70 * Math.exp(-(reactivePenalty + pressurePenalty));
  return clamp(climateScore * atmoScore, 0.0, 1.0);
}

function gasFraction(gases: Record<string, number> | undefined, key: string): number {
  if (!gases) return 0;
  const direct = gases[key];
  if (typeof direct === 'number' && Number.isFinite(direct)) return Math.max(0, direct);
  const upper = key.toUpperCase();
  for (const [k, v] of Object.entries(gases)) {
    if (k.toUpperCase() === upper && typeof v === 'number' && Number.isFinite(v)) {
      return Math.max(0, v);
    }
  }
  return 0;
}

function detectNonAqueousLiquids(
  solventRaw: string,
  clsLower: string,
  hasLiquid: boolean
): NonAqueousLiquid[] {
  if (!hasLiquid) return [];
  const s = `${solventRaw} ${clsLower}`.toLowerCase();
  const found = new Set<NonAqueousLiquid>();
  if (s.includes('ch4') || s.includes('methane') || s.includes('ethane')) found.add('CH4');
  if (s.includes('so2') || s.includes('sulfur dioxide') || s.includes('sulfuric') || s.includes('h2so4')) {
    found.add('SO2');
  }
  if (s.includes('nh3') || s.includes('ammonia')) found.add('NH3');
  if (s.includes('h2o') || s.includes('water') || s.includes('brine') || s.includes('ocean')) {
    if (!s.includes('ch4') && !s.includes('so2')) {
      found.add('H2O');
    } else if (s.includes('h2o') || s.includes('water')) {
      found.add('H2O');
    }
  }
  return Array.from(found);
}

/**
 * Extracts a normalized `HabitabilityPlanetEnv` from a StarGen planet or moon.
 */
export function extractPlanetEnvFromBody(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null
): HabitabilityPlanetEnv {
  const isMoon = Boolean(moon);
  const body = moon ?? planet;
  const rawClass = isMoon ? moon?.moonClass || 'Moon' : planet.planetClass || 'Planet';
  const clsLower = rawClass.toLowerCase();

  const parentIsGasGiant =
    planet.gasFrac >= 0.015 ||
    planet.massEarth >= 15 ||
    (planet.planetClass || '').toLowerCase().includes('gas giant') ||
    (planet.planetClass || '').toLowerCase().includes('ice giant');

  const isGasGiant =
    !isMoon &&
    (parentIsGasGiant ||
      clsLower.includes('gas giant') ||
      clsLower.includes('ice giant') ||
      clsLower.includes('neptune') ||
      clsLower.includes('jupiter') ||
      clsLower.includes('supercritical') ||
      clsLower.includes('steam'));

  const pressureBar = body.pressureBar ?? 0;
  const totalPressureAtm = isGasGiant ? Math.max(10, pressureBar * BAR_TO_ATM) : Math.max(0, pressureBar * BAR_TO_ATM);
  const tempK = body.surfaceTempK || body.T_eq || 288;
  const hydro = body.hydrosphere;
  const coveragePct = hydro?.coveragePct ?? 0;
  const solventRaw = hydro?.solvent || '';
  const hasLiquid = !isGasGiant && coveragePct > 5;

  const isMolten =
    !isGasGiant &&
    (tempK >= 650 ||
      clsLower.includes('molten') ||
      clsLower.includes('lava') ||
      solventRaw.toLowerCase().includes('magma'));

  const isFrozen =
    !isGasGiant &&
    !isMolten &&
    (tempK <= 155 || (clsLower.includes('frozen') && !hasLiquid && tempK < 185));

  const isBarren =
    !isGasGiant &&
    !isMolten &&
    (totalPressureAtm <= 0.005 || clsLower.includes('barren') || clsLower.includes('airless'));

  const isOceanWorld =
    hasLiquid &&
    (coveragePct >= 85 ||
      clsLower.includes('ocean world') ||
      clsLower.includes('pelagic') ||
      clsLower.includes('water world'));

  const gases = body.gases;
  const density = body.densityGcm3 || 5.0;
  const rockFrac = body.rockFrac ?? 0.7;
  // Iron/heavy-metal proxy normalized from bulk density & silicate fraction.
  const ironContent = clamp(((density - 2.6) / 4.2) * clamp(rockFrac, 0.2, 1.0), 0.0, 1.0);

  return {
    tempK,
    totalPressureAtm,
    o2: isGasGiant ? 0 : gasFraction(gases, 'O2') * totalPressureAtm,
    co2: isGasGiant ? 0 : gasFraction(gases, 'CO2') * totalPressureAtm,
    so2: isGasGiant ? 0 : (gasFraction(gases, 'SO2') + gasFraction(gases, 'H2SO4')) * totalPressureAtm,
    nh3: isGasGiant ? 0 : gasFraction(gases, 'NH3') * totalPressureAtm,
    h2o: isGasGiant ? 0 : gasFraction(gases, 'H2O') * totalPressureAtm,
    isGasGiant,
    isBarren,
    isMolten,
    isFrozen,
    ironContent,
    isOceanWorld,
    nearGasGiant: isMoon && parentIsGasGiant,
    hasRings: !isMoon && Boolean(planet.ringSystem || planet.rings),
    hasBiosphere: Boolean(
      !isGasGiant &&
        hydro?.biosphere &&
        hydro.biosphere.toLowerCase() !== 'none' &&
        !hydro.biosphere.toLowerCase().includes('barren') &&
        !hydro.biosphere.toLowerCase().includes('sterile')
    ),
    nonAqueousLiquids: detectNonAqueousLiquids(solventRaw, clsLower, hasLiquid),
  };
}

/**
 * Resolves a species' reference homeworld atmosphere and biology from an empire.
 */
export function resolveSpeciesHomeworldFromPhenotypeId(
  phenotypeId?: string,
  homeworldEnv?: HabitabilityPlanetEnv | null
): SpeciesHomeworldProfile {
  const phenId = phenotypeId || 'humanoid';
  let biology: SpeciesBiology = 'standard';
  if (phenId === 'synthetic' || phenId === 'energy') {
    biology = 'synthetic';
  } else if (phenId === 'plantoid') {
    biology = 'plantoid';
  } else if (phenId === 'fungoid') {
    biology = 'fungoid';
  }

  let solvent: SpeciesSolvent = 'water';
  if (homeworldEnv && homeworldEnv.tempK < 250 && homeworldEnv.nonAqueousLiquids.includes('NH3')) {
    solvent = 'ammonia';
  }

  if (homeworldEnv && !homeworldEnv.isGasGiant && !homeworldEnv.isBarren && !homeworldEnv.isMolten && !homeworldEnv.isFrozen) {
    return {
      tempK: homeworldEnv.tempK,
      totalPressureAtm: Math.max(0.1, homeworldEnv.totalPressureAtm),
      o2: homeworldEnv.o2,
      co2: homeworldEnv.co2,
      so2: homeworldEnv.so2,
      nh3: homeworldEnv.nh3,
      h2o: homeworldEnv.h2o,
      biology,
      solvent,
    };
  }

  if (solvent === 'ammonia') {
    return {
      tempK: 215,
      totalPressureAtm: 1.0,
      o2: 0.0,
      co2: 0.002,
      so2: 0.0,
      nh3: 0.08,
      h2o: 0.0,
      biology,
      solvent,
    };
  }

  return {
    tempK: 288,
    totalPressureAtm: 1.0,
    o2: 0.21,
    co2: 0.0004,
    so2: 0.0,
    nh3: 0.0,
    h2o: 0.015,
    biology,
    solvent,
  };
}

export function resolveSpeciesHomeworldProfile(
  empire: SectorEmpire,
  homeworldEnv?: HabitabilityPlanetEnv | null
): SpeciesHomeworldProfile {
  return resolveSpeciesHomeworldFromPhenotypeId(empire.phenotype?.id, homeworldEnv);
}
