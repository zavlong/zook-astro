/**
 * Zook Astro: Early Space Age — Mature Earth Saturation Cap, Sovereign Unaligned
 * Nations & Tech-Gated In-Place Facility Upgrades (Phase 1)
 *
 * Pure headless TypeScript (zero React, zero DOM, zero Three.js).
 * - Every non-ocean Earth tile starts developed: the 6 Year-2000 major powers own
 *   their core cities; all remaining Earth land tiles are read-only unaligned
 *   sovereign nations (future Victoria 2-style Sphere of Influence targets).
 * - Earth's terrestrial infrastructure is capped: only Space Infrastructure
 *   (`landing_pad`, `spaceport`, future equatorial `space_elevator`) may be newly
 *   built. Existing Earth facilities upgrade in place via tech (`Tier 1 -> 2 -> 3`).
 */

import { DISTRICTS, TECH_BY_ID } from './catalog';
import {
  canAffordAtTile,
  recomputeEmpireResourcesFromLocalStockpiles,
  spendResourcesAtTile,
  syncExternalFactionResourceDeltaToHomeworld,
} from './localLogistics';
import type {
  DistrictType,
  FactionState,
  GameResourceKey,
  GameState,
  ResourceMap,
  SurfacePinKind,
  TechId,
  VoronoiCell,
  WorldBody,
} from './types';

export const EARTH_SPACE_INFRA_DISTRICTS: ReadonlySet<DistrictType> = new Set([
  'landing_pad',
  'spaceport',
  'space_elevator',
]);

export const EARTH_SPACE_INFRA_PINS: ReadonlySet<SurfacePinKind> = new Set([
  'landing_pad',
  'spaceport',
  'space_elevator',
]);

export const EARTH_UPGRADE_MULTIPLIER: Record<1 | 2 | 3, number> = {
  1: 1.0,
  2: 1.35,
  3: 1.75,
};

export const EARTH_CAP_REASON =
  'Earth terrestrial cap reached — only Space Infrastructure (Landing Pad / Spaceport / Equatorial Space Elevator) may be newly built; upgrade existing facilities via tech.';

export function isEarthSpaceInfraDistrict(district: DistrictType): boolean {
  return EARTH_SPACE_INFRA_DISTRICTS.has(district);
}

export function isEarthSpaceInfraPin(kind: SurfacePinKind): boolean {
  return EARTH_SPACE_INFRA_PINS.has(kind);
}

export function getDistrictUpgradeMultiplier(level?: number): number {
  if (level === 3) return EARTH_UPGRADE_MULTIPLIER[3];
  if (level === 2) return EARTH_UPGRADE_MULTIPLIER[2];
  return EARTH_UPGRADE_MULTIPLIER[1];
}

