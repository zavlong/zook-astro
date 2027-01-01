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
 * The ONE top telemetry deck of the application (52px smoked-obsidian glass).
 * Never stack a second header above a stage; module-specific controls go into
 * floating toolbars or GlassDrawers inside the stage.
 * The glass lives on a backing layer (not the header itself) so popovers opened
 * from the deck keep their own real backdrop blur.
 */
export function CommandBar({ leading, nav, trailing, className }: CommandBarProps) {
  return (
    <header
      className={cx(
        'relative isolate z-40 shrink-0 flex items-center gap-3 px-3.5',
        'h-[var(--zk-commandbar-h)]',
        className
      )}
    >
      <span
        aria-hidden
        className={cx(
          'pointer-events-none absolute inset-0 -z-10 border-b border-rim',
          'backdrop-blur-[24px] backdrop-saturate-[1.75]',
          'shadow-[inset_0_1px_0_var(--zk-spec),0_10px_40px_-12px_var(--zk-shade)]'
        )}
        style={{
          background: 'linear-gradient(180deg, rgb(255 255 255 / 0.05), transparent 60%), var(--zk-glass)',
        }}
      />
      {/* Ice-cyan luminous base hairline. */}
      <span aria-hidden className="zk-hairline-glow pointer-events-none absolute inset-x-0 -bottom-px opacity-60" />
      {leading && <div className="flex items-center gap-2 shrink-0">{leading}</div>}
      <div className="flex-1 min-w-0 h-full flex items-center gap-3">{nav}</div>
      {trailing && <div className="flex items-center gap-1 shrink-0">{trailing}</div>}
    </header>
  );
}

export function CommandBarDivider({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cx('h-5 w-px shrink-0 bg-[linear-gradient(180deg,transparent,var(--zk-line-strong),transparent)]', className)}
    />
  );
}

export function CommandBarLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cx('zk-label shrink-0', className)}>{children}</span>;
}
