/**
 * Zook Astro: Early Space Age — Earth Sphere of Influence & Equatorial Space Elevator Cards
 *
 * Extracted modular sub-panels rendered inside `SelectionCard` for:
 *   - Phase 2: Victoria 2–style per-tile influence, Leader (≤50%) vs Runner-Up (≤25%),
 *     Invest/Undermine diplomacy actions, and orbital military-presence annexation gate.
 *   - Phase 3: Equatorial-only Space Elevator (`|lat| ≤ 12°`) build & status card.
 */

import { Lock, Shield, TrendingUp } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { getAvailableResourcesForTile, getHomeworldPrimaryDepotCell } from '../sim/localLogistics';
import {
  evaluateSpaceElevatorBuild,
  isEquatorialElevatorTile,
} from '../sim/spaceElevator';
import {
  evaluateEarthAnnexation,
  evaluateTileSphere,
  SPHERE_INVEST_COST,
  SPHERE_INVEST_GAIN,
  SPHERE_UNDERMINE_COST,
  SPHERE_UNDERMINE_LOSS,
} from '../sim/sphereOfInfluence';
import type { GameState, VoronoiCell, WorldBody } from '../sim/types';
import { ResourceCostStrip } from './ResourceIcons';

export interface EarthSphereCardProps {
  state: GameState;
  body: WorldBody;
  cell: VoronoiCell;
  onInvest?: (bodyId: string, cellId: string) => void;
  onUndermine?: (bodyId: string, cellId: string) => void;
  onAnnex?: (bodyId: string, cellId: string) => void;
}

