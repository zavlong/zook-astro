/**
 * Zook Astro — Procedural Colony & Orbital Station Statistics Generator
 *
 * Pure generation module: ZERO React, ZERO Three.js, ZERO DOM dependencies.
 * Deterministically synthesizes realistic Population, Technology, and Economy
 * telemetry for any colonized planet or moon from empire traits, colony
 * designation, and host body astrophysics.
 */

import type { RealisticMoon } from '../../types/astrophysics';
import type { RealisticPlanetBody } from '../data/starSystemData';
import type { ColonyDesignation, SectorEmpire } from '../data/empireData';

export interface ColonyPopulationStats {
  total: number;
  totalFormatted: string;
  orbitalCrew: number;
  orbitalCrewFormatted: string;
  growthRatePct: number;
  urbanizationPct: number;
  habitabilityPct: number;
  habitatMode: string;
  stabilityPct: number;
  moralePct: number;
}

export interface ColonyTechStats {
  tier: number;
  tierRoman: 'I' | 'II' | 'III' | 'IV' | 'V';
  techLevel: number; // 1.0–10.0
  kardashevIndex: string;
  physicsRp: number;
  engineeringRp: number;
  societyRp: number;
  totalRp: number;
  automationPct: number;
  breakthroughs: string[];
}

export interface ColonyResourceFlows {
  energy: number;
  minerals: number;
  alloys: number;
  food: number;
  consumerGoods: number;
  exotics: number;
  exoticLabel: string;
}

export interface ColonyEconomyStats {
  gdpBillions: number;
  gdpFormatted: string;
  gdpPerCapitaCr: number;
  netBalanceBillions: number;
  netBalanceFormatted: string;
  infrastructureClass: string;
  infrastructureScore: number; // 1–10
  flows: ColonyResourceFlows;
  primaryExports: string[];
}

