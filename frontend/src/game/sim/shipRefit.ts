/**
 * Zook Astro: Early Space Age — Headless Ship Upgrade / Refit & Shipyard Discovery
 *
 * Pure TypeScript domain module (zero React, zero DOM, zero Three.js).
 * Shared by `tickEngine.ts` (authoritative execution) and `ShipyardPanel` /
 * `SelectionCard` (live UI eligibility, cost strips, and stat deltas).
 */

import { SHIP_CLASSES } from './catalog';
import { canAfford, spendResources } from './economyTick';
import { getBaseShipSpeedAU, isFleetInTransit } from './fleetTransit';
import { canBuildShipAtBody } from './habitabilityRules';
import type { FleetUnit, GameState, ResourceMap } from './types';

export const MAX_SHIP_UPGRADE_TIER = 4;

const ROMAN_TIER: Record<number, string> = {
  1: 'Mk I',
  2: 'Mk II',
  3: 'Mk III',
  4: 'Mk IV',
};

export interface ShipUpgradeOption {
  kind: 'design' | 'mk_tier';
  label: string;
  nextTier: number;
  targetDesignId?: string;
  cost: Partial<ResourceMap>;
  nextMaxHull: number;
  nextAttack: number;
  nextDefense: number;
  nextSpeedAU: number;
  deltaHull: number;
  deltaAttack: number;
  deltaDefense: number;
  deltaSpeedAU: number;
}

export interface ShipUpgradeAvailability {
  eligible: boolean;
  option: ShipUpgradeOption | null;
  canExecuteNow: boolean;
  alreadyQueued: boolean;
  reason: string | null;
}

export interface PlayerShipyardSite {
  bodyId: string;
  bodyName: string;
  hasSpaceport: boolean;
  hasOrbitalShipyard: boolean;
  queuedCount: number;
}

export function formatShipTier(tier?: number): string {
  const t = Math.max(1, Math.min(MAX_SHIP_UPGRADE_TIER, Math.round(tier ?? 1)));
  return ROMAN_TIER[t] ?? `Mk ${t}`;
}

function designScore(hull: number, attack: number, defense: number, speedAU: number): number {
  return hull * 0.5 + attack * 3 + defense * 2.2 + speedAU * 18;
}

function updateFleetNameTier(name: string, nextTier: number): string {
  const nextRoman = formatShipTier(nextTier);
  if (/\bMk (?:I|II|III|IV)\b/.test(name)) {
    return name.replace(/\bMk (?:I|II|III|IV)\b/, nextRoman);
  }
  return `${name} ${nextRoman}`;
}

/**
 * Returns the best available upgrade/refit option for a fleet:
 * 1. A strictly stronger player-saved custom `ShipDesign` of the same hull class, OR
 * 2. The next Mk II–IV hull retrofit tier.
 */
export function getShipUpgradeOption(
  fleet: FleetUnit,
  state: Pick<GameState, 'shipDesigns'>
): ShipUpgradeOption | null {
  const currentTier = Math.max(1, fleet.upgradeTier ?? 1);
  const currentScore = designScore(
    fleet.maxHull,
    fleet.attack,
    fleet.defense,
    fleet.speedAUPerMonth
  );

  // 1. Prefer a strictly stronger saved custom design of the same hull class.
  const candidates = (state.shipDesigns ?? []).filter(
    (d) => d.hullId === fleet.shipClass && d.id !== fleet.designId
  );
  let bestDesign = null as (typeof candidates)[number] | null;
  let bestScore = currentScore;
  for (const d of candidates) {
    const dSpeed = getBaseShipSpeedAU(d.hullId, d);
    const s = designScore(d.maxHull, d.attack, d.defense, dSpeed);
    if (s > bestScore + 0.25) {
      bestScore = s;
      bestDesign = d;
    }
  }

  if (bestDesign) {
    const nextMaxHull = Math.max(fleet.maxHull, bestDesign.maxHull);
    const nextAttack = Math.max(fleet.attack, bestDesign.attack);
    const nextDefense = Math.max(fleet.defense, bestDesign.defense);
    const nextSpeedAU = Math.max(
      fleet.speedAUPerMonth,
      getBaseShipSpeedAU(bestDesign.hullId, bestDesign)
    );
    const cost: Partial<ResourceMap> = {
      alloys: Math.max(4, Math.round((bestDesign.cost.alloys ?? 10) * 0.35)),
      electronics: Math.max(2, Math.round((bestDesign.cost.electronics ?? 4) * 0.35)),
      money: 15,
    };
    return {
      kind: 'design',
      label: bestDesign.name,
      nextTier: currentTier,
      targetDesignId: bestDesign.id,
      cost,
      nextMaxHull,
      nextAttack,
      nextDefense,
      nextSpeedAU,
      deltaHull: nextMaxHull - fleet.maxHull,
      deltaAttack: nextAttack - fleet.attack,
      deltaDefense: nextDefense - fleet.defense,
      deltaSpeedAU: Math.round((nextSpeedAU - fleet.speedAUPerMonth) * 100) / 100,
    };
  }

  // 2. Otherwise offer the next Mk II–IV hull retrofit tier.
  if (currentTier >= MAX_SHIP_UPGRADE_TIER) return null;

  const nextTier = currentTier + 1;
  const baseDef = SHIP_CLASSES[fleet.shipClass];
  const tierMult = 1 + (currentTier - 1) * 0.55;
  const nextMaxHull = Math.round(fleet.maxHull * 1.22);
  const nextAttack = Math.max(fleet.attack + 1, Math.round(fleet.attack * 1.2));
  const nextDefense = Math.max(fleet.defense + 1, Math.round(fleet.defense * 1.18));
  const nextSpeedAU = Math.round(fleet.speedAUPerMonth * 1.12 * 100) / 100;

  const baseAlloys = Math.max(6, baseDef?.cost.alloys ?? 10);
  const baseElec = Math.max(3, baseDef?.cost.electronics ?? 5);
  const cost: Partial<ResourceMap> = {
    alloys: Math.round(baseAlloys * 0.4 * tierMult),
    electronics: Math.round(baseElec * 0.4 * tierMult),
    money: Math.round(18 * tierMult),
  };

  return {
    kind: 'mk_tier',
    label: formatShipTier(nextTier),
    nextTier,
    cost,
    nextMaxHull,
    nextAttack,
    nextDefense,
    nextSpeedAU,
    deltaHull: nextMaxHull - fleet.maxHull,
    deltaAttack: nextAttack - fleet.attack,
    deltaDefense: nextDefense - fleet.defense,
    deltaSpeedAU: Math.round((nextSpeedAU - fleet.speedAUPerMonth) * 100) / 100,
  };
}