function hashStr(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function pickMatureSovereignDistrict(cell: VoronoiCell, seed: number): DistrictType {
  const b = (cell.biome ?? '').toLowerCase();
  const bonus = cell.bonusResource;
  if (cell.isCoastal && (bonus === 'water' || bonus === 'gas' || (hashStr(`${seed}:${cell.id}`) % 5 === 0))) {
    return 'seaport';
  }
  if (bonus === 'organics') return b.includes('desert') ? 'polymers' : 'agriculture';
  if (bonus === 'lanthanides') return 'electronics';
  if (bonus === 'actinides' || bonus === 'metals') return hashStr(`${seed}:${cell.id}`) % 2 === 0 ? 'extraction' : 'alloys';
  if (bonus === 'energy') return 'energy';
  if (bonus === 'silicates') return 'alloys';
  if (b.includes('ice') || b.includes('tundra') || b.includes('subarctic')) return 'extraction';
  if (b.includes('desert') || b.includes('arid')) return 'energy';
  if (b.includes('plains') || b.includes('pampas') || b.includes('monsoon') || b.includes('delta')) return 'agriculture';
  const fallback: DistrictType[] = ['trade_exchange', 'urban_research', 'alloys', 'polymers', 'energy'];
  return fallback[hashStr(`${seed}:${cell.id}:fb`) % fallback.length];
}

/**
 * Marks every non-ocean Earth tile as either owned (major power, Tier 1) or
 * a built-up, populated, read-only unaligned sovereign nation (Sphere target).
 */
export function seedEarthSovereignTiles(homeBody: WorldBody, seed: number): void {
  if (!homeBody.isHomeworld) return;
  for (const cell of homeBody.voronoiCells) {
    if (cell.isOcean) continue;
    cell.districtUpgradeLevel = cell.districtUpgradeLevel ?? 1;
    if (cell.ownerFactionId) {
      cell.isUnalignedSovereign = false;
      continue;
    }
    cell.isUnalignedSovereign = true;
    if (!cell.district) {
      cell.district = pickMatureSovereignDistrict(cell, seed);
    }
  }
}

const UPGRADE_TECH_BY_DISTRICT: Partial<Record<DistrictType, { t2: TechId; t3: TechId }>> = {
  urban_research: { t2: 'orbital_optics', t3: 'closed_loop_arcology' },
  data_center: { t2: 'orbital_optics', t3: 'machine_intelligence' },
  alloys: { t2: 'advanced_alloys', t3: 'fusion_torch_drives' },
  electronics: { t2: 'advanced_alloys', t3: 'machine_intelligence' },
  polymers: { t2: 'advanced_alloys', t3: 'closed_loop_arcology' },
  agriculture: { t2: 'hydroponic_cultivars', t3: 'rad_hardened_biospheres' },
  extraction: { t2: 'lunar_isru', t3: 'belt_prospecting' },
  deep_mining: { t2: 'belt_prospecting', t3: 'fusion_torch_drives' },
  energy: { t2: 'lunar_isru', t3: 'fusion_torch_drives' },
  trade_exchange: { t2: 'orbital_astrodynamics', t3: 'autonomous_logistics' },
  seaport: { t2: 'modular_spaceports', t3: 'autonomous_logistics' },
  landing_pad: { t2: 'modular_spaceports', t3: 'zero_g_drydocks' },
  spaceport: { t2: 'modular_spaceports', t3: 'zero_g_drydocks' },
  space_elevator: { t2: 'autonomous_logistics', t3: 'machine_intelligence' },
  planetary_capital: { t2: 'orbital_optics', t3: 'machine_intelligence' },
};

export interface EarthDistrictUpgradeEvaluation {
  currentLevel: 1 | 2 | 3;
  maxLevel: 3;
  nextLevel: 2 | 3 | null;
  canUpgrade: boolean;
  techUnlocked: boolean;
  canAfford: boolean;
  requiredTech: TechId | null;
  requiredTechLabel: string | null;
  cost: Partial<ResourceMap>;
  currentBonusPct: number;
  nextBonusPct: number | null;
  reason: string | null;
}

function scaleCost(base: Partial<ResourceMap>, mult: number, extraMoney: number): Partial<ResourceMap> {
  const out: Partial<ResourceMap> = {};
  for (const [k, v] of Object.entries(base)) {
    if (typeof v === 'number' && v > 0) {
      out[k as GameResourceKey] = Math.max(1, Math.round(v * mult));
    }
  }
  out.money = (out.money ?? 0) + extraMoney;
  return out;
}

export function evaluateEarthDistrictUpgrade(
  cell: VoronoiCell,
  body: WorldBody,
  faction: Pick<FactionState, 'id' | 'unlockedTechs'> | null,
  state: GameState
): EarthDistrictUpgradeEvaluation | null {
  if (!body.isHomeworld || !cell.district) return null;
  const currentLevel: 1 | 2 | 3 = cell.districtUpgradeLevel ?? 1;
  const currentBonusPct = Math.round((getDistrictUpgradeMultiplier(currentLevel) - 1) * 100);

  if (currentLevel >= 3) {
    return {
      currentLevel: 3,
      maxLevel: 3,
      nextLevel: null,
      canUpgrade: false,
      techUnlocked: true,
      canAfford: false,
      requiredTech: null,
      requiredTechLabel: null,
      cost: {},
      currentBonusPct,
      nextBonusPct: null,
      reason: 'Max facility tier reached',
    };
  }

  const nextLevel: 2 | 3 = currentLevel === 1 ? 2 : 3;
  const pair = UPGRADE_TECH_BY_DISTRICT[cell.district] ?? {
    t2: 'modular_spaceports' as TechId,
    t3: 'machine_intelligence' as TechId,
  };
  const requiredTech = nextLevel === 2 ? pair.t2 : pair.t3;
  const requiredTechLabel = TECH_BY_ID[requiredTech]?.label ?? requiredTech;
  const techUnlocked = Boolean(faction?.unlockedTechs.includes(requiredTech));
  const def = DISTRICTS[cell.district];
  const cost = scaleCost(def.cost, nextLevel === 2 ? 0.85 : 1.45, nextLevel === 2 ? 25 : 60);
  const canAfford = faction
    ? canAffordAtTile(state, body, cell, faction.id, cost)
    : false;
  const nextBonusPct = Math.round((getDistrictUpgradeMultiplier(nextLevel) - 1) * 100);

  let reason: string | null = null;
  if (!faction || cell.ownerFactionId !== faction.id) reason = 'Not owned by empire';
  else if (!techUnlocked) reason = `Requires ${requiredTechLabel}`;
  else if (!canAfford) reason = 'Insufficient local resources';

  return {
    currentLevel,
    maxLevel: 3,
    nextLevel,
    canUpgrade: Boolean(faction && cell.ownerFactionId === faction.id && techUnlocked && canAfford),
    techUnlocked,
    canAfford,
    requiredTech,
    requiredTechLabel,
    cost,
    currentBonusPct,
    nextBonusPct,
    reason,
  };
}

export function upgradeEarthDistrictInPlace(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string
): { state: GameState; upgraded: boolean; reason?: string } {
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  const faction = state.factions.find((f) => f.id === factionId);
  if (bIdx < 0 || !faction) return { state, upgraded: false, reason: 'Invalid target' };

  const body = state.bodies[bIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return { state, upgraded: false, reason: 'Invalid tile' };

  const cell = body.voronoiCells[cIdx];
  if (!body.isHomeworld) return { state, upgraded: false, reason: 'Earth facility upgrades only' };
  if (cell.ownerFactionId !== factionId) return { state, upgraded: false, reason: 'Tile not owned' };

  const ev = evaluateEarthDistrictUpgrade(cell, body, faction, state);
  if (!ev || !ev.nextLevel || !ev.canUpgrade) {
    return { state, upgraded: false, reason: ev?.reason ?? 'Cannot upgrade' };
  }

  const next: GameState = {
    ...state,
    bodies: state.bodies.map((b, i) =>
      i !== bIdx
        ? b
        : {
            ...b,
            voronoiCells: b.voronoiCells.map((c, j) =>
              j !== cIdx
                ? c.localStockpile
                  ? { ...c, localStockpile: { ...c.localStockpile } }
                  : c
                : {
                    ...c,
                    districtUpgradeLevel: ev.nextLevel!,
                    localStockpile: c.localStockpile ? { ...c.localStockpile } : undefined,
                  }
            ),
          }
    ),
    factions: state.factions.map((f) => ({ ...f, resources: { ...f.resources } })),
  };

  syncExternalFactionResourceDeltaToHomeworld(next, factionId);
  spendResourcesAtTile(next, next.bodies[bIdx], next.bodies[bIdx].voronoiCells[cIdx], factionId, ev.cost);
  recomputeEmpireResourcesFromLocalStockpiles(next);
  return { state: next, upgraded: true };
}
