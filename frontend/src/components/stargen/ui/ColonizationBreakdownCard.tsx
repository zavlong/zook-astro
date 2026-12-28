/**
 * Zook Astro — Colonization Suitability Breakdown Tooltip / Pinned Card
 *
 * Shows cached habitability note, primary productivity drivers, projected
 * population range, gross output, upkeep penalty, net value, and a quick
 * zero-recompute "Spawn Here" action for uncolonized eligible worlds.
 */

import React from 'react';
import { Flag, X } from 'lucide-react';
import {
  ECONOMY_FOCUS_OPTIONS,
  SETTLEMENT_TIER_OPTIONS,
  SUITABILITY_BAND_COLORS,
  type PlanetSuitabilityResult,
} from '../../../core/economy';
import { Button } from '../../ui';
import type { ColonizationTargetRef } from './useColonizationOverlay';

export interface ColonizationBreakdownCardProps {
  target: ColonizationTargetRef;
  result: PlanetSuitabilityResult;
  pinned: boolean;
  canSpawnAnyEmpire: boolean;
  onSpawnHere: (target: ColonizationTargetRef, result: PlanetSuitabilityResult) => void;
  onClosePin: () => void;
}

export const ColonizationBreakdownCard: React.FC<ColonizationBreakdownCardProps> = React.memo(
  ({ target, result, pinned, canSpawnAnyEmpire, onSpawnHere, onClosePin }) => {
    const focusMeta = ECONOMY_FOCUS_OPTIONS.find((f) => f.id === result.focus);
    const tierMeta = SETTLEMENT_TIER_OPTIONS.find((t) => t.id === result.tier);
    const bandMeta = SUITABILITY_BAND_COLORS[result.band];
    const netSign = result.netValue >= 0 ? '+' : '';
    const isColonized = Boolean(target.claimInfo);
    const displayFocus = result.isSolarArraySwap ? 'Solar Array' : focusMeta?.label ?? result.focus;

    return (
      <div
        data-testid="colonization-breakdown-card"
        className="absolute right-[var(--zk-hud-inset)] bottom-[calc(var(--zk-hud-inset)+52px)] z-40 w-72 zk-overlay-panel p-3 text-[11px] font-mono text-ink shadow-2xl pointer-events-auto"
      >
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <div className="min-w-0">
            <div className="font-sans font-semibold text-xs text-ink truncate">
              {target.label}
            </div>
            <div className="text-[10px] text-ink-3 truncate">
              {(target.planet.planetClass || 'Planet').replace(/\s*\([^)]*\)/g, '')}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className="px-1.5 py-0.5 rounded-sm text-[10px] font-semibold border"
              style={{
                color: bandMeta.borderHex,
                borderColor: `${bandMeta.hex}88`,
                backgroundColor: bandMeta.bgRgba,
              }}
            >
              {result.disqualified ? 'N/A' : `${result.score}`} &middot; {bandMeta.label}
            </span>
            {pinned && (
              <button
                type="button"
                onClick={onClosePin}
                aria-label="Unpin breakdown card"
                className="p-0.5 rounded-xs text-ink-3 hover:text-ink cursor-pointer"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between text-[10px] py-1 border-y border-line mb-2">
          <span className="text-ink-2">
            {focusMeta?.icon} <strong className="text-ink">{displayFocus}</strong> &middot; {tierMeta?.label} ({result.popRangeLabel})
          </span>
          <span className="zk-num text-ink-2">Hab {result.habitabilityPct}%</span>
        </div>

        <div className="text-[10px] text-ink-2 mb-2">
          <span className="text-ink-3">Habitability:</span> {result.habitabilityNote}
          {result.isNoHabMalus && (
            <span className="ml-1.5 px-1 py-0.2 rounded-xs bg-accent/20 text-accent border border-accent/40 text-[9.5px]">
              No hab malus
            </span>
          )}
        </div>

        {result.disqualified && result.disqualifyReason && (
          <div className="mb-2 px-2 py-1.5 rounded-sm bg-surface-2 border border-line text-[10px] text-ink-2">
            {result.disqualifyReason}
          </div>
        )}

        <div className="flex flex-wrap gap-1 mb-2.5">
          {result.drivers.map((drv) => (
            <span
              key={drv}
              className="px-1.5 py-0.5 rounded-xs bg-surface-2 border border-line text-[9.5px] text-ink-2"
            >
              {drv}
            </span>
          ))}
        </div>

        {!result.disqualified && (
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] bg-surface-2/80 border border-line rounded-sm p-2 mb-2.5">
            <div className="flex justify-between">
              <span className="text-ink-3">Prod×</span>
              <span className="zk-num text-ink font-semibold">{result.prodMult.toFixed(2)}×</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-3">Pop Est</span>
              <span className="zk-num text-ink">{result.projectedPopFormatted}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-3">Gross</span>
              <span className="zk-num text-ok">{result.grossValue.toFixed(1)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-3">Upkeep</span>
              <span className="zk-num text-ink-2">
                {result.upkeepValue.toFixed(1)} ({result.habPenalty.toFixed(2)}×)
              </span>
            </div>
            <div className="flex justify-between col-span-2 pt-1 border-t border-line">
              <span className="text-ink-3">Net Value</span>
              <span
                className={`zk-num font-semibold ${
                  result.netValue >= 0 ? 'text-ok' : 'text-danger'
                }`}
              >
                {netSign}
                {result.netValue.toFixed(1)} Cr
              </span>
            </div>
          </div>
        )}

        {isColonized ? (
          <div className="text-[10px] text-ink-3 text-center py-1 rounded-sm bg-surface-2 border border-line">
            Colonized &middot; {target.claimInfo?.designation} ({target.claimInfo?.empire.name})
          </div>
        ) : (
          <Button
            variant={result.canSpawn && canSpawnAnyEmpire ? 'accent' : 'secondary'}
            size="sm"
            className="w-full"
            disabled={!result.canSpawn || !canSpawnAnyEmpire}
            icon={<Flag className="size-3.5" />}
            onClick={() => onSpawnHere(target, result)}
          >
            {!canSpawnAnyEmpire
              ? 'No Empire Active'
              : result.disqualified
                ? result.disqualifyReason || 'Disqualified'
                : `Spawn ${displayFocus} (${result.designation})`}
          </Button>
        )}
      </div>
    );
  }
);

ColonizationBreakdownCard.displayName = 'ColonizationBreakdownCard';
