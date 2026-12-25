import React from 'react';
import { cx } from '../../core/utils/cx';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** `inline` for drawers/panels, `page` for full content areas. */
  size?: 'inline' | 'page';
  className?: string;
}

export function EmptyState({ icon, title, description, action, size = 'inline', className }: EmptyStateProps) {
  return (
    <div
      className={cx(
        'flex flex-col items-center text-center',
        size === 'page' ? 'py-20 px-6 max-w-md mx-auto' : 'py-8 px-4',
        className
      )}
    >
      {icon && (
        <div className="mb-3 size-9 grid place-items-center rounded-md border border-line-strong text-ink-2 [&_svg]:size-4">
          {icon}
        </div>
      )}
      <h3 className={cx('font-semibold text-ink', size === 'page' ? 'text-[15px]' : 'text-[13px]')}>{title}</h3>
      {description && <p className="mt-1 text-xs text-ink-2 leading-relaxed max-w-sm">{description}</p>}
      {action && <div className="mt-4 flex items-center gap-2">{action}</div>}
    </div>
  );
}
