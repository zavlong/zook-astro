/**
 * Zook Astro — Shared Colony Efficiency & Factor Breakdown Stat Bars
 *
 * Renders the authoritative economy-derived `efficiencyPct` (`0..100`),
 * `efficiencyRating`, and the three underlying factor bars (Environment 50%,
 * Upkeep 25%, Net Return 25%) from a cached `SpawnedColony` across every
 * colony UI surface.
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

function clampPct(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export const ColonyEfficiencyBar: React.FC<ColonyEfficiencyBarProps> = React.memo(
  ({ colony, variant = 'full', className = '' }) => {
    const pct = clampPct(colony.economy.efficiencyPct);
    const rating = colony.economy.efficiencyRating;
    const habPct = clampPct(colony.habitability * 100);
    const prodMult = colony.economy.prodMult.toFixed(1);
    const habPenalty = colony.economy.habPenalty.toFixed(2);
    const netSign = colony.economy.netValue >= 0 ? '+' : '';
    const netStr = `${netSign}${colony.economy.netValue.toFixed(1)} Cr`;
    const tooltip = `Efficiency ${pct}% (${rating}) · Hab ${habPct}% · Prod ${prodMult}× · Upkeep ${habPenalty}× · Net ${netStr}`;
    const tone = getToneClasses(pct);

    const factors = [
      {
        key: 'env',
        label: 'Environment',
        shortLabel: 'Env',
        weight: '50%',
        pct: clampPct(colony.economy.efficiencyFactors.environmentPct),
        detail: `${prodMult}×`,
        title: `Environment suitability (50% weight): ${clampPct(colony.economy.efficiencyFactors.environmentPct)}% · Prod ${prodMult}×`,
      },
      {
        key: 'upkeep',
        label: 'Upkeep',
        shortLabel: 'Upk',
        weight: '25%',
        pct: clampPct(colony.economy.efficiencyFactors.upkeepPct),
        detail: `${habPenalty}×`,
        title: `Upkeep overhead efficiency (25% weight): ${clampPct(colony.economy.efficiencyFactors.upkeepPct)}% · Penalty ${habPenalty}× · Hab ${habPct}%`,
      },
      {
        key: 'net',
        label: 'Net Return',
        shortLabel: 'Net',
        weight: '25%',
        pct: clampPct(colony.economy.efficiencyFactors.netMarginPct),
        detail: netStr,
        title: `Net credit margin (25% weight): ${clampPct(colony.economy.efficiencyFactors.netMarginPct)}% · Net ${netStr}`,
      },
    ];

    if (variant === 'compact') {
      return (
        <div
          className={`space-y-1 w-full ${className}`}
          title={tooltip}
          data-testid="colony-efficiency-bar"
        >
          <div className="flex items-center gap-1.5 w-full">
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

          <div
            className="grid grid-cols-3 gap-1.5 pl-1"
            data-testid="colony-efficiency-factors"
          >
            {factors.map((f) => {
              const ft = getToneClasses(f.pct);
              return (
                <div key={f.key} className="space-y-0.5 min-w-0" title={f.title}>
                  <div className="flex items-center justify-between gap-0.5 text-[8.5px] font-mono leading-none">
                    <span className="text-ink-3 uppercase truncate">{f.shortLabel}</span>
                    <span className={`zk-num shrink-0 ${ft.text}`}>{f.pct}%</span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-surface-3 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${ft.bar}`}
                      style={{ width: `${f.pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    return (
      <div
        className={`space-y-2 ${className}`}
        title={tooltip}
        data-testid="colony-efficiency-bar"
      >
        <div className="space-y-1">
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
        </div>

        <div
          className="pl-2 border-l border-line/70 space-y-1.5 pt-0.5"
          data-testid="colony-efficiency-factors"
        >
          {factors.map((f) => {
            const ft = getToneClasses(f.pct);
            return (
              <div key={f.key} className="space-y-0.5" title={f.title}>
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                  <span className="text-ink-2 truncate">
                    {f.label}{' '}
                    <span className="text-ink-3">({f.weight})</span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0 zk-num">
                    <span className="text-ink-3">{f.detail}</span>
                    <span className={`font-medium ${ft.text}`}>{f.pct}%</span>
                  </div>
                </div>
                <div className="h-1 w-full rounded-full bg-surface-3 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${ft.bar}`}
                    style={{ width: `${f.pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }
);

ColonyEfficiencyBar.displayName = 'ColonyEfficiencyBar';
