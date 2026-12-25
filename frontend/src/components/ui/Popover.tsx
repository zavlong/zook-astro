import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { cx } from '../../core/utils/cx';

export interface PopoverTriggerState {
  open: boolean;
  toggle: () => void;
  triggerProps: {
    'aria-expanded': boolean;
    'aria-controls': string;
    'aria-haspopup': 'dialog';
  };
}

export interface PopoverProps {
  trigger: (state: PopoverTriggerState) => React.ReactNode;
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
  /** Accessible name of the panel. */
  label: string;
  align?: 'start' | 'end';
  width?: number;
  className?: string;
  panelClassName?: string;
}

/**
 * Anchored flyout (menus, switchers, help). Light-dismisses on outside press and Esc.
 * Lives in normal flow (absolute under its trigger) so it never needs portal plumbing;
 * do not place it inside `overflow: hidden` containers.
 */
export function Popover({
  trigger,
  children,
  label,
  align = 'end',
  width = 280,
  className,
  panelClassName,
}: PopoverProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const close = useCallback(() => setOpen(false), []);
  const toggle = useCallback(() => setOpen((v) => !v), []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      wrapRef.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className={cx('relative', className)}>
      {trigger({
        open,
        toggle,
        triggerProps: { 'aria-expanded': open, 'aria-controls': panelId, 'aria-haspopup': 'dialog' },
      })}
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={label}
          className={cx(
            'zk-fade-up zk-glass-strong absolute top-full mt-2 z-50 rounded-md',
            'text-ink overflow-hidden',
            align === 'end' ? 'right-0' : 'left-0',
            panelClassName
          )}
          style={{ width }}
        >
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  );
}

/** Row inside a Popover menu. */
export function PopoverItem({
  icon,
  children,
  hint,
  active,
  className,
  ...rest
}: React.ComponentPropsWithRef<'button'> & { icon?: React.ReactNode; hint?: React.ReactNode; active?: boolean }) {
  return (
    <button
      type="button"
      aria-current={active || undefined}
      className={cx(
        'w-full flex items-center gap-2.5 px-3 h-8 text-left text-[13px] cursor-pointer transition-colors',
        'text-ink-2 hover:text-ink hover:bg-fill-2 aria-[current]:text-ink aria-[current]:bg-fill-1',
        'aria-[current]:shadow-[inset_2px_0_0_var(--zk-accent)] [&_svg]:size-3.5 [&_svg]:shrink-0',
        className
      )}
      {...rest}
    >
      {icon}
      <span className="flex-1 min-w-0 truncate">{children}</span>
      {hint && <span className="text-[11px] text-ink-3 shrink-0">{hint}</span>}
    </button>
  );
}
