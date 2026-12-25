// ============================================================================
// EMPIRE GENERATION & PHENOTYPE DEFINITIONS FOR SECTOR HEX
// ============================================================================

import { SectorHexSystem } from './sectorHex';

import {
  ALIEN_PHENOTYPES,
  EMPIRE_COLOR_PALETTE,
  EMPIRE_ETHICS,
  EMPIRE_GOVERNMENTS,
  ETHICS_LIST,
  GOVERNMENT_LIST,
  PHENOTYPE_LIST,
} from '../data/empireData';
import type {
  AlienPhenotype,
  AlienPhenotypeId,
  ColonyDesignation,
  EmpireEthic,
  EmpireEthicId,
  EmpireGovernmentType,
  EmpireGovernmentTypeId,
  SectorEmpire,
} from '../data/empireData';
export {
  ALIEN_PHENOTYPES,
  EMPIRE_COLOR_PALETTE,
  EMPIRE_ETHICS,
  EMPIRE_GOVERNMENTS,
  ETHICS_LIST,
  GOVERNMENT_LIST,
  PHENOTYPE_LIST,
};
export type {
  AlienPhenotype,
  AlienPhenotypeId,
  ColonyDesignation,
  EmpireEthic,
  EmpireEthicId,
  EmpireGovernmentType,
  EmpireGovernmentTypeId,
  SectorEmpire,
};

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

export function generateRandomEmpireName(phenotypeId?: AlienPhenotypeId): string {
  const prefix = SPECIES_PREFIXES[Math.floor(Math.random() * SPECIES_PREFIXES.length)];
  const suffix = SPECIES_SUFFIXES[Math.floor(Math.random() * SPECIES_SUFFIXES.length)];
  const species = `${prefix}${suffix}`;
  
  let gov = GOV_TYPES[Math.floor(Math.random() * GOV_TYPES.length)];
  if (phenotypeId === 'arthropoid' && Math.random() < 0.4) gov = 'Hivemind';
  if (phenotypeId === 'synthetic' && Math.random() < 0.4) gov = 'Nexus Matrix';
  if (phenotypeId === 'fungoid' && Math.random() < 0.3) gov = 'Spore Colony';
  if (phenotypeId === 'energy' && Math.random() < 0.3) gov = 'Convergence';
  
  const formats = [
    `${species} ${gov}`,
    `United ${species} ${gov}`,
    `Grand ${gov} of ${species}`,
    `${species} Star ${gov}`,
  ];
  return formats[Math.floor(Math.random() * formats.length)];
}

