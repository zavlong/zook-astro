import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { cx } from '../../core/utils/cx';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  footer?: React.ReactNode;
  /** Max width in px. */
  width?: number;
  /** Allow Esc / click-outside dismissal (default true). */
  dismissible?: boolean;
  className?: string;
  children?: React.ReactNode;
}

const CLOSED_BY_ANY = { closedby: 'any' } as Record<string, string>;

/**
 * Blocking modal built on native <dialog>.showModal(): inert page, focus containment,
 * Esc handling and focus return come from the browser.
 * Use ONLY for short blocking decisions (auth, confirm, destructive). Parameter editing
 * belongs in a non-blocking GlassDrawer.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  footer,
  width = 440,
  dismissible = true,
  className,
  children,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedOutside = useRef(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  const isOutside = (e: React.PointerEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return false;
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      {...(dismissible ? CLOSED_BY_ANY : {})}
      onClose={onClose}
      onCancel={(e) => {
        if (!dismissible) e.preventDefault();
      }}
      onPointerDown={(e) => {
        pressedOutside.current = isOutside(e);
      }}
      onPointerUp={(e) => {
        // Light-dismiss fallback for engines without `closedby`.
        if (dismissible && pressedOutside.current && isOutside(e)) ref.current?.close();
      }}
      className={cx(
        'zk-glass-strong zk-corner-ticks m-auto p-0 text-ink rounded-lg',
        'w-[min(92vw,var(--zk-dialog-w))] max-h-[88vh] overflow-hidden',
        'open:flex open:flex-col',
        className
      )}
      style={{ ['--zk-dialog-w' as string]: `${width}px` }}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-8 top-0 h-px bg-[linear-gradient(90deg,transparent,rgb(245_184_76/0.6),transparent)]"
      />
      <header className="flex items-start gap-3 px-5 pt-5 pb-3">
        <div className="flex-1 min-w-0">
          <h1 id={titleId} className="font-display text-[17px] font-semibold tracking-[-0.01em] leading-tight">
            {title}
          </h1>
          {description && <p className="mt-1 text-[13px] text-ink-2 leading-snug">{description}</p>}
        </div>
        {dismissible && (
          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label="Close"
            className="size-7 -mr-1.5 -mt-1 grid place-items-center rounded-sm border border-transparent text-ink-3 hover:text-ink hover:bg-fill-2 hover:border-rim cursor-pointer transition-colors"
          >
            <X className="size-4" />
          </button>
        )}
      </header>
      {children && <div className="px-5 pb-4 overflow-y-auto min-h-0">{children}</div>}
      {footer && (
        <footer className="px-5 py-3 border-t border-line bg-fill-1 flex items-center justify-end gap-2">
          {footer}
        </footer>
      )}
    </dialog>
  );
}