export interface ColonyStatusReport {
  stationName: string;
  stationArchetype: string;
  hostName: string;
  hostClass: string;
  isMoon: boolean;
  designation: ColonyDesignation;
  empire: SectorEmpire;
  colonyAgeYears: number;
  population: ColonyPopulationStats;
  tech: ColonyTechStats;
  economy: ColonyEconomyStats;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function fnv1a32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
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

export function formatColonyPop(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 1 : 2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K`;
  return `${Math.round(n)}`;
}

export function formatGalacticCredits(billions: number): string {
  const abs = Math.abs(billions);
  const sign = billions < 0 ? '-' : '';
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(abs >= 10000 ? 1 : 2)} T Cr`;
  if (abs >= 1) return `${sign}${abs.toFixed(abs >= 100 ? 0 : 1)} B Cr`;
  return `${sign}${Math.max(1, Math.round(abs * 1000))} M Cr`;
}

export function getStationArchetypeLabel(
  designation: ColonyDesignation,
  empire?: SectorEmpire | null
): string {
  const isHive =
    empire &&
    (empire.government.id === 'hivemind' ||
      empire.ethics.some((e) => e.id === 'gestalt'));
  const phen = empire?.phenotype.id;

  if (phen === 'synthetic') {
    switch (designation) {
      case 'Capital':
        return 'Cybernetic Central Nexus';
      case 'Military Station':
        return 'Autonomous Defense Matrix';
      case 'Research Station':
        return 'Quantum Computation Spire';
      case 'Mining Outpost':
        return 'Automated Extraction Node';
      case 'Industrial Hub':
        return 'Self-Replicating Foundry Grid';
      case 'Agri-World':
        return 'Nutrient Synthesis Array';
      default:
        return 'Cybernetic Habitat Block';
    }
  }
  if (phen === 'lithoid') {
    switch (designation) {
      case 'Capital':
        return 'Crystalline Monolith Citadel';
      case 'Military Station':
        return 'Faceted Bastion Spire';
      default:
        return 'Resonant Quartz Habitat';
    }
  }
  if (phen === 'energy') {
    switch (designation) {
      case 'Capital':
        return 'Ethereal Conduit Citadel';
      case 'Military Station':
        return 'Plasma Lance Sanctum';
      default:
        return 'Harmonic Energy Lattice';
    }
  }
  if (isHive || phen === 'fungoid' || phen === 'plantoid' || phen === 'arthropoid') {
    switch (designation) {
      case 'Capital':
        return 'Living Hive-Spire & Synaptic Core';
      case 'Military Station':
        return 'Bio-Hive Brood Bastion';
      case 'Colony':
        return 'Organic Chrysalis Node';
      case 'Mining Outpost':
        return 'Bio-Acidic Harvester Tendril';
      case 'Research Station':
        return 'Synaptic Mycelium Cluster';
      case 'Industrial Hub':
        return 'Organic Spawning Vat-Hive';
      case 'Agri-World':
        return 'Symbiotic Canopy Nursery';
      default:
        return 'Organic Chrysalis Node';
    }
  }

  switch (designation) {
    case 'Capital':
      return 'Imperial Citadel Starbase';
    case 'Military Station':
      return 'Orbital Naval Bastion & Fleet Anchorage';
    case 'Colony':
      return 'Stanford Torus Ring Station';
    case 'Mining Outpost':
      return 'Orbital Ore Refinery & Mass-Driver';
    case 'Research Station':
      return 'Deep-Space Observatory & Xenology Array';
    case 'Industrial Hub':
      return 'Orbital Drydock Shipyard & Foundry';
    case 'Agri-World':
      return 'Orbital Hydroponic Bio-Dome Hub';
    default:
      return 'Stanford Torus Ring Station';
  }
}

const CALLSIGN_NOUNS: Record<ColonyDesignation, string[]> = {
  Capital: ['Citadel', 'Aegis', 'Crown', 'Sovereign', 'Highspire', 'Throne'],
  'Military Station': ['Bastion', 'Bulwark', 'Vanguard', 'Aegis', 'Fortress', 'Watch'],
  Colony: ['Haven', 'Spire', 'Torus', 'Anchor', 'Horizon', 'Landing'],
  'Mining Outpost': ['Refinery', 'Foundry', 'Driver', 'Bore', 'Shaft', 'Rig'],
  'Research Station': ['Observatory', 'Array', 'Archive', 'Prism', 'Lens', 'Nexus'],
  'Industrial Hub': ['Drydock', 'Forge', 'Gantry', 'Works', 'Anvil', 'Yard'],
  'Agri-World': ['Arbor', 'Canopy', 'Verdant', 'Bio-Ring', 'Terrace', 'Silo'],
};

const CALLSIGN_SUFFIXES = ['Prime', 'Alpha', 'I', '01', 'Central', 'Station', 'High', 'Beacon'];

const EMPIRE_TITLE_WORDS = new Set([
  'the',
  'of',
  'and',
  'united',
  'grand',
  'great',
  'greater',
  'free',
  'holy',
  'sacred',
  'imperial',
  'royal',
  'stellar',
  'star',
  'galactic',
  'democratic',
  'peoples',
  "people's",
  'empire',
  'republic',
  'dominion',
  'directorate',
  'hegemony',
  'ascendancy',
  'collective',
  'commonwealth',
  'concordat',
  'sovereignty',
  'league',
  'hivemind',
  'synod',
  'coalition',
  'federation',
  'compact',
  'union',
  'mandate',
  'kingdom',
  'confederacy',
  'confederation',
  'alliance',
  'nexus',
  'matrix',
  'spore',
  'colony',
  'convergence',
  'imperium',
  'order',
  'state',
  'states',
]);

/**
 * Extracts the core species/polity demonym from an empire name so stations use
 * e.g. "Zoror" instead of "Grand" for "Grand Commonwealth of Zoror", and
 * "Gorgix" instead of "United" for "United Gorgix Empire".
 */
export function extractEmpireDemonym(empireName: string): string {
  const cleaned = (empireName || '').trim().replace(/[.,;:!?]+$/g, '');
  if (!cleaned) return 'Orbital';

  // 1. Prefer the phrase following "of [the]" (e.g. "Grand Empire of Zoror" -> "Zoror")
  const ofMatch = cleaned.match(/\bof\s+(?:the\s+)?(.+)$/i);
  if (ofMatch && ofMatch[1]) {
    const tail = ofMatch[1].trim().replace(/[.,;:!?]+$/g, '');
    const tailWords = tail.split(/\s+/).filter(Boolean);
    if (tailWords.length > 0 && tailWords.length <= 2) {
      return tailWords.join(' ');
    }
    const coreWord = tailWords.find(
      (w) => !EMPIRE_TITLE_WORDS.has(w.toLowerCase().replace(/[^a-z']/g, ''))
    );
    if (coreWord) return coreWord;
    if (tailWords.length >= 2) return `${tailWords[0]} ${tailWords[1]}`;
  }

  // 2. Otherwise pick the first non-title word (skips "United", "Grand", "The", etc.)
  const words = cleaned.split(/\s+/).filter(Boolean);
  for (const w of words) {
    const key = w.toLowerCase().replace(/[^a-z']/g, '');
    if (key && !EMPIRE_TITLE_WORDS.has(key)) {
      return w;
    }
  }

  // 3. Fallback: last non-article word
  for (let i = words.length - 1; i >= 0; i--) {
    const key = words[i].toLowerCase().replace(/[^a-z']/g, '');
    if (key && key !== 'the' && key !== 'of') {
      return words[i];
    }
  }
  return 'Orbital';
}

const TECH_POOL_BY_DES: Record<ColonyDesignation, string[]> = {
  Capital: [
    'Orbital Ring Elevators',
    'Quantum Fleet Relay',
    'Macro-Civic AI Governance',
    'Subspace Diplomatic Core',
    'Fusion Grid Redundancy',
    'Metropolitan Arcology Spires',
  ],
  'Military Station': [
    'Railgun Point-Defense Grid',
    'Subspace Threat Telemetry',
    'Ablative Shield Matrices',
    'Autonomous Interceptor Bays',
    'Fleet Command Encryption',
    'Orbital Torpedo Magazines',
  ],
  Colony: [
    'Closed-Loop Bio-Scrubbers',
    'Modular Habitat Printing',
    'Orbital Shuttle Tethers',
    'Regional Fusion Microgrids',
    'Atmospheric Telemetry Net',
    'Autonomous Cargo Barges',
  ],
  'Mining Outpost': [
    'Electromagnetic Mass-Drivers',
    'Zero-G Ore Smelting',
    'Autonomous Bore Swarms',
    'Tidal Tether Counterweights',
    'Plasma Cutter Arrays',
    'Volatile Ice Cracking',
  ],
  'Research Station': [
    'Gravitational Interferometry',
    'Xeno-Biosphere Containment',
    'Sub-Planck Sensor Array',
    'Cryo-Sample Sequencing',
    'Deep-Core Tomography',
    'Quantum Simulation Clusters',
  ],
  'Industrial Hub': [
    'Orbital Keel Drydocks',
    'Zero-G Alloy Sintering',
    'Magnetic Crane Gantries',
    'Bulk Matter Replicators',
    'Automated Freight Rings',
    'High-Temp Foundry Shields',
  ],
  'Agri-World': [
    'Photonic Hydroponic Domes',
    'Synthetic Nitrogen Fixing',
    'Algal Protein Bioreactors',
    'Orbital Climate Mirrors',
    'Pollinator Drone Swarms',
    'Cryo-Grain Preservation',
  ],
};

function computeHabitabilityPct(
  empire: SectorEmpire,
  tempK: number,
  pressureBar: number,
  gravityG: number,
  hasLiquid: boolean,
  hasBiosphere: boolean,
  isNoSurface: boolean,
  isIcy: boolean,
  rng: () => number
): number {
  const phen = empire.phenotype.id;
  if (phen === 'synthetic' || phen === 'energy') {
    const base = isNoSurface ? 68 : 78;
    return Math.round(clamp(base + (rng() - 0.3) * 18, 55, 98));
  }
  if (isNoSurface) {
    return Math.round(clamp(16 + rng() * 14, 12, 34));
  }

  let score = 88;

  // Temperature penalty (phenotypes tolerate different regimes)
  const idealTemp =
    phen === 'reptilian'
      ? 304
      : phen === 'lithoid'
      ? 295
      : phen === 'aquatic' || phen === 'molluscoid'
      ? 286
      : 288;
  const tempTol = phen === 'lithoid' ? 140 : phen === 'reptilian' ? 52 : 42;
  const tempDiff = Math.abs(tempK - idealTemp);
  score -= Math.max(0, tempDiff - 14) * (58 / tempTol);

  // Pressure penalty
  if (pressureBar < 0.05) score -= phen === 'lithoid' ? 14 : 36;
  else if (pressureBar < 0.3) score -= phen === 'lithoid' ? 6 : 18;
  else if (pressureBar > 6) score -= phen === 'aquatic' ? 8 : 28;
  else if (pressureBar > 2.5) score -= 12;

  // Gravity penalty
  if (gravityG < 0.3) score -= 16;
  else if (gravityG > 1.8) score -= 24;
  else if (gravityG > 1.35) score -= 10;

  if (hasBiosphere) score += 14;
  else if (hasLiquid) score += 8;
  if (isIcy && phen !== 'aquatic' && phen !== 'lithoid') score -= 12;
  if (phen === 'aquatic' && hasLiquid) score += 10;
  if (phen === 'plantoid' && hasBiosphere) score += 8;

  return Math.round(clamp(score + (rng() - 0.5) * 8, 8, 99));
}

function chooseHabitatMode(
  phenId: string,
  habPct: number,
  isNoSurface: boolean,
  hasLiquid: boolean,
  isIcy: boolean,
  coveragePct: number,
  tempK: number
): string {
  if (isNoSurface) return 'Orbital Centrifuge Arks';
  if (phenId === 'synthetic') return 'Machine Server Arcologies';
  if (phenId === 'energy') return 'Magnetospheric Containment Spires';
  if (phenId === 'aquatic' && hasLiquid && coveragePct >= 65) return 'Pelagic Sea-Steads';
  if (habPct >= 68 && !isIcy && tempK >= 245 && tempK <= 325) {
    return hasLiquid && coveragePct >= 75 ? 'Floating Archipelago Cities' : 'Open Biosphere Cities';
  }
  if (isIcy || tempK < 210) return 'Sub-Glacial Thermal Vaults';
  if (phenId === 'lithoid' || tempK > 520) return 'Subterranean Lithic Warrens';
  return 'Pressurized Arcology Domes';
}

export function generateColonyStatusReport(params: {
  claimInfo: {
    empire: SectorEmpire;
    key: string;
    designation: ColonyDesignation;
  };
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  hostName: string;
}): ColonyStatusReport {
  const { claimInfo, planet, moon, hostName } = params;
  const { empire, key, designation } = claimInfo;
  const isMoon = Boolean(moon);
  const seed = fnv1a32(`${key}|${empire.id}|${designation}`);
  const rng = mulberry32(seed);

  const bodyClass = isMoon ? moon?.moonClass || 'Moon' : planet.planetClass || 'Planet';
  const bodyClassLower = bodyClass.toLowerCase();
  const isNoSurface =
    !isMoon &&
    (planet.gasFrac >= 0.015 ||
      planet.massEarth >= 15 ||
      bodyClassLower.includes('gas giant') ||
      bodyClassLower.includes('ice giant') ||
      bodyClassLower.includes('supercritical') ||
      bodyClassLower.includes('steam'));
  const tempK = (isMoon ? moon?.surfaceTempK : planet.surfaceTempK) ?? planet.T_eq ?? 288;
  const pressureBar = (isMoon ? moon?.pressureBar : planet.pressureBar) ?? 0;
  const gravityG = (isMoon ? moon?.gravityG : planet.gravityG) ?? 1.0;
  const radiusEarth = isMoon ? (moon?.radiusKm ?? 1737) / 6371 : planet.radiusEarth || 1.0;
  const rockFrac = (isMoon ? moon?.rockFrac : planet.rockFrac) ?? 0.5;
  const iceFrac = (isMoon ? moon?.iceFrac : planet.iceFrac) ?? 0.1;
  const hydro = isMoon ? moon?.hydrosphere : planet.hydrosphere;
  const coveragePct = hydro?.coveragePct ?? 0;
  const hasLiquid = coveragePct > 5;
  const hasBiosphere = Boolean(hydro?.biosphere);
  const isIcy = !isNoSurface && (iceFrac >= 0.35 || tempK < 220 || bodyClassLower.includes('ice'));
  const isMolten = !isNoSurface && (tempK >= 800 || bodyClassLower.includes('lava') || bodyClassLower.includes('molten'));
  const hasRings = !isMoon && Boolean(planet.ringSystem);

  const ethicsIds = new Set((empire.ethics || []).map((e) => e.id));
  const phenId = empire.phenotype.id;
  const govId = empire.government.id;

  const isMaterialist = ethicsIds.has('materialist');
  const isSpiritualist = ethicsIds.has('spiritualist');
  const isAuthoritarian = ethicsIds.has('authoritarian');
  const isEgalitarian = ethicsIds.has('egalitarian');
  const isMilitarist = ethicsIds.has('militarist');
  const isPacifist = ethicsIds.has('pacifist');
  const isXenophile = ethicsIds.has('xenophile');
  const isGestalt = ethicsIds.has('gestalt');

  // Station callsign
  const empWord = extractEmpireDemonym(empire.name);
  const nouns = CALLSIGN_NOUNS[designation] || CALLSIGN_NOUNS.Colony;
  const noun = nouns[Math.floor(rng() * nouns.length)];
  const suffix = CALLSIGN_SUFFIXES[Math.floor(rng() * CALLSIGN_SUFFIXES.length)];
  const stationName = `${empWord} ${noun} ${suffix}`;
  const stationArchetype = getStationArchetypeLabel(designation, empire);

  // Colony age
  const colonyAgeYears =
    designation === 'Capital'
      ? Math.round(180 + rng() * 470)
      : designation === 'Military Station'
      ? Math.round(35 + rng() * 195)
      : designation === 'Colony' || designation === 'Industrial Hub'
      ? Math.round(25 + rng() * 215)
      : designation === 'Agri-World'
      ? Math.round(20 + rng() * 140)
      : Math.round(6 + rng() * 89);

  // Habitability & Habitat mode
  const habitabilityPct = computeHabitabilityPct(
    empire,
    tempK,
    pressureBar,
    gravityG,
    hasLiquid,
    hasBiosphere,
    isNoSurface,
    isIcy,
    rng
  );
  const habitatMode = chooseHabitatMode(
    phenId,
    habitabilityPct,
    isNoSurface,
    hasLiquid,
    isIcy,
    coveragePct,
    tempK
  );

  // Population scaling by designation, habitability, world area, and age
  const surfaceAreaFactor = clamp(Math.pow(radiusEarth, 1.3), 0.18, 3.2);
  const habFactor = 0.28 + (habitabilityPct / 100) * 1.15;
  const ageFactor = clamp(0.6 + colonyAgeYears / 240, 0.55, 1.9);

  let basePop = 1.5e8;
  switch (designation) {
    case 'Capital':
      basePop = (4.5e9 + rng() * 14.5e9) * clamp(surfaceAreaFactor, 0.6, 2.0);
      break;
    case 'Industrial Hub':
      basePop = (1.1e9 + rng() * 5.2e9) * clamp(surfaceAreaFactor, 0.45, 1.8);
      break;
    case 'Agri-World':
      basePop = (4.5e8 + rng() * 2.8e9) * clamp(surfaceAreaFactor, 0.4, 1.6);
      break;
    case 'Colony':
      basePop = (1.2e8 + rng() * 1.9e9) * clamp(surfaceAreaFactor, 0.35, 1.7);
      break;
    case 'Research Station':
      basePop = (4.5e5 + rng() * 1.8e7);
      break;
    case 'Military Station':
      basePop = (1.5e6 + rng() * 3.35e7);
      break;
    case 'Mining Outpost':
      basePop = (2.8e5 + rng() * 1.4e7);
      break;
  }

  const totalPop = Math.max(
    12000,
    Math.round(
      basePop *
        (designation === 'Research Station' ||
        designation === 'Mining Outpost' ||
        designation === 'Military Station'
          ? 1
          : habFactor * 0.72 + 0.28) *
        Math.min(1.45, ageFactor)
    )
  );
  const orbitalCrewRatio =
    designation === 'Capital'
      ? 0.008 + rng() * 0.012
      : designation === 'Military Station'
      ? 0.35 + rng() * 0.20
      : designation === 'Research Station' || designation === 'Mining Outpost'
      ? 0.18 + rng() * 0.28
      : isNoSurface
      ? 0.82
      : 0.025 + rng() * 0.045;
  const orbitalCrew = Math.max(
    1800,
    Math.round(Math.min(totalPop * 0.92, totalPop * orbitalCrewRatio + 4500))
  );

  const growthRatePct = +(
    clamp(
      (designation === 'Capital' ? 0.6 : designation === 'Colony' ? 1.8 : 0.9) +
        (habitabilityPct - 50) * 0.018 +
        (isXenophile ? 0.35 : 0) +
        (phenId === 'arthropoid' || phenId === 'fungoid' ? 0.45 : 0) +
        (rng() - 0.45) * 0.9,
      -0.2,
      4.2
    )
  ).toFixed(1);

  const urbanizationPct = Math.round(
    clamp(
      (designation === 'Capital'
        ? 86
        : designation === 'Industrial Hub'
        ? 82
        : designation === 'Military Station'
        ? 74
        : designation === 'Agri-World'
        ? 26
        : designation === 'Research Station'
        ? 64
        : designation === 'Mining Outpost'
        ? 54
        : 58) +
        (isNoSurface ? 22 : 0) +
        (rng() - 0.5) * 18,
      14,
      99
    )
  );

  const stabilityPct = Math.round(
    clamp(
      68 +
        (isGestalt ? 16 : 0) +
        (isAuthoritarian ? 6 : 0) +
        (isPacifist ? 5 : 0) +
        (designation === 'Capital' ? 10 : designation === 'Military Station' ? 8 : 0) +
        (habitabilityPct - 55) * 0.18 +
        (rng() - 0.5) * 16,
      45,
      99
    )
  );

  const moralePct = Math.round(
    clamp(
      64 +
        (isEgalitarian ? 9 : 0) +
        (isXenophile ? 5 : 0) +
        (isSpiritualist ? 4 : 0) +
        (isAuthoritarian ? -5 : 0) +
        (habitabilityPct - 50) * 0.25 +
        (rng() - 0.5) * 16,
      40,
      99
    )
  );

  // Tech stats
  let techBase = 4.6;
  if (designation === 'Capital') techBase = 7.2;
  else if (designation === 'Research Station') techBase = 7.6;
  else if (designation === 'Military Station') techBase = 6.6 + (isMilitarist ? 0.6 : 0);
  else if (designation === 'Industrial Hub') techBase = 6.1;
  else if (designation === 'Colony') techBase = 5.0;
  else if (designation === 'Agri-World') techBase = 4.4;
  else if (designation === 'Mining Outpost') techBase = 4.8;

  if (isMaterialist) techBase += 0.9;
  if (govId === 'technocracy') techBase += 0.8;
  if (phenId === 'synthetic' || phenId === 'energy') techBase += 1.0;
  if (isSpiritualist) techBase -= 0.4;
  const techLevel = +clamp(techBase + (rng() - 0.45) * 2.2, 1.4, 9.8).toFixed(1);
  const tier = clamp(Math.ceil(techLevel / 2), 1, 5);
  const tierRoman = (['I', 'II', 'III', 'IV', 'V'][tier - 1] || 'III') as 'I' | 'II' | 'III' | 'IV' | 'V';
  const kardashevIndex = `K-${(0.72 + techLevel * 0.082 + (designation === 'Capital' ? 0.14 : 0)).toFixed(2)}`;

  const rpScale =
    designation === 'Research Station'
      ? 2.8
      : designation === 'Capital'
      ? 2.3
      : designation === 'Military Station'
      ? 1.25
      : designation === 'Industrial Hub'
      ? 1.15
      : 0.72;
  const matBonus = isMaterialist ? 1.25 : 1.0;
  const popLog = Math.log10(Math.max(1e4, totalPop));
  const rpBase = popLog * (9 + techLevel * 4.2) * rpScale * matBonus;
  const physicsRp = Math.round(rpBase * (0.28 + (isNoSurface || isMolten ? 0.16 : 0.04) + rng() * 0.14));
  const engineeringRp = Math.round(rpBase * (0.30 + (designation === 'Industrial Hub' || designation === 'Mining Outpost' ? 0.2 : 0.04) + rng() * 0.14));
  const societyRp = Math.round(rpBase * (0.26 + (hasBiosphere || designation === 'Agri-World' ? 0.18 : 0.04) + rng() * 0.14));
  const totalRp = physicsRp + engineeringRp + societyRp;

  const automationPct = Math.round(
    clamp(
      32 +
        techLevel * 5.2 +
        (phenId === 'synthetic' ? 22 : 0) +
        (isMaterialist ? 8 : 0) +
        (designation === 'Mining Outpost' || designation === 'Industrial Hub' ? 10 : 0) +
        (rng() - 0.5) * 14,
      18,
      99
    )
  );

  // Contextual breakthroughs
  const pool = [...TECH_POOL_BY_DES[designation]];
  if (hasBiosphere) pool.unshift('Exo-Biosphere Symbiosis');
  if (isIcy) pool.unshift('Sub-Glacial Geothermal Taps');
  if (isMolten) pool.unshift('Magma-Core Radiators');
  if (isNoSurface) pool.unshift('Atmospheric Skimming Arrays');
  if (hasRings) pool.unshift('Ring-Arc Shepherding Drones');
  const shuffledPool = pool
    .map((item) => ({ item, k: rng() }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.item);
  const breakthroughs = shuffledPool.slice(0, 3 + (tier >= 4 ? 1 : 0));

  // Economy stats
  const perCapitaBase =
    designation === 'Capital'
      ? 26000
      : designation === 'Research Station'
      ? 42000
      : designation === 'Military Station'
      ? 28000
      : designation === 'Industrial Hub'
      ? 22000
      : designation === 'Mining Outpost'
      ? 36000
      : designation === 'Agri-World'
      ? 14500
      : 16500;
  const gdpPerCapitaCr = Math.round(
    perCapitaBase * (0.65 + techLevel * 0.14) * (0.85 + rng() * 0.35)
  );
  // GDP in billions of credits
  const gdpBillions = Math.max(0.4, (totalPop * gdpPerCapitaCr) / 1e9);
  const gdpFormatted = formatGalacticCredits(gdpBillions);

  const surplusRatio =
    designation === 'Research Station'
      ? -0.18 + rng() * 0.14 // usually subsidized by empire
      : designation === 'Military Station'
      ? -0.12 + rng() * 0.10 // naval upkeep
      : designation === 'Mining Outpost'
      ? 0.08 + rng() * 0.18
      : designation === 'Industrial Hub'
      ? 0.06 + rng() * 0.15
      : designation === 'Agri-World'
      ? 0.04 + rng() * 0.12
      : designation === 'Capital'
      ? 0.02 + rng() * 0.12
      : -0.05 + rng() * 0.14;
  const netBalanceBillions = gdpBillions * surplusRatio;
  const netBalanceFormatted = `${netBalanceBillions >= 0 ? '+' : ''}${formatGalacticCredits(netBalanceBillions)}/yr`;

  const infrastructureScore = clamp(
    Math.round(
      (designation === 'Capital'
        ? 9
        : designation === 'Industrial Hub'
        ? 8
        : designation === 'Military Station'
        ? 7
        : designation === 'Research Station'
        ? 6
        : designation === 'Agri-World'
        ? 6
        : designation === 'Colony'
        ? 5
        : 4) +
        (rng() - 0.5) * 2
    ),
    2,
    10
  );
  const infrastructureClass =
    infrastructureScore >= 9
      ? 'Class-V Imperial Citadel'
      : infrastructureScore >= 7
      ? 'Class-IV Orbital Starport'
      : infrastructureScore >= 5
      ? 'Class-III Commercial Hub'
      : 'Class-II Frontier Rig';

  // Resource flows (units/mo)
  const scale = clamp(popLog * 0.8 + infrastructureScore * 0.9, 3, 18);
  const roundFlow = (v: number) => Math.round(v);
  const exoticLabel = isMolten
    ? 'Heavy Metals'
    : isNoSurface
    ? 'He-3 / Gas'
    : isIcy
    ? 'Cryo-Volatiles'
    : hasBiosphere
    ? 'Bio-Catalysts'
    : hasRings
    ? 'Ring Crystals'
    : 'Rare Isotopes';

  const flows: ColonyResourceFlows = {
    energy: roundFlow(
      (designation === 'Mining Outpost'
        ? 8
        : designation === 'Industrial Hub'
        ? -14
        : designation === 'Military Station'
        ? -12
        : 6) * scale +
        (isNoSurface ? 18 : 0) +
        (rng() - 0.35) * 40
    ),
    minerals: roundFlow(
      (designation === 'Mining Outpost'
        ? 26
        : designation === 'Industrial Hub'
        ? -18
        : designation === 'Colony'
        ? 4
        : -6) *
        scale *
        (0.65 + rockFrac * 0.8) +
        (rng() - 0.4) * 35
    ),
    alloys: roundFlow(
      (designation === 'Industrial Hub'
        ? 24
        : designation === 'Capital'
        ? 10
        : designation === 'Military Station'
        ? -12
        : designation === 'Mining Outpost'
        ? 6
        : -4) *
        scale +
        (rng() - 0.45) * 25
    ),
    food: roundFlow(
      (designation === 'Agri-World'
        ? 28
        : designation === 'Colony' && hasLiquid
        ? 6
        : -9) *
        scale *
        (phenId === 'synthetic' || phenId === 'lithoid' ? 0.15 : 1.0) +
        (rng() - 0.45) * 22
    ),
    consumerGoods: roundFlow(
      (designation === 'Capital'
        ? 14
        : designation === 'Industrial Hub'
        ? 8
        : designation === 'Colony'
        ? 4
        : -5) *
        scale +
        (rng() - 0.45) * 18
    ),
    exotics: roundFlow(
      (isMolten || isNoSurface || isIcy || hasBiosphere || hasRings ? 6 : 2) *
        (scale * 0.35) +
        rng() * 14
    ),
    exoticLabel,
  };

  // Primary exports
  const exportsList: string[] = [];
  if (designation === 'Capital') exportsList.push('Imperial Bonds', 'High-Tech Avionics', 'Cultural Media');
  else if (designation === 'Military Station') exportsList.push('Naval Patrol Escorts', 'Tactical Sensor Sweeps', 'Orbital Defense Munitions');
  else if (designation === 'Mining Outpost') exportsList.push(isIcy ? 'Water Ice & Propellant' : 'Raw Silicate Ore', 'Refined Heavy Metals', exoticLabel);
  else if (designation === 'Industrial Hub') exportsList.push('Starship Hull Alloys', 'Fusion Reactors', 'Heavy Machinery');
  else if (designation === 'Research Station') exportsList.push('Sensor Telemetry', 'Licensed Patents', exoticLabel);
  else if (designation === 'Agri-World') exportsList.push(hasBiosphere ? 'Exo-Produce & Grain' : 'Hydroponic Nutrients', 'Bio-Polymers', 'Purified Water');
  else exportsList.push(hasLiquid ? 'Marine Goods & Organics' : 'Survey Data', 'Light Manufacturing', exoticLabel);

  if (isMilitarist && designation === 'Industrial Hub') {
    exportsList[2] = 'Naval Ordnance';
  }

  return {
    stationName,
    stationArchetype,
    hostName,
    hostClass: bodyClass,
    isMoon,
    designation,
    empire,
    colonyAgeYears,
    population: {
      total: totalPop,
      totalFormatted: formatColonyPop(totalPop),
      orbitalCrew,
      orbitalCrewFormatted: formatColonyPop(orbitalCrew),
      growthRatePct,
      urbanizationPct,
      habitabilityPct,
      habitatMode,
      stabilityPct,
      moralePct,
    },
    tech: {
      tier,
      tierRoman,
      techLevel,
      kardashevIndex,
      physicsRp,
      engineeringRp,
      societyRp,
      totalRp,
      automationPct,
      breakthroughs,
    },
    economy: {
      gdpBillions,
      gdpFormatted,
      gdpPerCapitaCr,
      netBalanceBillions,
      netBalanceFormatted,
      infrastructureClass,
      infrastructureScore,
      flows,
      primaryExports: exportsList.slice(0, 3),
    },
  };
}
