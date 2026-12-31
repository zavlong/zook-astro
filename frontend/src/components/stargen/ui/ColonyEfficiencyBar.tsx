/**
 * Zook Astro — Shared Colony Efficiency & Causal Factor Bars
 *
 * Renders the authoritative economy-derived `efficiencyPct` (`0..100`),
 * `efficiencyRating`, and the four underlying causal input bars
 * (Habitability, Resources, Population, Technology) from a cached
 * `SpawnedColony` across every colony UI surface.
 */

import React from 'react';
import { CircleDot, Compass, Flame, FlaskConical, Mountain, Snowflake, Sparkles, Waves } from 'lucide-react';
import type { SpawnedColony } from '../../../core/economy';
import { Badge } from '../../ui';

export interface ProspectingBonusBadgeItem {
  featureType: string;
  bonusTarget: string;
  bonusPct: number;
}

export interface ColonyEfficiencyBarProps {
  colony: SpawnedColony;
  variant?: 'full' | 'compact';
  prospectingBonuses?: ProspectingBonusBadgeItem[];
  className?: string;
}

const AMBER_BONUS_TARGETS = new Set(['mining', 'energy', 'alloys', 'food', 'minerals']);

function titleCaseToken(raw: string): string {
  return raw
    .trim()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

function formatProspectingBonusLabel(item: ProspectingBonusBadgeItem): string {
  const pct = Math.round(item.bonusPct);
  const sign = pct >= 0 ? '+' : '';
  return `${titleCaseToken(item.featureType)} ${sign}${pct}% ${titleCaseToken(item.bonusTarget)}`;
}

function getProspectingTone(bonusTarget: string): 'accent' | 'signal' {
  return AMBER_BONUS_TARGETS.has(bonusTarget.trim().toLowerCase()) ? 'accent' : 'signal';
}

function getProspectingIcon(featureType: string): React.ReactNode {
  switch (featureType.trim().toLowerCase()) {
    case 'volcano':
      return <Flame className="size-3" aria-hidden />;
    case 'reef':
      return <Waves className="size-3" aria-hidden />;
    case 'ice_cliff':
      return <Snowflake className="size-3" aria-hidden />;
    case 'hydrothermal':
      return <FlaskConical className="size-3" aria-hidden />;
    case 'crater':
      return <Mountain className="size-3" aria-hidden />;
    case 'ring':
      return <CircleDot className="size-3" aria-hidden />;
    case 'landmark':
      return <Compass className="size-3" aria-hidden />;
    default:
      return <Sparkles className="size-3" aria-hidden />;
  }
}

function ProspectingBonusBadges({
  bonuses,
  compact,
}: {
  bonuses?: ProspectingBonusBadgeItem[];
  compact: boolean;
}) {
  if (!bonuses || bonuses.length === 0) return null;
  return (
    <div
      className={compact ? 'flex flex-wrap gap-1 pt-0.5' : 'flex flex-wrap gap-1.5 pt-1'}
      data-testid="colony-prospecting-bonuses"
    >
      {bonuses.map((bonus, idx) => {
        const label = formatProspectingBonusLabel(bonus);
        const tone = getProspectingTone(bonus.bonusTarget);
        return (
          <Badge
            key={`${bonus.featureType}-${bonus.bonusTarget}-${idx}`}
            tone={tone}
            variant="soft"
            title={`Prospecting bonus: ${label}`}
            className={compact ? '!text-[9px] !py-0.5 !px-1.5 zk-num' : '!text-[10px] zk-num'}
          >
            {getProspectingIcon(bonus.featureType)}
            <span>{label}</span>
          </Badge>
        );
      })}
    </div>
  );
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
  ({ colony, variant = 'full', prospectingBonuses, className = '' }) => {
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
    const tooltip = `Efficiency ${pct}% (${rating}) · Hab ${habPct}% · Res ${resPct}% (${f.resourceLabel}) · Pop ${colony.populationFormatted} · Tech ${techMult}× · Net ${netStr}`;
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
          <ProspectingBonusBadges bonuses={prospectingBonuses} compact />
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
        <ProspectingBonusBadges bonuses={prospectingBonuses} compact={false} />
      </div>
    );
  }
);

ColonyEfficiencyBar.displayName = 'ColonyEfficiencyBar';
