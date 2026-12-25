import React from 'react';
import { cx } from '../../core/utils/cx';

export interface CommandBarProps {
  /** Brand / home affordance. */
  leading?: React.ReactNode;
  /** Primary navigation (pipeline breadcrumb, sandboxes). */
  nav?: React.ReactNode;
  /** Global actions (workspace, sync, help, appearance, account). */
  trailing?: React.ReactNode;
  className?: string;
}

/**
 * The ONE top bar of the application (44px). Never stack a second header above a stage;
 * module-specific controls go into floating toolbars or GlassDrawers inside the stage.
 */
export function CommandBar({ leading, nav, trailing, className }: CommandBarProps) {
  return (
    <header
      className={cx(
        'relative z-40 shrink-0 flex items-center gap-3 px-3',
        'h-[var(--zk-commandbar-h)] bg-surface-1 border-b border-line',
        className
      )}
    >
      {leading && <div className="flex items-center gap-2 shrink-0">{leading}</div>}
      <div className="flex-1 min-w-0 flex items-center gap-3">{nav}</div>
      {trailing && <div className="flex items-center gap-1 shrink-0">{trailing}</div>}
    </header>
  );
}

export function CommandBarDivider({ className }: { className?: string }) {
  return <span aria-hidden className={cx('h-4 w-px bg-line-strong shrink-0', className)} />;
}

export function CommandBarLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cx('zk-label shrink-0', className)}>{children}</span>;
}
