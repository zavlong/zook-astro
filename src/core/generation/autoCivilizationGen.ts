/**
 * Zook Astro — Deterministic Procedural Civilization Auto-Generator
 *
 * Pure generation module: ZERO React, ZERO Three.js, ZERO DOM dependencies.
 * Automatically seeds sovereign civilizations on ~25% of star systems harboring
 * multicellular life (planets or moons), complete with ecologically matched
 * phenotypes, local outposts, and organic conflict-free hyperlane expansion.
 */

import type { SectorHexSystem, SectorHyperlane } from '../data/sectorData';
import {
  ALIEN_PHENOTYPES,
  EMPIRE_COLOR_PALETTE,
  EMPIRE_ETHICS,
  EMPIRE_GOVERNMENTS,
  type AlienPhenotype,
  type AlienPhenotypeId,
  type ColonyDesignation,
  type EmpireEthic,
  type EmpireGovernmentType,
  type SectorEmpire,
} from '../data/empireData';
import { makeMoonKey, makePlanetKey } from './empireGen';
import { hasMulticellularBiosphere, hasTerrestrialBiosphere } from './sectorFilters';

export const AUTO_CIV_TERRESTRIAL_SPAWN_CHANCE = 0.50;
export const AUTO_CIV_OCEAN_SPAWN_CHANCE = 0.10;
export const AUTO_CIV_SPAWN_CHANCE = AUTO_CIV_TERRESTRIAL_SPAWN_CHANCE;

