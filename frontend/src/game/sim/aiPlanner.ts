/**
 * Zook Astro: Early Space Age — Deterministic Rival AI Order Planner
 *
 * Keeps solo games lively with authentic WEGO collisions:
 * - Occasionally contests empty high-value Earth Voronoi tiles (demonstrating Voronoi Tile Overflow)
 * - Builds orbital relays/depots/shipyards in shared orbits (demonstrating Orbital Control Splits)
 * - Expands to Moon/Mars and later Belt/Aerostats as techs unlock
 */

import { PRNG, seedFromId } from '../../core/generation/prng';
import {
  computeTileClaimCost,
  DISTRICTS,
  ORBITAL_MODULES,
  RESEARCH_FIELDS,
  SHIP_CLASSES,
  TECHS,
} from './catalog';
import { canAfford } from './economyTick';
import { canBuildShipAtBody, evaluateBodyAccess } from './habitabilityRules';
import { getClaimableCellsForFaction } from './tileReachability';
import type { DistrictType, GameOrder, GameState } from './types';

export function generateAiOrders(
  state: GameState,
  opts?: { turnIndex?: number }
): GameOrder[] {
  const orders: GameOrder[] = [];
  const turnIdx = opts?.turnIndex ?? state.month;
  const rng = new PRNG(seedFromId(`${state.seed}:ai:${turnIdx}`));
  const aiCount = state.factions.filter((f) => !f.isPlayer).length;
  // Preserve 6-faction Earth cadence (stride = 3); stagger larger empire counts smoothly.
  const staggerStride = aiCount <= 6 ? 3 : Math.max(3, Math.ceil(aiCount / 2));

  for (const faction of state.factions) {
    if (faction.isPlayer) continue;

    // 1. Keep all 3 research fields (Physics / Biology / Engineering) active
    for (const field of RESEARCH_FIELDS) {
      if (faction.activeTechs[field]) continue;
      const available = TECHS.filter(
        (t) =>
          t.field === field &&
          !faction.unlockedTechs.includes(t.id) &&
          t.prerequisites.every((p) => faction.unlockedTechs.includes(p))
      );
      if (available.length > 0) {
        const pick = available[Math.floor(rng.next() * available.length)];
        orders.push({
          id: `ai-${faction.id}-${turnIdx}-tech-${field}`,
          kind: 'research_tech',
          factionId: faction.id,
          techId: pick.id,
        });
      }
    }

    // Limit AI build cadence so Earth doesn't fill instantly on turn 2.
    if (turnIdx % staggerStride !== (faction.id.length % staggerStride)) {
      continue;
    }

    // 2. Claim-before-build land expansion off-world (Earth is saturated/sovereign in Phase 1)
    const claimedEmptyBodies = state.bodies.filter((b) => {
      if (b.isHomeworld) return false;
      const access = evaluateBodyAccess(
        b,
        state.homeworldTempK,
        state.homeworldPressureBar,
        faction.unlockedTechs
      );
      return (
        access.canGround &&
        b.voronoiCells.some(
          (c) =>
            !c.isOcean &&
            c.ownerFactionId === faction.id &&
            !c.district &&
            !c.construction
        )
      );
    });

    if (claimedEmptyBodies.length > 0 && rng.next() < 0.85) {
      const preferred =
        claimedEmptyBodies.find((b) => b.name === 'Moon' || b.name === 'Mars') ??
        claimedEmptyBodies[0];
      const ownEmpty = preferred.voronoiCells.filter(
        (c) =>
          !c.isOcean &&
          c.ownerFactionId === faction.id &&
          !c.district &&
          !c.construction
      );
      if (ownEmpty.length > 0) {
        const chosenCell = ownEmpty[Math.floor(rng.next() * ownEmpty.length)];
        const pool: DistrictType[] = [
          'extraction',
          'energy',
          'alloys',
          'electronics',
          'agriculture',
          'urban_research',
          'data_center',
        ];
        const district = pool[Math.floor(rng.next() * pool.length)];
        const def = DISTRICTS[district];
        if (canAfford(faction.resources, def.cost)) {
          orders.push({
            id: `ai-${faction.id}-${state.month}-dist`,
            kind: 'build_district',
            factionId: faction.id,
            bodyId: preferred.id,
            cellId: chosenCell.id,
            district,
          });
        }
      }
    } else {
      const accessibleBodies = state.bodies.filter((b) => {
        if (b.isHomeworld) return false;
        const access = evaluateBodyAccess(
          b,
          state.homeworldTempK,
          state.homeworldPressureBar,
          faction.unlockedTechs
        );
        return access.canGround && getClaimableCellsForFaction(b, faction.id, faction.unlockedTechs, state.homeworldTempK).length > 0;
      });

      if (accessibleBodies.length > 0 && rng.next() < 0.7) {
        const preferred =
          accessibleBodies.find((b) => b.name === 'Moon' || b.name === 'Mars') ??
          accessibleBodies[Math.floor(rng.next() * accessibleBodies.length)];

        const emptyCells = getClaimableCellsForFaction(preferred, faction.id, faction.unlockedTechs, state.homeworldTempK);
        if (emptyCells.length > 0) {
          const chosenCell = emptyCells[Math.floor(rng.next() * emptyCells.length)];
          const claimCost = computeTileClaimCost(preferred, chosenCell, faction);
          if (canAfford(faction.resources, claimCost)) {
            orders.push({
              id: `ai-${faction.id}-${state.month}-claim`,
              kind: 'claim_tile',
              factionId: faction.id,
              bodyId: preferred.id,
              cellId: chosenCell.id,
            });
          }
        }
      }
    }

    // 3. Try claiming an orbital slot (relay / depot / shipyard)
    if (rng.next() < 0.45) {
      const orbitalBodies = state.bodies.filter((b) =>
        b.orbitalZone.slots.some((s) => !s.ownerFactionId && !s.construction)
      );
      const target =
        orbitalBodies.find((b) => b.name === 'Moon' || b.name === 'Mars' || b.isHomeworld) ??
        orbitalBodies[0];
      if (target) {
        const emptySlot = target.orbitalZone.slots.find((s) => !s.ownerFactionId && !s.construction);
        if (emptySlot) {
          const hasYard = target.orbitalZone.slots.some(
            (s) => s.ownerFactionId === faction.id && s.module === 'orbital_shipyard'
          );
          const module =
            !hasYard && canAfford(faction.resources, ORBITAL_MODULES.orbital_shipyard.cost)
              ? 'orbital_shipyard'
              : rng.next() < 0.5
                ? 'propellant_depot'
                : 'sensor_relay';
          if (canAfford(faction.resources, ORBITAL_MODULES[module].cost)) {
            orders.push({
              id: `ai-${faction.id}-${state.month}-orb`,
              kind: 'build_orbital',
              factionId: faction.id,
              bodyId: target.id,
              slotIndex: emptySlot.slotIndex,
              module,
            });
          }
        }
      }
    }

    // 4. Build a patrol corvette once orbital shipyard exists
    if (rng.next() < 0.3 && state.fleets.filter((f) => f.factionId === faction.id).length < 4) {
      for (const body of state.bodies) {
        const check = canBuildShipAtBody('corvette', body, faction.id);
        if (check.allowed && canAfford(faction.resources, SHIP_CLASSES.corvette.cost)) {
          orders.push({
            id: `ai-${faction.id}-${state.month}-ship`,
            kind: 'build_ship',
            factionId: faction.id,
            bodyId: body.id,
            shipClass: 'corvette',
          });
          break;
        }
      }
    }

    // 5. Diplomatic Sphere competition on unaligned sovereign Earth tiles
    if (faction.resources.money >= 45 && rng.next() < 0.55) {
      const home = state.bodies.find((b) => b.isHomeworld);
      if (home) {
        const candidates = home.voronoiCells
          .filter((c) => !c.isOcean && c.isUnalignedSovereign && !c.ownerFactionId)
          .sort((a, b) => {
            const score = (c: typeof a) =>
              (Math.abs(c.lat) <= 12 ? 3 : 0) +
              (c.bonusResource === 'lanthanides' || c.bonusResource === 'actinides' ? 2.5 : c.bonusResource === 'metals' ? 1.5 : 0) +
              ((c.influenceByFaction?.[faction.id] ?? 0) > 0 ? 1.2 : 0);
            return score(b) - score(a);
          })
          .slice(0, 6);
        if (candidates.length > 0) {
          const target = candidates[Math.floor(rng.next() * candidates.length)];
          orders.push({
            id: `ai-${faction.id}-${turnIdx}-sphere`,
            kind: 'sphere_invest',
            factionId: faction.id,
            bodyId: home.id,
            cellId: target.id,
          });
        }
      }
    }
  }

  return orders;
}