export function generateRandomEthicsAndGov(phenotypeId: AlienPhenotypeId): {
  ethics: EmpireEthic[];
  government: EmpireGovernmentType;
} {
  if (phenotypeId === 'synthetic' && Math.random() < 0.5) {
    return {
      ethics: [EMPIRE_ETHICS.gestalt],
      government: EMPIRE_GOVERNMENTS.hivemind,
    };
  }
  if ((phenotypeId === 'arthropoid' || phenotypeId === 'fungoid') && Math.random() < 0.45) {
    return {
      ethics: [EMPIRE_ETHICS.gestalt],
      government: EMPIRE_GOVERNMENTS.hivemind,
    };
  }

  // Pick 2-3 compatible ethics from regular ethics
  const nonGestalt = [
    EMPIRE_ETHICS.militarist,
    EMPIRE_ETHICS.pacifist,
    EMPIRE_ETHICS.authoritarian,
    EMPIRE_ETHICS.egalitarian,
    EMPIRE_ETHICS.materialist,
    EMPIRE_ETHICS.spiritualist,
    EMPIRE_ETHICS.xenophile,
    EMPIRE_ETHICS.xenophobe,
  ];

  const shuffled = [...nonGestalt].sort(() => Math.random() - 0.5);
  const chosenEthics: EmpireEthic[] = [];

  for (const ethic of shuffled) {
    const hasOpposite = chosenEthics.some((e) => e.oppositeId === ethic.id || ethic.oppositeId === e.id);
    if (!hasOpposite) {
      chosenEthics.push(ethic);
      if (chosenEthics.length >= 3) break;
    }
  }

  // Select matching government based on ethics
  let gov = EMPIRE_GOVERNMENTS.democracy;
  if (chosenEthics.some((e) => e.id === 'materialist')) {
    gov = Math.random() < 0.6 ? EMPIRE_GOVERNMENTS.technocracy : EMPIRE_GOVERNMENTS.oligarchy;
  } else if (chosenEthics.some((e) => e.id === 'spiritualist')) {
    gov = EMPIRE_GOVERNMENTS.theocracy;
  } else if (chosenEthics.some((e) => e.id === 'authoritarian')) {
    gov = Math.random() < 0.6 ? EMPIRE_GOVERNMENTS.autocracy : EMPIRE_GOVERNMENTS.feudal;
  } else if (chosenEthics.some((e) => e.id === 'militarist')) {
    gov = Math.random() < 0.5 ? EMPIRE_GOVERNMENTS.feudal : EMPIRE_GOVERNMENTS.autocracy;
  } else if (chosenEthics.some((e) => e.id === 'egalitarian')) {
    gov = EMPIRE_GOVERNMENTS.democracy;
  } else {
    const govs = [EMPIRE_GOVERNMENTS.democracy, EMPIRE_GOVERNMENTS.oligarchy, EMPIRE_GOVERNMENTS.autocracy];
    gov = govs[Math.floor(Math.random() * govs.length)];
  }

  return { ethics: chosenEthics, government: gov };
}

export function makePlanetKey(systemId: string, planetRole: string): string {
  return `${systemId}_${planetRole}`;
}

export function makeMoonKey(
  systemId: string,
  zoneIdx: number,
  bodyIdx: number,
  moonIdx: number
): string {
  return makePlanetKey(systemId, `z${zoneIdx}_p${bodyIdx + 1}_m${moonIdx + 1}`);
}

export function parsePlanetKey(planetKey: string): {
  systemId: string;
  planetRole: string;
  label: string;
} {
  const firstUnderscore = planetKey.indexOf('_');
  if (firstUnderscore === -1) {
    return { systemId: planetKey, planetRole: '', label: 'Planet' };
  }
  const systemId = planetKey.substring(0, firstUnderscore);
  const planetRole = planetKey.substring(firstUnderscore + 1);

  // Check if planetRole matches z{zoneIdx}_p{planetNum}_m{moonNum}
  const matchMoon = planetRole.match(/^z(\d+)_p(\d+)_m(\d+)$/i);
  if (matchMoon) {
    const zIdx = parseInt(matchMoon[1], 10);
    const pNum = parseInt(matchMoon[2], 10);
    const mNum = parseInt(matchMoon[3], 10);
    const starLetter = String.fromCharCode(65 + zIdx);
    const label = `Star ${starLetter} · Planet ${pNum} · Moon ${mNum}`;
    return { systemId, planetRole, label };
  }

  // Check if planetRole matches z{zoneIdx}_p{planetNum}
  const matchZone = planetRole.match(/^z(\d+)_p(\d+)$/i);
  if (matchZone) {
    const zIdx = parseInt(matchZone[1], 10);
    const pNum = parseInt(matchZone[2], 10);
    const starLetter = String.fromCharCode(65 + zIdx);
    const label = `Star ${starLetter} · Planet ${pNum}`;
    return { systemId, planetRole, label };
  }

  const matchSimple = planetRole.match(/^p(\d+)$/i);
  if (matchSimple) {
    return { systemId, planetRole, label: `Planet ${matchSimple[1]}` };
  }

  // Fallback for role strings like 'terrestrial'
  const cleanRole = planetRole.replace(/[-_]/g, ' ').trim();
  const label = cleanRole ? `${cleanRole.charAt(0).toUpperCase() + cleanRole.slice(1)} World` : 'Planet';
  return { systemId, planetRole, label };
}