/**
 * Evaluates whether a fleet can queue an upgrade/refit right now,
 * returning concise status reasons (`In Transit`, `Need Spaceport`, etc.).
 */
export function evaluateFleetUpgrade(
  fleet: FleetUnit,
  state: Pick<GameState, 'factions' | 'bodies' | 'shipDesigns' | 'pendingOrders'>
): ShipUpgradeAvailability {
  const faction = state.factions.find((f) => f.id === fleet.factionId);
  if (!faction) {
    return { eligible: false, option: null, canExecuteNow: false, alreadyQueued: false, reason: 'Unavailable' };
  }

  const alreadyQueued = state.pendingOrders.some(
    (o) => o.kind === 'upgrade_ship' && o.fleetId === fleet.id
  );
  const option = getShipUpgradeOption(fleet, state);
  if (!option) {
    return {
      eligible: false,
      option: null,
      canExecuteNow: false,
      alreadyQueued,
      reason: 'Max Tier',
    };
  }

  if (alreadyQueued) {
    return {
      eligible: true,
      option,
      canExecuteNow: false,
      alreadyQueued: true,
      reason: 'Queued',
    };
  }

  if (isFleetInTransit(fleet)) {
    return {
      eligible: true,
      option,
      canExecuteNow: false,
      alreadyQueued: false,
      reason: 'In Transit',
    };
  }

  const hostBody = fleet.bodyId ? state.bodies.find((b) => b.id === fleet.bodyId) ?? null : null;
  if (!hostBody) {
    return {
      eligible: true,
      option,
      canExecuteNow: false,
      alreadyQueued: false,
      reason: 'Need Yard',
    };
  }

  const gate = canBuildShipAtBody(fleet.shipClass, hostBody, fleet.factionId);
  if (!gate.allowed) {
    const def = SHIP_CLASSES[fleet.shipClass];
    return {
      eligible: true,
      option,
      canExecuteNow: false,
      alreadyQueued: false,
      reason: def.buildLocation === 'grounded_spaceport' ? 'Need Spaceport' : 'Need Shipyard',
    };
  }

  if (!canAfford(faction.resources, option.cost)) {
    return {
      eligible: true,
      option,
      canExecuteNow: false,
      alreadyQueued: false,
      reason: 'Low Resources',
    };
  }

  return {
    eligible: true,
    option,
    canExecuteNow: true,
    alreadyQueued: false,
    reason: null,
  };
}

/**
 * Lists every body where the player owns a completed Spaceport and/or Orbital Shipyard,
 * along with its combined active + queued ship construction count.
 */
