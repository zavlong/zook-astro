/**
 * Zook Astro — Shared Colony Efficiency & Causal Factor Bars
 *
 * Renders the authoritative economy-derived `efficiencyPct` (`0..100`),
 * `efficiencyRating`, and the four underlying causal input bars
 * (Habitability, Resources, Population, Technology) from a cached
 * `SpawnedColony` across every colony UI surface.
 */

import React from 'react';
import {
  formatResourceDeficitNames,
  type SpawnedColony,
} from '../../../core/economy';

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
    const f = colony.economy.efficiencyFactors;
    const habPct = clampPct(f.habitabilityPct);
    const resPct = clampPct(f.resourcesPct);
    const popPct = clampPct(f.populationPct);
    const techPct = clampPct(f.technologyPct);
    const prodMult = colony.economy.prodMult.toFixed(1);
    const habPenalty = colony.economy.habPenalty.toFixed(2);
    const techMult = colony.economy.techMult.toFixed(2);
    const netSign = colony.economy.netValue >= 0 ? '+' : '';
    const netStr = `${netSign}${colony.economy.netValue.toFixed(1)} Cr`;
    const deficitPct = colony.economy.systemDeficitPenaltyPct ?? 0;
    const deficitRes = colony.economy.systemDeficitResources ?? [];
    const baseEffPct = clampPct(colony.economy.baseEfficiencyPct ?? pct);
    const deficitNote =
      deficitPct > 0
        ? ` · System Deficit -${deficitPct}% (${formatResourceDeficitNames(deficitRes)})`
        : '';
    const tooltip = `Efficiency ${pct}% (${rating})${deficitNote} · Hab ${habPct}% · Res ${resPct}% (${f.resourceLabel}) · Pop ${colony.populationFormatted} · Tech ${techMult}× · Net ${netStr}`;
    const tone = getToneClasses(pct);

    const factors = [
      {
        key: 'hab',
        label: 'Habitability',
        shortLabel: 'Hab',
        pct: habPct,
        detail: `${habPenalty}× upk`,
        title: `Habitability: ${habPct}% · Upkeep penalty ${habPenalty}×`,
      },
      {
        key: 'res',
        label: 'Resources',
        shortLabel: 'Res',
        pct: resPct,
        detail: f.resourceLabel,
        title: `Planetary Resources: ${resPct}% (${f.resourceLabel}) · Prod ${prodMult}×`,
      },
      {
        key: 'pop',
        label: 'Population',
        shortLabel: 'Pop',
        pct: popPct,
        detail: colony.populationFormatted,
        title: `Population Workforce: ${colony.populationFormatted} (${popPct}% of role scale)`,
      },
      {
        key: 'tech',
        label: 'Technology',
        shortLabel: 'Tech',
        pct: techPct,
        detail: `${techMult}×`,
        title: `Technology Level: ${techPct}% · Output multiplier ${techMult}×`,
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
              {deficitPct > 0 && (
                <span className="text-danger ml-0.5">(-{deficitPct}%)</span>
              )}
            </span>
          </div>

          <div
            className="grid grid-cols-2 gap-x-2 gap-y-1 pl-1"
            data-testid="colony-efficiency-factors"
          >
            {factors.map((item) => {
              const ft = getToneClasses(item.pct);
              return (
                <div key={item.key} className="space-y-0.5 min-w-0" title={item.title}>
                  <div className="flex items-center justify-between gap-0.5 text-[8.5px] font-mono leading-none">
                    <span className="text-ink-3 uppercase truncate">{item.shortLabel}</span>
                    <span className={`zk-num shrink-0 ${ft.text}`}>{item.pct}%</span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-surface-3 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${ft.bar}`}
                      style={{ width: `${item.pct}%` }}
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

        {deficitPct > 0 && (
          <div
            data-testid="colony-system-deficit-warning"
            className="px-1.5 py-1 rounded-sm bg-danger/10 border border-danger/40 text-[10px] font-mono text-danger flex items-center justify-between gap-2"
          >
            <span className="truncate">
              System Deficit &middot; -{deficitPct}% ({formatResourceDeficitNames(deficitRes)})
            </span>
            <span className="zk-num shrink-0">
              {baseEffPct}% &rarr; {pct}%
            </span>
          </div>
        )}

        <div
          className="pl-2 border-l border-line/70 space-y-1.5 pt-0.5"
          data-testid="colony-efficiency-factors"
        >
          {factors.map((item) => {
            const ft = getToneClasses(item.pct);
            return (
              <div key={item.key} className="space-y-0.5" title={item.title}>
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                  <span className="text-ink-2 truncate">{item.label}</span>
                  <div className="flex items-center gap-1.5 shrink-0 zk-num">
                    <span className="text-ink-3">{item.detail}</span>
                    <span className={`font-medium ${ft.text}`}>{item.pct}%</span>
                  </div>
                </div>
                <div className="h-1 w-full rounded-full bg-surface-3 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${ft.bar}`}
                    style={{ width: `${item.pct}%` }}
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
