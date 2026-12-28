/**
 * Zook Astro — Compact System Economy Total Summary Card
 *
 * Displays rolled-up `SystemEconomyTotal` metrics (colonies, population,
 * Surplus/Balanced/Deficit status, and separate Production / Upkeep / Net
 * totals across credit value and all 6 resources).
 */

import React from 'react';
import { TrendingUp } from 'lucide-react';
import type { SystemEconomyTotal } from '../../../core/economy';
import { Badge, TelemetryStat } from '../../ui';
import { ResourceFlowTable } from './ResourceFlowTable';

export interface SystemEconomySummaryCardProps {
  economy: SystemEconomyTotal;
  compact?: boolean;
  isLoading?: boolean;
}

export const SystemEconomySummaryCard: React.FC<SystemEconomySummaryCardProps> = React.memo(
  ({ economy, compact = false, isLoading = false }) => {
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

        <div className="p-2 rounded-sm bg-surface-2 border border-line">
          <TelemetryStat
            size="sm"
            label={`Total Population (${economy.colonyCount} ${economy.colonyCount === 1 ? 'colony' : 'colonies'})`}
            value={isLoading ? '…' : economy.totalPopulationFormatted}
          />
        </div>

        <ResourceFlowTable
          production={economy.production}
          upkeep={economy.upkeep}
          net={economy.net}
          grossValue={economy.totalGrossValue}
          upkeepValue={economy.totalUpkeepValue}
          netValue={economy.totalNetValue}
          compact={compact}
        />
      </section>
    );
  }
);

SystemEconomySummaryCard.displayName = 'SystemEconomySummaryCard';
