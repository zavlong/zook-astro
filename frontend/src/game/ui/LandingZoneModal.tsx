/**
 * Zook Astro: Early Space Age — Landing Zone Map Popup
 *
 * Opens when right-clicking a colonizable planet while a Colony Ship is selected.
 * Lets the player pick an exact `localDir`/tile to colonize (immediate 2-day
 * de-orbit if already orbiting the target planet, or 3D Keplerian transit if elsewhere).
 */

import { useMemo, useState } from 'react';
import { Globe, Lock, Navigation, Rocket, X } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { cx } from '../../core/utils/cx';
import { DEORBIT_DAYS, isOffWorldNonAdjacentColonizable } from '../sim/colonization';
import { evaluateAirlessTileThermal, isAirlessBody } from '../sim/habitabilityRules';
import { computeTileOverview } from '../sim/tileOverview';
import { evaluateTileClaimReachability } from '../sim/tileReachability';
import { habitabilityToHex } from '../sim/tileTerrainData';
import type { FleetUnit, GameState, WorldBody } from '../sim/types';

export interface LandingZoneModalProps {
  state: GameState;
  body: WorldBody;
  fleet: FleetUnit;
  onDeploy: (cellId: string) => void;
  onOrbitOnly: () => void;
  onClose: () => void;
}

