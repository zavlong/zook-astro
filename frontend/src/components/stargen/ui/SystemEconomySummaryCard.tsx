/**
 * Zook Astro — Compact System Economy Total Summary Card
 *
 * Displays rolled-up `SystemEconomyTotal` metrics (colonies, population, gross/net
 * value, Surplus/Balanced/Deficit status, and 6-resource monthly net flows).
 */

import React from 'react';
import {
  Factory,
  FlaskConical,
  Package,
  Pickaxe,
  TrendingUp,
  Wheat,
  Zap,
} from 'lucide-react';
import type { SystemEconomyTotal } from '../../../core/economy';
import { Badge, TelemetryStat } from '../../ui';

export interface SystemEconomySummaryCardProps {
  economy: SystemEconomyTotal;
  compact?: boolean;
}

function formatFlow(val: number): string {
  const rounded = Math.abs(val) >= 100 ? Math.round(val) : Math.round(val * 10) / 10;
  return `${rounded >= 0 ? '+' : ''}${rounded}`;
}

function formatValue(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(2)}k`;
  return `${sign}${abs.toFixed(1)}`;
}

const FLOW_META = [
  { key: 'energy', label: 'Energy', icon: Zap, color: 'text-accent' },
  { key: 'minerals', label: 'Minerals', icon: Pickaxe, color: 'text-ink-2' },
  { key: 'food', label: 'Food', icon: Wheat, color: 'text-ok' },
  { key: 'alloys', label: 'Alloys', icon: Factory, color: 'text-signal' },
  { key: 'consumerGoods', label: 'Goods', icon: Package, color: 'text-ink-2' },
  { key: 'research', label: 'Research', icon: FlaskConical, color: 'text-signal' },
] as const;

export const SystemEconomySummaryCard: React.FC<SystemEconomySummaryCardProps> = React.memo(
  ({ economy, compact = false }) => {
    if (economy.colonyCount <= 0) return null;

    const badgeTone =
      economy.balanceLabel === 'Surplus'
        ? 'ok'
        : economy.balanceLabel === 'Deficit'
          ? 'danger'
          : 'neutral';

    return (
      <section
        className={`pt-3 border-t border-line flex flex-col gap-2 text-xs font-mono ${compact ? 'px-0.5' : ''}`}
        data-testid="system-economy-summary"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="zk-label flex items-center gap-1.5 text-ink-2">
            <TrendingUp className="size-3 text-accent" />
            System Economy
          </span>
          <Badge tone={badgeTone} variant="soft">
            {economy.balanceLabel}
          </Badge>
        </div>

        <div className="grid grid-cols-2 gap-2 p-2 rounded-sm bg-surface-2 border border-line">
          <TelemetryStat
            size="sm"
            label={`Pop (${economy.colonyCount} ${economy.colonyCount === 1 ? 'colony' : 'colonies'})`}
            value={economy.totalPopulationFormatted}
          />
          <TelemetryStat
            size="sm"
            label="Gross / Net"
            tone={economy.totalNetValue >= 0 ? 'ok' : 'danger'}
            value={`${formatValue(economy.totalGrossValue)} / ${economy.totalNetValue >= 0 ? '+' : ''}${formatValue(economy.totalNetValue)}`}
          />
        </div>

        <div className="grid grid-cols-2 gap-1">
          {FLOW_META.map(({ key, label, icon: Icon, color }) => {
            const netVal = economy.net[key];
            const prodVal = economy.production[key];
            const upkVal = economy.upkeep[key];
            return (
              <div
                key={key}
                title={`${label}: Prod ${prodVal.toFixed(1)} − Upkeep ${upkVal.toFixed(1)} = ${netVal.toFixed(1)}`}
                className="rounded-sm bg-surface-2 border border-line px-2 py-1 flex items-center justify-between gap-1 text-[10px]"
              >
                <span className="text-ink-2 flex items-center gap-1 truncate">
                  <Icon className={`size-3 shrink-0 ${color}`} />
                  <span className="truncate">{label}</span>
                </span>
                <span
                  className={`zk-num font-medium shrink-0 ${
                    netVal > 0 ? 'text-ok' : netVal < 0 ? 'text-danger' : 'text-ink-3'
                  }`}
                >
                  {formatFlow(netVal)}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    );
  }
);

SystemEconomySummaryCard.displayName = 'SystemEconomySummaryCard';