function fnv1a32(str: string): number {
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

const SPECIES_PREFIXES = [
  'Val', 'Keld', 'Thol', 'Zenn', 'Vekt', 'Silic', 'Aethel', 'Kyron', 'Kryll', 'Drax',
  'Orix', 'Zeph', 'Vor', 'Sol', 'Xel', 'Naut', 'Mor', 'Astr', 'Chron', 'Pyth',
  'Illyr', 'Zor', 'Gorg', 'Vand', 'Phaer', 'Nyx', 'Cael', 'Myr', 'Lyra', 'Scyth',
];

const SPECIES_SUFFIXES = [
  'ari', 'ani', 'ian', 'or', 'ex', 'oid', 'ids', 'un', 'ath', 'ok',
  'ir', 'prime', 'kor', 'eth', 'on', 'ark', 'ix', 'us', 'ara', 'ite',
];

const GOV_TYPES = [
  'Dominion', 'Directorate', 'Hegemony', 'Ascendancy', 'Collective', 'Commonwealth',
  'Concordat', 'Sovereignty', 'Republic', 'Empire', 'Star League', 'Hivemind',
  'Synod', 'Coalition', 'Federation', 'Compact', 'Union', 'Mandate',
];

function generateSeededEmpireName(phenotypeId: AlienPhenotypeId, rand: () => number): string {
  const prefix = SPECIES_PREFIXES[Math.floor(rand() * SPECIES_PREFIXES.length)];
  const suffix = SPECIES_SUFFIXES[Math.floor(rand() * SPECIES_SUFFIXES.length)];
  const species = `${prefix}${suffix}`;

  let gov = GOV_TYPES[Math.floor(rand() * GOV_TYPES.length)];
  if (phenotypeId === 'arthropoid' && rand() < 0.4) gov = 'Hivemind';
  if (phenotypeId === 'synthetic' && rand() < 0.4) gov = 'Nexus Matrix';
  if (phenotypeId === 'fungoid' && rand() < 0.3) gov = 'Spore Colony';
  if (phenotypeId === 'energy' && rand() < 0.3) gov = 'Convergence';

  const pick = rand();
  if (pick < 0.25) return `${species} ${gov}`;
  if (pick < 0.5) return `United ${species} ${gov}`;
  if (pick < 0.75) return `Grand ${gov} of ${species}`;
  return `${species} Star ${gov}`;
}

function generateSeededEthicsAndGov(
  phenotypeId: AlienPhenotypeId,
  rand: () => number
): { ethics: EmpireEthic[]; government: EmpireGovernmentType } {
  if (phenotypeId === 'synthetic' && rand() < 0.5) {
    return {
      ethics: [EMPIRE_ETHICS.gestalt],
      government: EMPIRE_GOVERNMENTS.hivemind,
    };
  }
  if ((phenotypeId === 'arthropoid' || phenotypeId === 'fungoid') && rand() < 0.42) {
    return {
      ethics: [EMPIRE_ETHICS.gestalt],
      government: EMPIRE_GOVERNMENTS.hivemind,
    };
  }

  const pool = [
    EMPIRE_ETHICS.militarist,
    EMPIRE_ETHICS.pacifist,
    EMPIRE_ETHICS.authoritarian,
    EMPIRE_ETHICS.egalitarian,
    EMPIRE_ETHICS.materialist,
    EMPIRE_ETHICS.spiritualist,
    EMPIRE_ETHICS.xenophile,
    EMPIRE_ETHICS.xenophobe,
  ];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  const chosen: EmpireEthic[] = [];
  for (const eth of pool) {
    if (!chosen.some((e) => e.oppositeId === eth.id || eth.oppositeId === e.id)) {
      chosen.push(eth);
      if (chosen.length >= 3) break;
    }
  }

  let gov = EMPIRE_GOVERNMENTS.democracy;
  if (chosen.some((e) => e.id === 'materialist')) {
    gov = rand() < 0.6 ? EMPIRE_GOVERNMENTS.technocracy : EMPIRE_GOVERNMENTS.oligarchy;
  } else if (chosen.some((e) => e.id === 'spiritualist')) {
    gov = EMPIRE_GOVERNMENTS.theocracy;
  } else if (chosen.some((e) => e.id === 'authoritarian')) {
    gov = rand() < 0.6 ? EMPIRE_GOVERNMENTS.autocracy : EMPIRE_GOVERNMENTS.feudal;
  } else if (chosen.some((e) => e.id === 'militarist')) {
    gov = rand() < 0.5 ? EMPIRE_GOVERNMENTS.feudal : EMPIRE_GOVERNMENTS.autocracy;
  } else if (chosen.some((e) => e.id === 'egalitarian')) {
    gov = EMPIRE_GOVERNMENTS.democracy;
  } else {
    const fallback = [EMPIRE_GOVERNMENTS.democracy, EMPIRE_GOVERNMENTS.oligarchy, EMPIRE_GOVERNMENTS.autocracy];
    gov = fallback[Math.floor(rand() * fallback.length)];
  }
  return { ethics: chosen, government: gov };
}

interface HomeworldCandidate {
  planetKey: string;
  isMoon: boolean;
  isTerrestrial: boolean;
  bodyClass: string;
  oceanCoverage: number;
  tempK: number;
  isAmmonia: boolean;
  isIcy: boolean;
}

function findBestMulticellularWorld(system: SectorHexSystem): HomeworldCandidate | null {
  const zones = system.sysResult?.zones;
  if (!zones || zones.length === 0) return null;

  let best: HomeworldCandidate | null = null;
  let bestPriority = -1;

  for (let zi = 0; zi < zones.length; zi++) {
    const z = zones[zi];
    for (let bi = 0; bi < z.bodies.length; bi++) {
      const b = z.bodies[bi];
      if (b.kind !== 'planet') continue;

      if (hasMulticellularBiosphere(b.hydrosphere)) {
        const cls = (b.planetClass || '').toLowerCase();
        const solv = (b.hydrosphere?.solvent || '').toLowerCase();
        const isTerrestrial = hasTerrestrialBiosphere(b.planetClass, b.hydrosphere, {
          rockFrac: b.rockFrac,
          iceFrac: b.iceFrac,
          surfaceTempK: b.surfaceTempK,
        });
        const priority = isTerrestrial ? 4 : 2;
        if (priority > bestPriority) {
          bestPriority = priority;
          best = {
            planetKey: makePlanetKey(system.id, `z${zi}_p${bi + 1}`),
            isMoon: false,
            isTerrestrial,
            bodyClass: cls,
            oceanCoverage: b.hydrosphere?.coveragePct ?? 0,
            tempK: b.surfaceTempK ?? b.T_eq ?? 288,
            isAmmonia: solv.includes('nh3') || solv.includes('ammonia') || cls.includes('ammonia'),
            isIcy: cls.includes('ice') || cls.includes('cryo') || (b.surfaceTempK ?? 288) < 225,
          };
          if (bestPriority === 4) return best;
        }
      }

      if (Array.isArray(b.moons)) {
        for (let mi = 0; mi < b.moons.length; mi++) {
          const m = b.moons[mi];
          if (!hasMulticellularBiosphere(m.hydrosphere)) continue;
          const cls = (m.moonClass || '').toLowerCase();
          const solv = (m.hydrosphere?.solvent || '').toLowerCase();
          const isTerrestrial = hasTerrestrialBiosphere(m.moonClass, m.hydrosphere, {
            rockFrac: m.rockFrac,
            iceFrac: m.iceFrac,
            surfaceTempK: m.surfaceTempK,
          });
          const priority = isTerrestrial ? 3 : 1;
          if (priority > bestPriority) {
            bestPriority = priority;
            best = {
              planetKey: makeMoonKey(system.id, zi, bi, mi),
              isMoon: true,
              isTerrestrial,
              bodyClass: cls,
              oceanCoverage: m.hydrosphere?.coveragePct ?? 0,
              tempK: m.surfaceTempK ?? 260,
              isAmmonia: solv.includes('nh3') || solv.includes('ammonia') || cls.includes('ammonia'),
              isIcy: cls.includes('ice') || cls.includes('cryo') || (m.surfaceTempK ?? 260) < 225,
            };
          }
        }
      }
    }
  }

  return best;
}

function pickEcologyMatchedPhenotype(
  world: HomeworldCandidate,
  rand: () => number
): AlienPhenotype {
  // Small chance of post-biological or exotic energy civilization
  const rare = rand();
  if (rare < 0.045) return ALIEN_PHENOTYPES.synthetic;
  if (rare < 0.08) return ALIEN_PHENOTYPES.energy;

  let pool: AlienPhenotypeId[];
  if (!world.isTerrestrial) {
    pool = ['aquatic', 'molluscoid'];
  } else if (world.isAmmonia || world.isIcy) {
    pool = ['lithoid', 'fungoid', 'arthropoid'];
  } else if (world.tempK > 325 || world.bodyClass.includes('desert') || world.bodyClass.includes('arid')) {
    pool = ['reptilian', 'arthropoid', 'lithoid'];
  } else {
    pool = ['humanoid', 'avian', 'reptilian', 'plantoid', 'arthropoid', 'fungoid'];
  }
  const pickedId = pool[Math.floor(rand() * pool.length)] || 'humanoid';
  return ALIEN_PHENOTYPES[pickedId] || ALIEN_PHENOTYPES.humanoid;
}

function chooseColonyForSystem(
  system: SectorHexSystem,
  excludeKeys: Set<string>,
  isLocalSibling: boolean,
  rand: () => number,
  militaryBias = 0.22
): { key: string; designation: ColonyDesignation } | null {
  const zones = system.sysResult?.zones;
  if (!zones || zones.length === 0) return null;

  const candidates: Array<{ key: string; designation: ColonyDesignation; priority: number }> = [];
  for (let zi = 0; zi < zones.length; zi++) {
    const z = zones[zi];
    for (let bi = 0; bi < z.bodies.length; bi++) {
      const b = z.bodies[bi];
      if (b.kind !== 'planet') continue;
      const pKey = makePlanetKey(system.id, `z${zi}_p${bi + 1}`);
      if (!excludeKeys.has(pKey)) {
        const cls = (b.planetClass || '').toLowerCase();
        const isHab =
          hasMulticellularBiosphere(b.hydrosphere) ||
          Boolean(b.hydrosphere?.biosphere) ||
          cls.includes('habitable') ||
          cls.includes('ocean');
        const isGiant =
          b.gasFrac >= 0.015 || cls.includes('gas giant') || cls.includes('ice giant');
        let designation: ColonyDesignation;
        let priority: number;
        if (isHab) {
          designation = isLocalSibling ? 'Agri-World' : rand() < 0.38 ? 'Agri-World' : 'Colony';
          priority = 4;
        } else if (isGiant) {
          designation = rand() < militaryBias * 0.9 ? 'Military Station' : 'Research Station';
          priority = 2;
        } else if (cls.includes('lava') || cls.includes('metal') || cls.includes('coreless') || (b.rockFrac ?? 0) > 0.65) {
          const r = rand();
          designation =
            r < militaryBias * 0.85
              ? 'Military Station'
              : r < 0.62 && !isLocalSibling
              ? 'Industrial Hub'
              : 'Mining Outpost';
          priority = 3;
        } else {
          const r = rand();
          designation =
            r < militaryBias
              ? 'Military Station'
              : isLocalSibling
              ? 'Mining Outpost'
              : r < 0.65
              ? 'Mining Outpost'
              : 'Research Station';
          priority = 1;
        }
        candidates.push({ key: pKey, designation, priority });
      }
      if (Array.isArray(b.moons)) {
        for (let mi = 0; mi < b.moons.length; mi++) {
          const m = b.moons[mi];
          const mKey = makeMoonKey(system.id, zi, bi, mi);
          if (excludeKeys.has(mKey)) continue;
          const mCls = (m.moonClass || '').toLowerCase();
          const isHabMoon = Boolean(m.hydrosphere?.biosphere) || mCls.includes('habitable');
          const rM = rand();
          candidates.push({
            key: mKey,
            designation: isHabMoon
              ? 'Agri-World'
              : rM < militaryBias
              ? 'Military Station'
              : rM < 0.68
              ? 'Mining Outpost'
              : 'Research Station',
            priority: isHabMoon ? 3 : 1,
          });
        }
      }
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.priority - a.priority);
  const topPool = candidates.slice(0, Math.min(candidates.length, 3));
  const picked = topPool[Math.floor(rand() * topPool.length)];
  return { key: picked.key, designation: picked.designation };
}

/**
 * Deterministically auto-generates sovereign civilizations on ~50% of systems
 * harboring multicellular terrestrial life and ~10% of systems with only
 * multicellular ocean/pelagic life, then expands a subset organically along
 * non-wormhole hyperlanes without overlapping claims.
 */
export function autoGenerateCivilizationsForSector(
  systems: SectorHexSystem[],
  hyperlanes: SectorHyperlane[],
  sectorSeed: number,
  terrestrialSpawnChance: number = AUTO_CIV_TERRESTRIAL_SPAWN_CHANCE,
  oceanSpawnChance: number = AUTO_CIV_OCEAN_SPAWN_CHANCE
): SectorEmpire[] {
  if (!systems || systems.length === 0) return [];

  const empires: SectorEmpire[] = [];
  const claimedSystems = new Set<string>();
  const targetSizes: number[] = [];
  const frontiers: string[][] = [];
  const systemById = new Map<string, SectorHexSystem>();

  for (let i = 0; i < systems.length; i++) {
    systemById.set(systems[i].id, systems[i]);
  }

  // Phase 1: Homeworld seeding (50% multicellular terrestrial, 10% multicellular ocean)
  let colorCursor = fnv1a32(`${sectorSeed}::civ_colors`) % EMPIRE_COLOR_PALETTE.length;
  for (let i = 0; i < systems.length; i++) {
    const sys = systems[i];
    if (sys.mass > 999999) continue; // Never seed civilizations on SMBHs
    const world = findBestMulticellularWorld(sys);
    if (!world) continue;

    const sysRand = mulberry32(fnv1a32(`${sectorSeed}::civ::${sys.id}`));
    const chance = world.isTerrestrial ? terrestrialSpawnChance : oceanSpawnChance;
    if (sysRand() >= chance) continue;

    const phenotype = pickEcologyMatchedPhenotype(world, sysRand);
    const { ethics, government } = generateSeededEthicsAndGov(phenotype.id, sysRand);
    const name = generateSeededEmpireName(phenotype.id, sysRand);
    const color = EMPIRE_COLOR_PALETTE[colorCursor % EMPIRE_COLOR_PALETTE.length].hex;
    colorCursor = (colorCursor + 3) % EMPIRE_COLOR_PALETTE.length;

    const claimedKeys = [world.planetKey];
    const designations: Record<string, ColonyDesignation> = {
      [world.planetKey]: 'Capital',
    };
    const usedKeys = new Set<string>(claimedKeys);

    // Seed 0–2 deterministic local sibling outposts inside the home system
    const localMilBias =
      ethics.some((e) => e.id === 'militarist' || e.id === 'xenophobe') ||
      government.id === 'hivemind'
        ? 0.42
        : 0.22;
    const siblingCount = sysRand() < 0.35 ? 0 : sysRand() < 0.78 ? 1 : 2;
    for (let s = 0; s < siblingCount; s++) {
      const sib = chooseColonyForSystem(sys, usedKeys, true, sysRand, localMilBias);
      if (!sib) break;
      usedKeys.add(sib.key);
      claimedKeys.push(sib.key);
      designations[sib.key] = sib.designation;
    }

    const empId = `civ-${fnv1a32(`${sectorSeed}:${sys.id}`).toString(36)}`;
    empires.push({
      id: empId,
      name,
      color,
      phenotype,
      government,
      ethics,
      homeworldSystemId: sys.id,
      homeworldName: sys.name,
      homeworldCoord: sys.coord,
      homeworldPlanetKey: world.planetKey,
      claimedSystemIds: [sys.id],
      claimedPlanetKeys: claimedKeys,
      planetDesignations: designations,
      createdAt: 1700000000000 + i,
    });
    claimedSystems.add(sys.id);

    // ~50% stay 1-system star-nations, ~35% expand 2–4 systems, ~15% expand 5–7 systems
    const sizeRoll = sysRand();
    const target =
      sizeRoll < 0.50
        ? 1
        : sizeRoll < 0.85
        ? 2 + Math.floor(sysRand() * 3)
        : 5 + Math.floor(sysRand() * 3);
    targetSizes.push(target);
    frontiers.push([sys.id]);
  }

  if (empires.length === 0 || !hyperlanes || hyperlanes.length === 0) {
    return empires;
  }

  // Phase 2: Conflict-free round-robin hyperlane expansion
  const adj = new Map<string, string[]>();
  for (let i = 0; i < hyperlanes.length; i++) {
    const lane = hyperlanes[i];
    if (lane.isWormhole) continue;
    if (!systemById.has(lane.sourceId) || !systemById.has(lane.targetId)) continue;
    let aList = adj.get(lane.sourceId);
    if (!aList) {
      aList = [];
      adj.set(lane.sourceId, aList);
    }
    aList.push(lane.targetId);
    let bList = adj.get(lane.targetId);
    if (!bList) {
      bList = [];
      adj.set(lane.targetId, bList);
    }
    bList.push(lane.sourceId);
  }

  const expandRand = mulberry32(fnv1a32(`${sectorSeed}::civ_expand`));
  let progressed = true;
  let round = 0;
  while (progressed && round < 8) {
    progressed = false;
    round++;
    for (let eIdx = 0; eIdx < empires.length; eIdx++) {
      const emp = empires[eIdx];
      if (emp.claimedSystemIds.length >= targetSizes[eIdx]) continue;
      const frontier = frontiers[eIdx];
      let claimedOne = false;
      while (frontier.length > 0 && !claimedOne) {
        const currentId = frontier[0];
        const neighbors = adj.get(currentId) || [];
        const open = neighbors.filter(
          (nid) => !claimedSystems.has(nid) && (systemById.get(nid)?.mass ?? 0) <= 999999
        );
        if (open.length === 0) {
          frontier.shift();
          continue;
        }
        const nextId = open[Math.floor(expandRand() * open.length)];
        const nextSys = systemById.get(nextId)!;
        claimedSystems.add(nextId);
        emp.claimedSystemIds.push(nextId);
        frontier.push(nextId);

        const empMilBias =
          emp.ethics.some((e) => e.id === 'militarist' || e.id === 'xenophobe') ||
          emp.government.id === 'hivemind'
            ? 0.38
            : 0.22;
        const col = chooseColonyForSystem(
          nextSys,
          new Set(emp.claimedPlanetKeys),
          false,
          expandRand,
          empMilBias
        );
        if (col) {
          emp.claimedPlanetKeys.push(col.key);
          emp.planetDesignations = emp.planetDesignations || {};
          emp.planetDesignations[col.key] = col.designation;
        }
        claimedOne = true;
        progressed = true;
      }
    }
  }

  return empires;
}