export function EarthSphereCard({
  state,
  body,
  cell,
  onInvest,
  onUndermine,
  onAnnex,
}: EarthSphereCardProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const factionById = Object.fromEntries(state.factions.map((f) => [f.id, f]));
  const sphere = evaluateTileSphere(cell);
  const annex = evaluateEarthAnnexation(state, player.id, body.id, cell.id);
  const canInvest = (player.resources.money ?? 0) >= (SPHERE_INVEST_COST.money ?? 25);
  const hasRival = sphere.entries.some((e) => e.factionId !== player.id && e.influence > 0);
  const canUndermine = hasRival && (player.resources.money ?? 0) >= (SPHERE_UNDERMINE_COST.money ?? 18);

  return (
    <div
      data-earth-sphere-card
      className="rounded-sm border border-rim bg-fill-1/90 px-2.5 py-2 flex flex-col gap-1.5 font-mono text-[9px]"
    >
      <div
        data-earth-sovereign-banner
        className="flex items-center justify-between gap-2"
      >
        <span className="text-ink font-semibold uppercase">Sovereign Earth Nation</span>
        <Badge tone="neutral" variant="soft">Sphere</Badge>
      </div>

      {/* Ranked Influence Bars */}
      {sphere.entries.length > 0 ? (
        <div className="flex flex-col gap-1">
          {sphere.entries.slice(0, 4).map((e) => {
            const fac = factionById[e.factionId];
            if (!fac) return null;
            const roleTag =
              e.role === 'leader'
                ? `LEAD ${Math.round(e.benefitFrac * 100)}%`
                : e.role === 'runner_up'
                  ? `2ND ${Math.round(e.benefitFrac * 100)}%`
                  : '';
            return (
              <div key={e.factionId} className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between text-[8px]">
                  <span style={{ color: fac.colorHex }} className="font-semibold">
                    {fac.shortName} {Math.round(e.influence)}/100
                  </span>
                  {roleTag && (
                    <span className={e.role === 'leader' ? 'text-ok' : 'text-signal'}>
                      {roleTag}
                    </span>
                  )}
                </div>
                <div className="h-1 w-full rounded-full bg-fill-2 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${Math.min(100, e.influence)}%`, backgroundColor: fac.colorHex }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <span className="text-[8px] text-ink-3 leading-snug">
          No active Sphere influence yet. Invest to claim up to 50% of this nation&apos;s output &amp; research.
        </span>
      )}

      {/* Invest / Undermine Actions */}
      <div className="grid grid-cols-2 gap-1 pt-0.5">
        <Button
          size="xs"
          data-sphere-invest-btn
          variant={canInvest ? 'accent' : 'secondary'}
          disabled={!canInvest || !onInvest}
          icon={<TrendingUp className="size-2.5" />}
          onClick={() => onInvest?.(body.id, cell.id)}
          title={`Invest $${SPHERE_INVEST_COST.money} for +${SPHERE_INVEST_GAIN} influence`}
        >
          +{SPHERE_INVEST_GAIN} · ${SPHERE_INVEST_COST.money}
        </Button>
        <Button
          size="xs"
          data-sphere-undermine-btn
          variant={canUndermine ? 'secondary' : 'ghost'}
          disabled={!canUndermine || !onUndermine}
          onClick={() => onUndermine?.(body.id, cell.id)}
          title={`Spend $${SPHERE_UNDERMINE_COST.money} to erode leading rival by -${SPHERE_UNDERMINE_LOSS}`}
        >
          -{SPHERE_UNDERMINE_LOSS} Rival · ${SPHERE_UNDERMINE_COST.money}
        </Button>
      </div>

      {/* Military Presence Annexation Gate */}
      <div className="pt-1 border-t border-line/70 flex flex-col gap-1">
        <div className="flex items-center justify-between gap-1 text-[8px]">
          <span className="inline-flex items-center gap-1 text-ink-2">
            <Shield className="size-2.5 text-warn" />
            Annex Gate: ATK {annex.stationedAttack}/{annex.requiredAttack}
          </span>
          <span className="text-danger">-{annex.trustPenalty} Trust</span>
        </div>
        <Button
          size="xs"
          data-earth-annex-btn
          variant={annex.allowed ? 'primary' : 'secondary'}
          disabled={!annex.allowed || !onAnnex}
          onClick={() => onAnnex?.(body.id, cell.id)}
          title={annex.reason ?? 'Annex sovereign nation under orbital deterrence'}
        >
          {!annex.hasMilitaryPresence ? (
            <>
              <Lock className="size-2.5 mr-1" />
              Need Orbit ATK {annex.requiredAttack}
            </>
          ) : (
            `Annex ($${annex.cost.money} · ${annex.cost.population} Pop)`
          )}
        </Button>
      </div>
    </div>
  );
}

export interface SpaceElevatorCardProps {
  state: GameState;
  body: WorldBody;
  cell: VoronoiCell;
  onBuildElevator?: (bodyId: string, cellId: string) => void;
}

export function SpaceElevatorCard({
  state,
  body,
  cell,
  onBuildElevator,
}: SpaceElevatorCardProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  if (!isEquatorialElevatorTile(cell)) return null;

  const ev = evaluateSpaceElevatorBuild(state, player.id, body, cell);
  const payTarget =
    cell.ownerFactionId === player.id
      ? { body, cell }
      : getHomeworldPrimaryDepotCell(state, player.id);
  const localAvail = payTarget
    ? getAvailableResourcesForTile(state, payTarget.body, payTarget.cell, player.id)
    : player.resources;
  const ctrlFac = cell.spaceElevatorFactionId
    ? state.factions.find((f) => f.id === cell.spaceElevatorFactionId)
    : null;

  return (
    <div
      data-space-elevator-card
      className="rounded-sm border border-[#22d3ee]/45 bg-[#22d3ee]/8 px-2.5 py-2 flex flex-col gap-1 font-mono text-[9px]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[#22d3ee] font-semibold uppercase">Equatorial Space Elevator</span>
        <span className="text-[8px] text-ok zk-num">|lat| {Math.abs(cell.lat).toFixed(1)}° ≤ 12° ✓</span>
      </div>
      <div className="text-[8px] text-ink-2">
        -80% launch cost · 800 cargo/mo · 150K pax/mo
      </div>

      {ev.alreadyExists ? (
        <div className="text-[8.5px] text-ok font-semibold">
          Operational{ctrlFac ? ` (${ctrlFac.shortName})` : ''}
        </div>
      ) : ev.isConstructing && cell.spaceElevatorConstruction ? (
        <div className="text-[8.5px] text-accent">
          Constructing ({cell.spaceElevatorConstruction.monthsRemaining}m remaining)
        </div>
      ) : (
        <>
          <ResourceCostStrip cost={ev.cost} resources={localAvail} iconSize={9.5} />
          <Button
            size="xs"
            data-build-elevator-btn
            variant={ev.allowed ? 'accent' : 'secondary'}
            disabled={!ev.allowed || !onBuildElevator}
            onClick={() => onBuildElevator?.(body.id, cell.id)}
            title={ev.reason ?? 'Anchor equatorial carbon-tether Space Elevator'}
          >
            {!ev.techUnlocked ? (
              <>
                <Lock className="size-2.5 mr-1" />
                Requires {ev.requiredTechLabel}
              </>
            ) : !ev.hasControl ? (
              'Requires Ownership / Sphere Lead'
            ) : (
              'Build Space Elevator (6m)'
            )}
          </Button>
        </>
      )}
    </div>
  );
}
