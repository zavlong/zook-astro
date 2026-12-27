/**
 * Zook Astro — Shared Colony Efficiency Stat Bar
 *
 * Renders the authoritative economy-derived `efficiencyPct` (`0..100`) and
 * `efficiencyRating` (`Optimal` / `High` / `Moderate` / `Low` / `Critical`)
 * from a cached `SpawnedColony` across every colony UI surface.
 */

import React from 'react';
import type { SpawnedColony } from '../../../core/economy';

export interface ColonyEfficiencyBarProps {
  colony: SpawnedColony;
  variant?: 'full' | 'compact';
  className?: string;
}

function getToneClasses(pct: number): { bar: string; text: string } {
  if (pct >= 80) return { bar: 'bg-ok', text: 'text-ok' };
  if (pct >= 60) return { bar: 'bg-signal', text: 'text-signal' };
  if (pct >= 40) return { bar: 'bg-accent', text: 'text-accent' };
  return { bar: 'bg-danger', text: 'text-danger' };
}

export const ColonyEfficiencyBar: React.FC<ColonyEfficiencyBarProps> = React.memo(
  ({ colony, variant = 'full', className = '' }) => {
    const pct = Math.max(0, Math.min(100, Math.round(colony.economy.efficiencyPct)));
    const rating = colony.economy.efficiencyRating;
    const habPct = Math.round(colony.habitability * 100);
    const prodMult = colony.economy.prodMult.toFixed(1);
    const habPenalty = colony.economy.habPenalty.toFixed(2);
    const netSign = colony.economy.netValue >= 0 ? '+' : '';
    const tooltip = `Efficiency ${pct}% (${rating}) · Hab ${habPct}% · Prod ${prodMult}× · Upkeep ${habPenalty}× · Net ${netSign}${colony.economy.netValue.toFixed(1)} Cr`;
    const tone = getToneClasses(pct);

    if (variant === 'compact') {
      return (
        <div
          className={`flex items-center gap-1.5 w-full ${className}`}
          title={tooltip}
          data-testid="colony-efficiency-bar"
        >
          <span className="text-[9.5px] font-mono text-ink-3 shrink-0 uppercase tracking-wide">
            Eff
          </span>
          <div className="h-1 flex-1 min-w-[36px] rounded-full bg-surface-3 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${tone.bar}`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className={`text-[9.5px] font-mono zk-num font-medium shrink-0 ${tone.text}`}>
            {pct}%
          </span>
        </div>
      );
    }

    return (
      <div
        className={`space-y-1 ${className}`}
        title={tooltip}
        data-testid="colony-efficiency-bar"
      >
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-ink-2">Efficiency</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className={`text-[10px] font-mono uppercase tracking-wide ${tone.text}`}>
              {rating}
            </span>
            <span className="text-ink zk-num font-medium">{pct}%</span>
          </div>
        </div>
        <div className="h-1.5 w-full rounded-full bg-surface-3 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${tone.bar}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono text-ink-3 zk-num">
          <span>Prod {prodMult}× · Upkeep {habPenalty}×</span>
          <span>Hab {habPct}%</span>
        </div>
      </div>
    );
  }
);

ColonyEfficiencyBar.displayName = 'ColonyEfficiencyBar';
