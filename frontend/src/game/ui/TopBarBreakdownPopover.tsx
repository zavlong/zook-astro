/**
 * Zook Astro: Early Space Age — Top Bar Breakdown Popover
 *
 * Renders the grouped-by-tile-type Income & Expense Breakdown popover for
 * both resources and the 5 research fields (hover preview or click-pinned).
 */

import { X } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { RESEARCH_FIELD_META, RESOURCE_META } from '../sim/catalog';
import type { ResourceFlowBreakdown } from '../sim/economyTick';
import type { DepotStockpileRow } from '../sim/localLogistics';
import type { GameResourceKey, ResearchField } from '../sim/types';
import { ResearchIcon, ResourceIcon, TIER_LABEL } from './ResourceIcons';

export type ActiveTopBarStat =
  | { kind: 'resource'; key: GameResourceKey; centerX: number; bottomY: number }
  | { kind: 'research'; key: ResearchField; centerX: number; bottomY: number };

export interface TopBarBreakdownPopoverProps {
  active: ActiveTopBarStat;
  pinned: boolean;
  breakdown: ResourceFlowBreakdown;
  stockpile?: number;
  reservePct?: number;
  depots?: DepotStockpileRow[];
  scopeLabel?: string;
  isZeroLocal?: boolean;
  popoverRef: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
}

function fmt(n: number): string {
  return n.toFixed(Math.abs(n) >= 10 ? 1 : 2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
}

export function TopBarBreakdownPopover({
  active,
  pinned,
  breakdown,
  stockpile,
  reservePct,
  depots,
  scopeLabel,
  isZeroLocal,
  popoverRef,
  onClose,
}: TopBarBreakdownPopoverProps) {
  const isResource = active.kind === 'resource';
  const label = isResource
    ? RESOURCE_META[active.key].label
    : RESEARCH_FIELD_META[active.key].label;
  const subLabel = isResource
    ? `${TIER_LABEL[RESOURCE_META[active.key].tier]} · Stock ${(stockpile ?? 0).toFixed(1)}${
        reservePct !== undefined ? ` · Res ${reservePct}%` : ''
      }`
    : 'Research · Monthly Output';

  const popW = 280;
  const maxLeft = typeof window !== 'undefined' ? Math.max(12, window.innerWidth - popW - 12) : 600;
  const left = Math.min(maxLeft, Math.max(12, active.centerX - popW / 2));

  return (
    <div
      ref={popoverRef}
      role="region"
      aria-label={`${label} income and expense breakdown`}
      style={{ left, top: active.bottomY + 6, width: popW }}
      className="pointer-events-auto fixed z-50 zk-glass rounded-md border border-rim/95 bg-[rgb(6_10_18/0.94)] backdrop-blur-md shadow-zk-2 overflow-hidden text-[10px]"
    >
      <div className="px-2.5 py-2 border-b border-line flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {isResource ? (
            <ResourceIcon resource={active.key} size={15} />
          ) : (
            <ResearchIcon field={active.key} size={15} />
          )}
          <div className="min-w-0">
            <div className="font-display text-[12px] font-semibold text-ink leading-tight truncate">
              {label}
            </div>
            <div className="font-mono text-[8.5px] text-ink-3 uppercase">
              {subLabel}
            </div>
          </div>
        </div>
        {pinned && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close breakdown"
            className="size-5 rounded-xs flex items-center justify-center text-ink-3 hover:text-ink hover:bg-fill-2 cursor-pointer shrink-0"
          >
            <X className="size-3" />
          </button>
        )}
      </div>

      <div className="max-h-[260px] overflow-y-auto px-2.5 py-2 flex flex-col gap-2 font-mono">
        {isResource && scopeLabel && (
          <div className="rounded-xs border border-signal/35 bg-signal/10 px-1.5 py-1 text-[8.5px] text-signal leading-tight">
            {scopeLabel}
          </div>
        )}
        {isZeroLocal && (
          <div className="rounded-xs border border-warn/45 bg-warn/12 px-1.5 py-1 text-[8.5px] text-warn leading-tight">
            Unsupplied depot (0 local stock) — colonies must be directly supplied by freighter or local extraction.
          </div>
        )}
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center justify-between text-[9px] uppercase tracking-[0.05em] text-ok border-b border-line/60 pb-0.5">
            <span>Income</span>
            <span className="zk-num">+{fmt(breakdown.totalIncome)}</span>
          </div>
          {breakdown.incomes.length > 0 ? (
            breakdown.incomes.map((row, idx) => (
              <div key={`in-${idx}`} className="flex items-center justify-between gap-2 py-0.5 text-[9.5px]">
                <span className="text-ink-2 truncate">
                  {row.source}
                  {row.detail ? <span className="text-ink-3 ml-1">({row.detail})</span> : null}
                </span>
                <span className="text-ok zk-num shrink-0">+{fmt(row.amount)}</span>
              </div>
            ))
          ) : (
            <div className="text-[9.5px] text-ink-3 py-0.5">None</div>
          )}
        </div>

        {isResource && (
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[9px] uppercase tracking-[0.05em] text-danger border-b border-line/60 pb-0.5">
              <span>Expenses</span>
              <span className="zk-num">-{fmt(breakdown.totalExpense)}</span>
            </div>
            {breakdown.expenses.length > 0 ? (
              breakdown.expenses.map((row, idx) => (
                <div key={`ex-${idx}`} className="flex items-center justify-between gap-2 py-0.5 text-[9.5px]">
                  <span className="text-ink-2 truncate">
                    {row.source}
                    {row.detail ? <span className="text-ink-3 ml-1">({row.detail})</span> : null}
                  </span>
                  <span className="text-danger zk-num shrink-0">-{fmt(row.amount)}</span>
                </div>
              ))
            ) : (
              <div className="text-[9.5px] text-ink-3 py-0.5">None</div>
            )}
          </div>
        )}

        {isResource && depots && depots.length > 0 && (
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[9px] uppercase tracking-[0.05em] text-signal border-b border-line/60 pb-0.5">
              <span>Stockpiles by Depot</span>
              <span className="zk-num">{depots.length}</span>
            </div>
            {depots.slice(0, 8).map((d) => (
              <div key={d.depotKey} className="flex items-center justify-between gap-2 py-0.5 text-[9.5px]">
                <span className="text-ink-2 truncate">
                  {d.label}
                  {d.isIsolated ? (
                    <span className="text-warn ml-1 text-[8px]">(Isolated)</span>
                  ) : d.isOrbital ? (
                    <span className="text-signal ml-1 text-[8px]">(Orbit)</span>
                  ) : null}
                </span>
                <span className="text-ink zk-num shrink-0">{fmt(d.amount)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="px-2.5 py-1.5 border-t border-line bg-fill-1/60 flex items-center justify-between font-mono text-[10px]">
        <span className="text-ink-3 uppercase text-[9px]">
          {isResource ? 'Net / Month' : 'Total / Month'}
        </span>
        <span
          className={cx(
            'font-semibold zk-num',
            breakdown.net > 0.05 ? 'text-ok' : breakdown.net < -0.05 ? 'text-danger' : 'text-ink-2'
          )}
        >
          {breakdown.net > 0.05 ? '+' : ''}
          {fmt(breakdown.net)}
        </span>
      </div>
    </div>
  );
}
