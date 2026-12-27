/**
 * Zook Astro — Separate Production, Upkeep & Net Resource Flow Table
 *
 * Reusable across System Economy Summary, Colony Status Modal, Planet Dossier
 * Sovereignty card, and Surface Dossier Telemetry so Production and Upkeep are
 * always shown clearly as separate figures alongside Net flow.
 */

import React from 'react';
import {
  Factory,
  FlaskConical,
  Package,
  Pickaxe,
  Wheat,
  Zap,
} from 'lucide-react';
import type { ResourceBundle } from '../../../core/economy';

export interface ResourceFlowTableProps {
  production: ResourceBundle;
  upkeep: ResourceBundle;
  net: ResourceBundle;
  grossValue: number;
  upkeepValue: number;
  netValue: number;
  compact?: boolean;
  showValueSummary?: boolean;
}

const FLOW_META = [
  { key: 'energy', label: 'Energy', icon: Zap, color: 'text-accent' },
  { key: 'minerals', label: 'Minerals', icon: Pickaxe, color: 'text-ink-2' },
  { key: 'food', label: 'Food', icon: Wheat, color: 'text-ok' },
  { key: 'alloys', label: 'Alloys', icon: Factory, color: 'text-signal' },
  { key: 'consumerGoods', label: 'Goods', icon: Package, color: 'text-ink-2' },
  { key: 'research', label: 'Research', icon: FlaskConical, color: 'text-signal' },
] as const;

function formatAmount(val: number): string {
  const abs = Math.abs(val);
  if (abs < 0.05) return '0';
  if (abs >= 1000) return `${(abs / 1000).toFixed(1)}k`;
  if (abs >= 100) return `${Math.round(abs)}`;
  return `${Math.round(abs * 10) / 10}`;
}

function formatCreditValue(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1000) return `${(abs / 1000).toFixed(2)}k`;
  return abs.toFixed(1);
}

export const ResourceFlowTable: React.FC<ResourceFlowTableProps> = React.memo(
  ({
    production,
    upkeep,
    net,
    grossValue,
    upkeepValue,
    netValue,
    compact = false,
    showValueSummary = true,
  }) => {
    const netTone =
      netValue > 0.05 ? 'text-ok' : netValue < -0.05 ? 'text-danger' : 'text-ink-2';

    return (
      <div className="space-y-1.5 font-mono" data-testid="resource-flow-table">
        {showValueSummary && (
          <div className="grid grid-cols-3 gap-1.5 text-center">
            <div className="rounded-sm bg-surface-2 border border-line py-1 px-1">
              <div className={`${compact ? 'text-[10px]' : 'text-[11px]'} zk-num font-semibold text-ok`}>
                +{formatCreditValue(grossValue)}
              </div>
              <div className="text-[8.5px] uppercase tracking-wider text-ink-3">Production</div>
            </div>
            <div className="rounded-sm bg-surface-2 border border-line py-1 px-1">
              <div className={`${compact ? 'text-[10px]' : 'text-[11px]'} zk-num font-semibold text-danger`}>
                -{formatCreditValue(upkeepValue)}
              </div>
              <div className="text-[8.5px] uppercase tracking-wider text-ink-3">Upkeep</div>
            </div>
            <div className="rounded-sm bg-surface-2 border border-line py-1 px-1">
              <div className={`${compact ? 'text-[10px]' : 'text-[11px]'} zk-num font-semibold ${netTone}`}>
                {netValue > 0.05 ? '+' : netValue < -0.05 ? '-' : ''}
                {formatCreditValue(netValue)}
              </div>
              <div className="text-[8.5px] uppercase tracking-wider text-ink-3">Net</div>
            </div>
          </div>
        )}

        <div className="rounded-sm bg-surface-2 border border-line overflow-hidden">
          <div
            className={`grid grid-cols-[minmax(0,1fr)_minmax(42px,auto)_minmax(42px,auto)_minmax(44px,auto)] gap-1.5 px-2 py-1 border-b border-line bg-surface-3/40 text-[9px] uppercase tracking-wider text-ink-3`}
          >
            <span>Resource</span>
            <span className="text-right text-ok/80">Prod</span>
            <span className="text-right text-danger/80">Upk</span>
            <span className="text-right">Net</span>
          </div>
          <div className="divide-y divide-line/60">
            {FLOW_META.map(({ key, label, icon: Icon, color }) => {
              const p = production[key];
              const u = upkeep[key];
              const n = net[key];
              const hasProd = Math.abs(p) >= 0.05;
              const hasUpk = Math.abs(u) >= 0.05;
              const netColor =
                n > 0.05 ? 'text-ok' : n < -0.05 ? 'text-danger' : 'text-ink-3';
              return (
                <div
                  key={key}
                  title={`${label}: Production +${p.toFixed(1)} · Upkeep -${u.toFixed(1)} · Net ${n >= 0 ? '+' : ''}${n.toFixed(1)}`}
                  className={`grid grid-cols-[minmax(0,1fr)_minmax(42px,auto)_minmax(42px,auto)_minmax(44px,auto)] gap-1.5 items-center px-2 ${
                    compact ? 'py-0.5 text-[10px]' : 'py-1 text-[10.5px]'
                  }`}
                >
                  <span className="text-ink-2 flex items-center gap-1 min-w-0 truncate">
                    <Icon className={`size-3 shrink-0 ${color}`} />
                    <span className="truncate">{label}</span>
                  </span>
                  <span className={`text-right zk-num ${hasProd ? 'text-ok' : 'text-ink-3'}`}>
                    {hasProd ? `+${formatAmount(p)}` : '0'}
                  </span>
                  <span className={`text-right zk-num ${hasUpk ? 'text-danger' : 'text-ink-3'}`}>
                    {hasUpk ? `-${formatAmount(u)}` : '0'}
                  </span>
                  <span className={`text-right zk-num font-medium ${netColor}`}>
                    {n > 0.05 ? '+' : n < -0.05 ? '-' : ''}
                    {formatAmount(n)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }
);

ResourceFlowTable.displayName = 'ResourceFlowTable';
