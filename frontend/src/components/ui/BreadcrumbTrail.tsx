import { ChevronRight } from 'lucide-react';
import { cx } from '../../core/utils/cx';

export type BreadcrumbStatus = 'complete' | 'current' | 'upcoming';

export interface BreadcrumbItem {
  id: string;
  label: string;
  /** Short index such as "01". Rendered in tabular mono. */
  index?: string;
  /** Optional micro-label under the label (e.g. physical scale `10⁵ ly`). */
  meta?: string;
  status: BreadcrumbStatus;
  onSelect?: () => void;
  disabled?: boolean;
  title?: string;
}

export interface BreadcrumbTrailProps {
  items: BreadcrumbItem[];
  'aria-label'?: string;
  className?: string;
}

const STATUS_CLASS: Record<BreadcrumbStatus, string> = {
  current: 'text-ink bg-fill-2 border-accent/30 shadow-[inset_0_1px_0_var(--zk-spec),0_0_18px_rgb(245_184_76/0.10)]',
  complete: 'text-ink-2 border-transparent hover:text-ink hover:bg-fill-2 hover:border-rim',
  upcoming: 'text-ink-3 border-transparent hover:text-ink hover:bg-fill-2 hover:border-rim',
};

/**
 * Ordered stage trail (e.g. 01 Galaxy › 02 Sector › 03 Star System › 04 Surface).
 * The current stage carries a luminous solar beam along the bottom edge of the deck.
 */
export function BreadcrumbTrail({ items, className, ...aria }: BreadcrumbTrailProps) {
  return (
    <nav
      aria-label={aria['aria-label'] ?? 'Breadcrumb'}
      className={cx('min-w-0 h-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', className)}
    >
      <ol className="flex items-center min-w-0 h-full flex-nowrap">
        {items.map((item, i) => {
          const current = item.status === 'current';
          return (
            <li key={item.id} className="relative flex items-center shrink-0 h-full">
              {i > 0 && (
                <ChevronRight
                  aria-hidden
                  className={cx('size-3 mx-0.5 shrink-0', item.status === 'upcoming' ? 'text-ink-3/60' : 'text-ink-3')}
                />
              )}
              <button
                type="button"
                onClick={item.onSelect}
                disabled={item.disabled}
                title={item.title}
                aria-current={current ? 'step' : undefined}
                className={cx(
                  'relative px-1.5 xl:px-2.5 rounded-sm border inline-flex items-center gap-1 xl:gap-2 shrink-0',
                  item.meta ? 'h-8 xl:h-9' : 'h-7',
                  'transition-[color,background-color,border-color,box-shadow] duration-200 cursor-pointer whitespace-nowrap',
                  'disabled:opacity-40 disabled:pointer-events-none',
                  STATUS_CLASS[item.status]
                )}
              >
                {item.index && (
                  <span
                    className={cx(
                      'zk-num text-[10px] font-semibold',
                      current ? 'text-accent [text-shadow:0_0_10px_rgb(245_184_76/0.6)]' : 'text-ink-3'
                    )}
                  >
                    {item.index}
                  </span>
                )}
                <span className="flex flex-col items-start leading-none min-w-0">
                  <span className="font-display text-[10.5px] xl:text-[11.5px] font-semibold uppercase tracking-[0.06em] xl:tracking-[0.09em]">
                    {item.label}
                  </span>
                  {item.meta && (
                    <span className={cx('zk-num mt-1 text-[9.5px] hidden xl:block', current ? 'text-signal' : 'text-ink-3')}>
                      {item.meta}
                    </span>
                  )}
                </span>
              </button>
              {current && (
                <span
                  aria-hidden
                  className={cx(
                    'pointer-events-none absolute right-1.5 bottom-0 h-[2px] rounded-full bg-accent',
                    'shadow-[0_0_10px_var(--zk-accent),0_0_22px_rgb(245_184_76/0.5)]',
                    i > 0 ? 'left-[22px]' : 'left-1.5'
                  )}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
