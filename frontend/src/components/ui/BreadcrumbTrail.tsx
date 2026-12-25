import { ChevronRight } from 'lucide-react';
import { cx } from '../../core/utils/cx';

export type BreadcrumbStatus = 'complete' | 'current' | 'upcoming';

export interface BreadcrumbItem {
  id: string;
  label: string;
  /** Short index such as "01". Rendered in tabular mono. */
  index?: string;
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
  current: 'text-ink bg-surface-3',
  complete: 'text-ink-2 hover:text-ink hover:bg-surface-3',
  upcoming: 'text-ink-3 hover:text-ink hover:bg-surface-3',
};

/** Ordered stage trail (e.g. Galaxy › Sector › Star System › Surface). */
export function BreadcrumbTrail({ items, className, ...aria }: BreadcrumbTrailProps) {
  return (
    <nav aria-label={aria['aria-label'] ?? 'Breadcrumb'} className={cx('min-w-0', className)}>
      <ol className="flex items-center min-w-0">
        {items.map((item, i) => (
          <li key={item.id} className="flex items-center min-w-0">
            {i > 0 && <ChevronRight aria-hidden className="size-3 mx-0.5 text-ink-3 shrink-0" />}
            <button
              type="button"
              onClick={item.onSelect}
              disabled={item.disabled}
              title={item.title}
              aria-current={item.status === 'current' ? 'step' : undefined}
              className={cx(
                'relative h-7 px-2 rounded-xs inline-flex items-center gap-1.5 text-xs font-medium',
                'transition-colors duration-150 cursor-pointer whitespace-nowrap',
                'disabled:opacity-40 disabled:pointer-events-none',
                STATUS_CLASS[item.status]
              )}
            >
              {item.index && (
                <span
                  className={cx(
                    'zk-num text-[10px]',
                    item.status === 'current' ? 'text-accent' : 'text-ink-3'
                  )}
                >
                  {item.index}
                </span>
              )}
              <span className="truncate">{item.label}</span>
              {item.status === 'current' && (
                <span aria-hidden className="absolute left-2 right-2 -bottom-[9px] h-px bg-accent" />
              )}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
