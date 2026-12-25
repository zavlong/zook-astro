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

/** "No signal" readout: icon inside an optical reticle, display title, short guidance. */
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
        <div className="zk-corner-ticks mb-4 size-11 grid place-items-center rounded-md border border-rim bg-fill-1 text-signal shadow-[inset_0_1px_0_var(--zk-spec),0_0_24px_rgb(88_196_255/0.08)] [&_svg]:size-4">
          {icon}
        </div>
      )}
      <h3
        className={cx(
          'font-display font-semibold tracking-[-0.005em] text-ink',
          size === 'page' ? 'text-[17px]' : 'text-[14px]'
        )}
      >
        {title}
      </h3>
      {description && <p className="mt-1.5 text-xs text-ink-2 leading-relaxed max-w-sm">{description}</p>}
      {action && <div className="mt-4 flex items-center gap-2">{action}</div>}
    </div>
  );
}