export function listPlayerShipyards(
  state: Pick<GameState, 'factions' | 'bodies' | 'shipQueue' | 'pendingOrders'>
): PlayerShipyardSite[] {
  const player = state.factions.find((f) => f.isPlayer);
  if (!player) return [];

  const sites: PlayerShipyardSite[] = [];
  for (const body of state.bodies) {
    const hasSpaceport = body.voronoiCells.some(
      (c) =>
        c.ownerFactionId === player.id &&
        (c.district === 'spaceport' ||
          c.district === 'landing_pad' ||
          Boolean(
            c.surfacePins?.some(
              (p) =>
                (p.kind === 'spaceport' || p.kind === 'landing_pad') &&
                !p.isDraft &&
                (p.constructionDaysRemaining ?? 0) <= 0
            )
          ))
    );
    const hasOrbitalShipyard = body.orbitalZone.slots.some(
      (s) => s.ownerFactionId === player.id && s.module === 'orbital_shipyard'
    );
    if (!hasSpaceport && !hasOrbitalShipyard) continue;

    const activeCount = state.shipQueue.filter(
      (sq) => sq.factionId === player.id && sq.bodyId === body.id
    ).length;
    const pendingCount = state.pendingOrders.filter(
      (o) => o.kind === 'build_ship' && o.factionId === player.id && o.bodyId === body.id
    ).length;

    sites.push({
      bodyId: body.id,
      bodyName: body.name,
      hasSpaceport,
      hasOrbitalShipyard,
      queuedCount: activeCount + pendingCount,
    });
  }
  return sites;
}

/**
 * Authoritatively validates and applies a ship upgrade/refit in place on `state`.
 * Used by `tickEngine.ts` inside `resolveShipAndFtlOrders`.
 */
export function applyShipUpgradeToFleet(
  fleet: FleetUnit,
  state: GameState,
  targetDesignId?: string,
  opts?: { skipCost?: boolean }
): { upgraded: boolean; label: string; cost: Partial<ResourceMap> } {
  const faction = state.factions.find((f) => f.id === fleet.factionId);
  if (!faction || isFleetInTransit(fleet) || !fleet.bodyId) {
    return { upgraded: false, label: '', cost: {} };
  }

  const hostBody = state.bodies.find((b) => b.id === fleet.bodyId);
  if (!hostBody) return { upgraded: false, label: '', cost: {} };
  if (!canBuildShipAtBody(fleet.shipClass, hostBody, fleet.factionId).allowed) {
    return { upgraded: false, label: '', cost: {} };
  }

  // Build option from explicit design target if provided, else best automatic option.
  let option: ShipUpgradeOption | null = null;
  if (targetDesignId) {
    const design = state.shipDesigns.find(
      (d) => d.id === targetDesignId && d.hullId === fleet.shipClass && d.id !== fleet.designId
    );
    if (design) {
      const nextMaxHull = Math.max(fleet.maxHull, design.maxHull);
      const nextAttack = Math.max(fleet.attack, design.attack);
      const nextDefense = Math.max(fleet.defense, design.defense);
      const nextSpeedAU = Math.max(
        fleet.speedAUPerMonth,
        getBaseShipSpeedAU(design.hullId, design)
      );
      option = {
        kind: 'design',
        label: design.name,
        nextTier: Math.max(1, fleet.upgradeTier ?? 1),
        targetDesignId: design.id,
        cost: {
          alloys: Math.max(4, Math.round((design.cost.alloys ?? 10) * 0.35)),
          electronics: Math.max(2, Math.round((design.cost.electronics ?? 4) * 0.35)),
          money: 15,
        },
        nextMaxHull,
        nextAttack,
        nextDefense,
        nextSpeedAU,
        deltaHull: nextMaxHull - fleet.maxHull,
        deltaAttack: nextAttack - fleet.attack,
        deltaDefense: nextDefense - fleet.defense,
        deltaSpeedAU: Math.round((nextSpeedAU - fleet.speedAUPerMonth) * 100) / 100,
      };
    }
  }
  if (!option) {
    option = getShipUpgradeOption(fleet, state);
  }
  if (!option) {
    return { upgraded: false, label: '', cost: {} };
  }
  if (!opts?.skipCost) {
    if (!canAfford(faction.resources, option.cost)) {
      return { upgraded: false, label: '', cost: {} };
    }
    spendResources(faction.resources, option.cost);
  }
  fleet.maxHull = option.nextMaxHull;
  fleet.hull = option.nextMaxHull;
  fleet.attack = option.nextAttack;
  fleet.defense = option.nextDefense;
  fleet.speedAUPerMonth = option.nextSpeedAU;
  fleet.upgradeTier = option.nextTier;
  if (option.kind === 'design' && option.targetDesignId) {
    fleet.designId = option.targetDesignId;
    fleet.name = `${faction.shortName} ${option.label}`;
  } else {
    fleet.name = updateFleetNameTier(fleet.name, option.nextTier);
  }

  return { upgraded: true, label: option.label, cost: option.cost };
}