export function generateRandomEmpire(
  homeworldSystem: SectorHexSystem,
  usedColors: string[] = []
): SectorEmpire {
  const phenotypes = PHENOTYPE_LIST;
  const phenotype = phenotypes[Math.floor(Math.random() * phenotypes.length)];
  
  // Pick unused color if possible
  const availableColors = EMPIRE_COLOR_PALETTE.filter((c) => !usedColors.includes(c.hex));
  const chosenColor = availableColors.length > 0
    ? availableColors[Math.floor(Math.random() * availableColors.length)].hex
    : EMPIRE_COLOR_PALETTE[Math.floor(Math.random() * EMPIRE_COLOR_PALETTE.length)].hex;

  const name = generateRandomEmpireName(phenotype.id);
  const id = `emp-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
  const { ethics, government } = generateRandomEthicsAndGov(phenotype.id);

  // Automatically find prime planet in homeworld system if available
  let homeworldPlanetKey: string | undefined = undefined;
  if (homeworldSystem.sysResult && homeworldSystem.sysResult.zones) {
    // 1. First look for candidate habitable / ammonia / active biosphere world
    for (let zIdx = 0; zIdx < homeworldSystem.sysResult.zones.length; zIdx++) {
      const z = homeworldSystem.sysResult.zones[zIdx];
      for (let bIdx = 0; bIdx < z.bodies.length; bIdx++) {
        const b = z.bodies[bIdx];
        if (b.kind === 'planet') {
          const isPrime =
            b.planetClass.includes('Habitable') ||
            b.planetClass.includes('Ammonia') ||
            b.planetClass.includes('Cryo-Ammonia') ||
            b.hydrosphere?.solvent === 'NH3-H2O' ||
            Boolean(b.hydrosphere?.biosphere) ||
            (b.surfaceTempK >= 255 && b.surfaceTempK <= 335 && b.hydrosphere && (b.hydrosphere.coveragePct || 0) > 5);

          if (isPrime) {
            homeworldPlanetKey = makePlanetKey(homeworldSystem.id, `z${zIdx}_p${bIdx + 1}`);
            break;
          }
        }
      }
      if (homeworldPlanetKey) break;
    }

    // 2. Next look for candidate habitable / ammonia / active biosphere moons
    if (!homeworldPlanetKey) {
      for (let zIdx = 0; zIdx < homeworldSystem.sysResult.zones.length; zIdx++) {
        const z = homeworldSystem.sysResult.zones[zIdx];
        for (let bIdx = 0; bIdx < z.bodies.length; bIdx++) {
          const b = z.bodies[bIdx];
          if (b.kind === 'planet' && Array.isArray(b.moons)) {
            for (let mIdx = 0; mIdx < b.moons.length; mIdx++) {
              const m = b.moons[mIdx];
              const isPrimeMoon =
                m.moonClass.includes('Habitable') ||
                m.moonClass.includes('Ammonia') ||
                m.moonClass.includes('Cryo-Ammonia') ||
                m.hydrosphere?.solvent === 'NH3-H2O' ||
                Boolean(m.hydrosphere?.biosphere) ||
                (m.surfaceTempK >= 255 &&
                  m.surfaceTempK <= 335 &&
                  m.hydrosphere &&
                  (m.hydrosphere.coveragePct || 0) > 5);
              if (isPrimeMoon) {
                homeworldPlanetKey = makeMoonKey(homeworldSystem.id, zIdx, bIdx, mIdx);
                break;
              }
            }
          }
          if (homeworldPlanetKey) break;
        }
        if (homeworldPlanetKey) break;
      }
    }

    // 3. Fallback to first planet in zone 0 if no candidate world found
    if (!homeworldPlanetKey) {
      for (let zIdx = 0; zIdx < homeworldSystem.sysResult.zones.length; zIdx++) {
        const z = homeworldSystem.sysResult.zones[zIdx];
        for (let bIdx = 0; bIdx < z.bodies.length; bIdx++) {
          const b = z.bodies[bIdx];
          if (b.kind === 'planet') {
            homeworldPlanetKey = makePlanetKey(homeworldSystem.id, `z${zIdx}_p${bIdx + 1}`);
            break;
          }
        }
        if (homeworldPlanetKey) break;
      }
    }
  }

  const claimedPlanetKeys = homeworldPlanetKey ? [homeworldPlanetKey] : [];
  const planetDesignations: Record<string, ColonyDesignation> = {};
  if (homeworldPlanetKey) {
    planetDesignations[homeworldPlanetKey] = 'Capital';
  }

  return {
    id,
    name,
    color: chosenColor,
    phenotype,
    government,
    ethics,
    homeworldSystemId: homeworldSystem.id,
    homeworldName: homeworldSystem.name,
    homeworldCoord: homeworldSystem.coord,
    homeworldPlanetKey,
    claimedSystemIds: [homeworldSystem.id],
    claimedPlanetKeys,
    planetDesignations,
    createdAt: Date.now(),
  };
}

// ============================================================================
// PERSISTENT STORAGE FOR SECTOR EMPIRES
// ============================================================================

export const STORAGE_KEY_EMPIRES = 'zook_astro_sector_empires_v1';
export const STORAGE_KEY_LAST_CONFIG = 'zook_astro_last_sector_config';
export const CURRENT_AUTO_SEED_VERSION = 2;

export interface SectorEmpireStore {
  version: 1;
  sectors: Record<string, SectorEmpire[]>;
  lastActiveEmpireBySector: Record<string, string>;
  autoSeededSectors?: Record<string, boolean>;
  autoSeededVersion?: Record<string, number>;
}

export function getSectorStorageKey(seed: number, columns?: number, rows?: number): string {
  if (columns && rows) {
    return `seed_${seed}_${columns}x${rows}`;
  }
  return `seed_${seed}`;
}

export function loadEmpireStore(): SectorEmpireStore {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return {
        version: 1,
        sectors: {},
        lastActiveEmpireBySector: {},
        autoSeededSectors: {},
        autoSeededVersion: {},
      };
    }
    const raw = localStorage.getItem(STORAGE_KEY_EMPIRES);
    if (!raw) {
      return {
        version: 1,
        sectors: {},
        lastActiveEmpireBySector: {},
        autoSeededSectors: {},
        autoSeededVersion: {},
      };
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return {
        version: 1,
        sectors: parsed.sectors || {},
        lastActiveEmpireBySector: parsed.lastActiveEmpireBySector || {},
        autoSeededSectors: parsed.autoSeededSectors || {},
        autoSeededVersion: parsed.autoSeededVersion || {},
      };
    }
  } catch (err) {
    console.warn('Failed to load empire store from localStorage:', err);
  }
  return {
    version: 1,
    sectors: {},
    lastActiveEmpireBySector: {},
    autoSeededSectors: {},
    autoSeededVersion: {},
  };
}

export function saveEmpireStore(store: SectorEmpireStore): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    localStorage.setItem(STORAGE_KEY_EMPIRES, JSON.stringify(store));
  } catch (err) {
    console.warn('Failed to save empire store to localStorage:', err);
  }
}

export function loadEmpiresForSector(
  seed: number,
  columns?: number,
  rows?: number
): { empires: SectorEmpire[]; activeEmpireId: string | null; hasAutoSeeded: boolean } {
  const store = loadEmpireStore();
  const keySpecific = getSectorStorageKey(seed, columns, rows);
  const keyGeneric = getSectorStorageKey(seed);

  const empires = store.sectors[keySpecific] || store.sectors[keyGeneric] || [];
  const seedVer =
    store.autoSeededVersion?.[keySpecific] ??
    store.autoSeededVersion?.[keyGeneric] ??
    1;
  if (
    empires.length > 0 &&
    empires.every((e) => e.id.startsWith('civ-')) &&
    seedVer < CURRENT_AUTO_SEED_VERSION
  ) {
    return { empires: [], activeEmpireId: null, hasAutoSeeded: false };
  }
  const activeEmpireId =
    store.lastActiveEmpireBySector[keySpecific] ||
    store.lastActiveEmpireBySector[keyGeneric] ||
    (empires.length > 0 ? empires[0].id : null);
  const hasAutoSeeded =
    empires.length > 0 ||
    Boolean(
      (store.autoSeededSectors?.[keySpecific] || store.autoSeededSectors?.[keyGeneric]) &&
        seedVer >= CURRENT_AUTO_SEED_VERSION
    );

  return { empires, activeEmpireId, hasAutoSeeded };
}

export function saveEmpiresForSector(
  seed: number,
  empires: SectorEmpire[],
  activeEmpireId?: string | null,
  columns?: number,
  rows?: number,
  markAutoSeeded: boolean = false
): void {
  const store = loadEmpireStore();
  const keySpecific = getSectorStorageKey(seed, columns, rows);
  const keyGeneric = getSectorStorageKey(seed);

  store.sectors[keySpecific] = empires;
  store.sectors[keyGeneric] = empires;

  if (markAutoSeeded || empires.length > 0) {
    store.autoSeededSectors = store.autoSeededSectors || {};
    store.autoSeededSectors[keySpecific] = true;
    store.autoSeededSectors[keyGeneric] = true;
    store.autoSeededVersion = store.autoSeededVersion || {};
    store.autoSeededVersion[keySpecific] = CURRENT_AUTO_SEED_VERSION;
    store.autoSeededVersion[keyGeneric] = CURRENT_AUTO_SEED_VERSION;
  }

  if (activeEmpireId) {
    store.lastActiveEmpireBySector[keySpecific] = activeEmpireId;
    store.lastActiveEmpireBySector[keyGeneric] = activeEmpireId;
  } else if (empires.length > 0) {
    store.lastActiveEmpireBySector[keySpecific] = empires[0].id;
    store.lastActiveEmpireBySector[keyGeneric] = empires[0].id;
  } else {
    delete store.lastActiveEmpireBySector[keySpecific];
    delete store.lastActiveEmpireBySector[keyGeneric];
  }
  saveEmpireStore(store);
}

export function loadLastSectorConfig(): any | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = localStorage.getItem(STORAGE_KEY_LAST_CONFIG);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (err) {
    console.warn('Failed to load last sector config:', err);
  }
  return null;
}

export function saveLastSectorConfig(config: any): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    localStorage.setItem(STORAGE_KEY_LAST_CONFIG, JSON.stringify(config));
  } catch (err) {
    console.warn('Failed to save last sector config:', err);
  }
}

export function exportEmpiresToJSON(): string {
  const store = loadEmpireStore();
  return JSON.stringify(store, null, 2);
}

export function importEmpiresFromJSON(jsonString: string): boolean {
  try {
    const parsed = JSON.parse(jsonString);
    if (parsed && typeof parsed === 'object' && parsed.sectors) {
      saveEmpireStore({
        version: 1,
        sectors: parsed.sectors,
        lastActiveEmpireBySector: parsed.lastActiveEmpireBySector || {},
        autoSeededSectors: parsed.autoSeededSectors || {},
      });
      return true;
    }
  } catch (err) {
    console.error('Failed to parse imported empires JSON:', err);
  }
  return false;
}

export interface SystemColonySummary {
  empire: SectorEmpire;
  colonyCount: number;
  isCapital: boolean;
  designations: ColonyDesignation[];
}

export function buildSystemColonyMap(empires: SectorEmpire[]): Map<string, SystemColonySummary> {
  const map = new Map<string, SystemColonySummary>();

  for (const emp of empires) {
    const planetKeys = emp.claimedPlanetKeys || [];
    for (const planetKey of planetKeys) {
      const { systemId } = parsePlanetKey(planetKey);
      if (!systemId) continue;
      const designation: ColonyDesignation = emp.planetDesignations?.[planetKey] || 'Colony';
      const isCap = emp.homeworldSystemId === systemId || designation === 'Capital';
      const existing = map.get(systemId);
      if (existing) {
        existing.colonyCount += 1;
        existing.isCapital = existing.isCapital || isCap;
        if (!existing.designations.includes(designation)) {
          existing.designations.push(designation);
        }
      } else {
        map.set(systemId, {
          empire: emp,
          colonyCount: 1,
          isCapital: isCap,
          designations: [designation],
        });
      }
    }

    if (emp.homeworldSystemId) {
      const existing = map.get(emp.homeworldSystemId);
      if (existing) {
        existing.isCapital = true;
        existing.colonyCount = Math.max(1, existing.colonyCount);
        if (!existing.designations.includes('Capital')) {
          existing.designations.unshift('Capital');
        }
      } else {
        map.set(emp.homeworldSystemId, {
          empire: emp,
          colonyCount: 1,
          isCapital: true,
          designations: ['Capital'],
        });
      }
    }
  }

  return map;
}

export function claimPlanetForEmpire(
  seed: number,
  empireId: string,
  planetKey: string,
  designation: ColonyDesignation = 'Colony',
  columns?: number,
  rows?: number
): void {
  const store = loadEmpireStore();
  const keySpecific = getSectorStorageKey(seed, columns, rows);
  const keyGeneric = getSectorStorageKey(seed);
  const empires = store.sectors[keySpecific] || store.sectors[keyGeneric] || [];
  const { systemId } = parsePlanetKey(planetKey);

  const updated = empires.map((emp) => {
    if (emp.id === empireId) {
      const keys = Array.from(new Set([...(emp.claimedPlanetKeys || []), planetKey]));
      const designations = { ...(emp.planetDesignations || {}), [planetKey]: designation };
      const claimedSystemIds =
        systemId && !(emp.claimedSystemIds || []).includes(systemId)
          ? [...(emp.claimedSystemIds || []), systemId]
          : emp.claimedSystemIds || [];
      return {
        ...emp,
        claimedSystemIds,
        claimedPlanetKeys: keys,
        planetDesignations: designations,
      };
    } else {
      // Remove from other empires if claimed
      const keys = (emp.claimedPlanetKeys || []).filter((k) => k !== planetKey);
      const designations = { ...(emp.planetDesignations || {}) };
      delete designations[planetKey];
      return { ...emp, claimedPlanetKeys: keys, planetDesignations: designations };
    }
  });

  saveEmpiresForSector(seed, updated, empireId, columns, rows);
}

export function unclaimPlanetForEmpire(
  seed: number,
  empireId: string,
  planetKey: string,
  columns?: number,
  rows?: number
): void {
  const store = loadEmpireStore();
  const keySpecific = getSectorStorageKey(seed, columns, rows);
  const keyGeneric = getSectorStorageKey(seed);
  const empires = store.sectors[keySpecific] || store.sectors[keyGeneric] || [];

  const updated = empires.map((emp) => {
    if (emp.id === empireId) {
      const keys = (emp.claimedPlanetKeys || []).filter((k) => k !== planetKey);
      const designations = { ...(emp.planetDesignations || {}) };
      delete designations[planetKey];
      return { ...emp, claimedPlanetKeys: keys, planetDesignations: designations };
    }
    return emp;
  });

  saveEmpiresForSector(seed, updated, empireId, columns, rows);
}