export function LandingZoneModal({
  state,
  body,
  fleet,
  onDeploy,
  onOrbitOnly,
  onClose,
}: LandingZoneModalProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const isAlreadyHere = fleet.bodyId === body.id;
  const bodyIsAirless = isAirlessBody(body);

  const sites = useMemo(() => {
    return body.voronoiCells
      .filter((c) => !c.isOcean)
      .map((cell) => {
        const owner = cell.ownerFactionId
          ? state.factions.find((f) => f.id === cell.ownerFactionId) ?? null
          : null;
        const ov = computeTileOverview(cell, body, owner, state);
        const thermal = bodyIsAirless
          ? evaluateAirlessTileThermal(cell, body, state.homeworldTempK, player.unlockedTechs)
          : null;
        const reach = evaluateTileClaimReachability(
          body,
          cell,
          player.id,
          player.unlockedTechs,
          state.homeworldTempK
        );
        const shipLandable = isOffWorldNonAdjacentColonizable(
          body,
          cell,
          player.unlockedTechs,
          state.homeworldTempK
        );
        const effectiveAllowed = (reach.allowed || shipLandable) && (!thermal || thermal.unlocked);
        return { cell, owner, ov, reach, thermal, effectiveAllowed };
      })
      .sort((a, b) => {
        const aOk = !a.owner && !a.cell.pendingClaim && a.effectiveAllowed ? 1 : 0;
        const bOk = !b.owner && !b.cell.pendingClaim && b.effectiveAllowed ? 1 : 0;
        if (aOk !== bOk) return bOk - aOk;
        return b.ov.habitabilityPct - a.ov.habitabilityPct;
      });
  }, [body, bodyIsAirless, state, player.id, player.unlockedTechs]);

  const defaultSelected =
    sites.find((s) => !s.owner && !s.cell.pendingClaim && s.effectiveAllowed)?.cell.id ??
    sites[0]?.cell.id ??
    null;
  const [selectedCellId, setSelectedCellId] = useState<string | null>(defaultSelected);
  const selected = sites.find((s) => s.cell.id === selectedCellId) ?? null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Select Landing Zone on ${body.name}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-[620px] max-w-full max-h-[82vh] zk-glass rounded-lg border border-rim bg-[rgb(6_10_18/0.96)] shadow-zk-2 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono text-[9.5px] uppercase tracking-[0.06em] text-ink-3">
              {fleet.name} → {body.name}
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <Globe className="size-4 text-accent shrink-0" />
              <span className="font-display text-[15px] font-semibold text-ink">
                Select Landing Zone
              </span>
              {isAlreadyHere && (
                <Badge tone="ok" variant="soft">
                  In Orbit · {DEORBIT_DAYS}d De-Orbit
                </Badge>
              )}
              {(fleet.passengerCapacity ?? 0) > 0 && (
                <Badge tone="signal" variant="soft">
                  {fleet.passengerCapacity!.toLocaleString()} Colonists
                </Badge>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close landing zone selector"
            onClick={onClose}
            className="size-7 rounded-xs flex items-center justify-center text-ink-3 hover:text-ink hover:bg-fill-2 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Interactive Region Selector Map (Equirectangular scatter of all non-ocean tiles) */}
        <div className="px-4 pt-3">
          <div className="relative h-[168px] w-full rounded-md border border-line bg-[#060d1b] overflow-hidden">
            {sites.map(({ cell, owner, ov, thermal, effectiveAllowed }) => {
              const isSel = cell.id === selectedCellId;
              const blocked = Boolean(owner || cell.pendingClaim || !effectiveAllowed);
              const leftPct = ((cell.lon + 180) / 360) * 100;
              const topPct = ((90 - cell.lat) / 180) * 100;
              return (
                <button
                  key={cell.id}
                  type="button"
                  title={`${cell.name}${thermal ? ` · ${thermal.zoneLabel} (${thermal.subsurfaceTempK}K sub / ${thermal.peakDayTempK}K day)` : ''} · Habit ${ov.habitabilityPct}% · Flat ${ov.buildableLandPct}%`}
                  onClick={() => setSelectedCellId(cell.id)}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    backgroundColor: owner
                      ? owner.colorHex
                      : cell.pendingClaim
                        ? '#f5b84c'
                        : thermal && !thermal.unlocked
                          ? '#7c2d12'
                          : thermal && thermal.unlocked
                            ? '#22d3ee'
                            : habitabilityToHex(ov.habitabilityPct / 100),
                  }}
                  className={cx(
                    'absolute -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform cursor-pointer',
                    isSel
                      ? 'size-4 ring-2 ring-white scale-125 z-20'
                      : blocked
                        ? 'size-2 opacity-45 z-0'
                        : thermal?.unlocked
                          ? 'size-3 ring-1 ring-cyan-200/80 opacity-95 hover:scale-125 z-10'
                          : 'size-2.5 opacity-90 hover:scale-125 z-10'
                  )}
                />
              );
            })}
            <span className="absolute bottom-1.5 right-2 font-mono text-[8.5px] text-ink-3 uppercase">
              {sites.length} Landing Regions · Click to target
            </span>
          </div>
        </div>

        {/* Scrollable Tile Candidate List */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-2.5 flex flex-col gap-1">
          {sites.map(({ cell, owner, ov, reach, thermal, effectiveAllowed }) => {
            const isSel = cell.id === selectedCellId;
            const pending = Boolean(cell.pendingClaim);
            const isFriendly = owner?.id === player.id;
            const claimable = !owner && !pending && effectiveAllowed;
            return (
              <button
                key={cell.id}
                type="button"
                onClick={() => setSelectedCellId(cell.id)}
                className={cx(
                  'w-full text-left px-2.5 py-1.5 rounded-sm border flex items-center justify-between gap-2 transition-colors cursor-pointer',
                  isSel
                    ? 'border-accent/70 bg-fill-3'
                    : 'border-line bg-fill-1 hover:bg-fill-2'
                )}
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span className="font-medium text-[11.5px] text-ink truncate">{cell.name}</span>
                  <span className="font-mono text-[9px] text-ink-3 uppercase shrink-0">
                    {thermal ? thermal.zoneLabel : cell.isIce ? 'Icecap' : 'Land'}
                  </span>
                  {reach.mode === 'sea_only' && claimable && (
                    <Badge tone="signal" variant="soft">By Sea</Badge>
                  )}
                  {owner && (
                    <span className="font-mono text-[9px] font-semibold" style={{ color: owner.colorHex }}>
                      {isFriendly ? 'Migrate (Reuse)' : owner.shortName}
                    </span>
                  )}
                  {pending && (
                    <Badge tone="warn" variant="soft">Pending</Badge>
                  )}
                  {!owner && !pending && !effectiveAllowed && (
                    <span className="inline-flex items-center gap-0.5 font-mono text-[9px] text-warn truncate">
                      <Lock className="size-2.5 shrink-0" />
                      {thermal && !thermal.unlocked ? thermal.lockReason : reach.reason}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 font-mono text-[9.5px] shrink-0">
                  {thermal && (
                    <span className={thermal.unlocked ? 'text-cyan-300' : 'text-amber-300'}>
                      {thermal.subsurfaceTempK}K/{thermal.peakDayTempK}K
                    </span>
                  )}
                  <span style={{ color: habitabilityToHex(ov.habitabilityPct / 100) }}>
                    Hab {ov.habitabilityPct}%
                  </span>
                  <span className="text-ink-2">Flat {ov.buildableLandPct}%</span>
                  <span className={ov.settlementStyle === 'open_air' ? 'text-ok' : 'text-signal'}>
                    {ov.settlementStyle === 'open_air' ? 'Open' : 'Domed'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="px-4 py-2.5 border-t border-line bg-fill-1/60 flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" icon={<Navigation className="size-3.5" />} onClick={onOrbitOnly}>
            Move to Orbit Only
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<Rocket className="size-3.5" />}
              disabled={
                !selected ||
                Boolean(
                  selected.cell.pendingClaim ||
                    (selected.owner && selected.owner.id !== player.id) ||
                    (!selected.owner && !selected.effectiveAllowed)
                )
              }
              onClick={() => selected && onDeploy(selected.cell.id)}
            >
              {selected?.owner?.id === player.id
                ? isAlreadyHere
                  ? `Migrate (+${Math.round((fleet.passengerCapacity ?? 15000) / 1000)}K · Reuse)`
                  : 'Dispatch Migration (Reuse)'
                : isAlreadyHere
                  ? `Deploy Here (${DEORBIT_DAYS}d)`
                  : 'Dispatch & Deploy'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
