import { ChevronDown, FlaskConical, Gem, Layers, Package, Wheat, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { formatCompact, formatFixed, formatInt, formatSigned } from '../../core/utils/format';
import { Popover } from '../ui';
import type { ResourceKey, TreasurySnapshot } from './types';

export const RESOURCE_META: Record<ResourceKey, { label: string; short: string; Icon: LucideIcon }> = {
  energy: { label: 'Energy', short: 'NRG', Icon: Zap },
  minerals: { label: 'Minerals', short: 'MIN', Icon: Gem },
  food: { label: 'Food', short: 'FOOD', Icon: Wheat },
  alloys: { label: 'Alloys', short: 'ALY', Icon: Layers },
  consumerGoods: { label: 'Goods', short: 'GDS', Icon: Package },
  research: { label: 'Research', short: 'RES', Icon: FlaskConical },
};

export const RESOURCE_ORDER: ResourceKey[] = ['energy', 'minerals', 'food', 'alloys', 'consumerGoods', 'research'];

export type HudPopoverPlacement = 'below' | 'above';

/** Flips the shared `Popover` panel above its trigger for bottom-docked HUDs. */
export const POPOVER_ABOVE = '!top-auto bottom-full !mt-0 mb-2';

const deltaTone = (n: number) => (n > 0 ? 'text-ok' : n < 0 ? 'text-danger' : 'text-ink-3');

export interface EmpireTreasuryBarProps {
  treasury: TreasurySnapshot;
  colonyCount: number;
  stationCount?: number;
  empireName?: string;
  techLevel?: number;
  /** Where the ledger popover opens (default `below`, for top-center toolbars). */
  popoverPlacement?: HudPopoverPlacement;
  className?: string;
}

/** Single-row glass HUD: six stockpiles with signed net/yr, plus a ledger breakdown popover. */
export function EmpireTreasuryBar({
  treasury,
  colonyCount,
  stationCount,
  empireName,
  techLevel,
  popoverPlacement = 'below',
  className,
}: EmpireTreasuryBarProps) {
  return (
    <div
      role="group"
      aria-label={empireName ? `${empireName} treasury` : 'Empire treasury'}
      className={cx('zk-overlay-panel inline-flex items-center gap-0.5 rounded-md p-1 whitespace-nowrap', className)}
    >
      {RESOURCE_ORDER.map((key) => {
        const { label, Icon } = RESOURCE_META[key];
        const r = treasury[key];
        return (
          <div
            key={key}
            title={`${label}: ${formatInt(r.stockpile)} (${formatSigned(r.net, false)}/yr)`}
            className="flex items-center gap-1.5 h-8 px-2 rounded-sm"
          >
            <Icon aria-hidden className="size-3.5 text-ink-2" />
            <span className="sr-only">{label}</span>
            <span className="zk-num text-[12.5px] font-medium text-ink">{formatCompact(r.stockpile)}</span>
            <span className={cx('zk-num text-[10.5px]', deltaTone(r.net))}>{formatSigned(r.net)}</span>
          </div>
        );
      })}

      <span aria-hidden className="mx-1 h-5 w-px bg-line" />

      <Popover
        label="Treasury ledger"
        width={360}
        align="end"
        panelClassName={popoverPlacement === 'above' ? POPOVER_ABOVE : undefined}
        trigger={({ open, toggle, triggerProps }) => (
          <button
            type="button"
            onClick={toggle}
            {...triggerProps}
            className={cx(
              'inline-flex items-center gap-1.5 h-8 px-2 rounded-sm border text-[11px] cursor-pointer',
              'transition-[color,background-color,border-color] duration-200',
              'focus-visible:outline-none focus-visible:shadow-glow-ice',
              open ? 'bg-fill-2 text-ink border-signal/35' : 'text-ink-2 border-transparent hover:text-ink hover:bg-fill-2'
            )}
          >
            <span className="zk-label !text-inherit">Ledger</span>
            <ChevronDown
              aria-hidden
              className={cx('size-3.5 transition-transform duration-200', open && 'rotate-180')}
            />
          </button>
        )}
      >
        <div className="px-4 pt-3 pb-2 border-b border-line">
          <p className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">
            {empireName ?? 'Empire'} Ledger
          </p>
          <p className="mt-0.5 text-[11px] text-ink-3">
            <span className="zk-num text-ink-2">{formatInt(colonyCount)}</span> colonies
            {stationCount !== undefined && (
              <>
                {' · '}
                <span className="zk-num text-ink-2">{formatInt(stationCount)}</span> stations
              </>
            )}
            {techLevel !== undefined && (
              <>
                {' · '}tech <span className="zk-num text-ink-2">{formatFixed(techLevel, 1)}</span>
              </>
            )}
            {' · per stardate year'}
          </p>
        </div>
        <table className="w-full text-[12px]">
          <thead>
            <tr>
              <th scope="col" className="zk-label px-4 py-1.5 text-left font-medium">
                Resource
              </th>
              <th scope="col" className="zk-label px-2 py-1.5 text-right font-medium">
                Prod
              </th>
              <th scope="col" className="zk-label px-2 py-1.5 text-right font-medium">
                Upkeep
              </th>
              <th scope="col" className="zk-label px-4 py-1.5 text-right font-medium">
                Net
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {RESOURCE_ORDER.map((key) => {
              const { label, Icon } = RESOURCE_META[key];
              const r = treasury[key];
              return (
                <tr key={key}>
                  <th scope="row" className="px-4 py-1.5 text-left font-normal text-ink-2">
                    <span className="inline-flex items-center gap-2">
                      <Icon aria-hidden className="size-3.5" />
                      {label}
                    </span>
                  </th>
                  <td className="zk-num px-2 py-1.5 text-right text-ink">{formatCompact(r.production)}</td>
                  <td className="zk-num px-2 py-1.5 text-right text-ink-3">
                    {r.upkeep > 0 ? `\u2212${formatCompact(r.upkeep)}` : '0'}
                  </td>
                  <td className={cx('zk-num px-4 py-1.5 text-right font-medium', deltaTone(r.net))}>
                    {formatSigned(r.net)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="px-4 py-2 border-t border-line bg-fill-1 text-[10.5px] text-ink-3">
          Server-calculated from colonies, stations and surface prospecting bonuses.
        </p>
      </Popover>
    </div>
  );
}
