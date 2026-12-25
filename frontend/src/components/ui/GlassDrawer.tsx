import React, { useId } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { cx } from '../../core/utils/cx';

export interface GlassDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  /** Tiny uppercase line above the title (module / stage name). */
  eyebrow?: string;
  side?: 'left' | 'right';
  /** CSS width; defaults to var(--zk-drawer-w) (340px). */
  width?: number | string;
  /** Distance from the stage top / bottom (leave room for floating toolbars). */
  offsetTop?: number | string;
  offsetBottom?: number | string;
  /** Header actions rendered left of the collapse button. */
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  /** Show a slim edge tab to re-open the drawer when collapsed. */
  showHandle?: boolean;
  handleLabel?: string;
  /** `collapse` shows a chevron (parameter drawers); `close` shows an X (transient drawers). */
  dismissIcon?: 'collapse' | 'close';
  id?: string;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

const px = (v: number | string | undefined, fallback: string) =>
  v === undefined ? fallback : typeof v === 'number' ? `${v}px` : v;

/**
 * Non-blocking side drawer that floats over a spatial stage.
 * The 3D scene stays interactive; nothing behind it is made inert.
 * Animates with a GPU transform only; collapsed drawers are `inert` (not focusable).
 * Parent must be `position: relative; overflow: hidden` (e.g. `.zk-stage`).
 */
export function GlassDrawer({
  open,
  onOpenChange,
  title,
  eyebrow,
  side = 'right',
  width,
  offsetTop,
  offsetBottom,
  actions,
  footer,
  showHandle = true,
  handleLabel,
  dismissIcon = 'collapse',
  id,
  className,
  bodyClassName,
  children,
}: GlassDrawerProps) {
  const autoId = useId();
  const drawerId = id ?? `drawer-${autoId}`;
  const titleId = `${drawerId}-title`;
  const isLeft = side === 'left';
  const top = px(offsetTop, 'var(--zk-hud-inset)');
  const bottom = px(offsetBottom, 'var(--zk-hud-inset)');
  const hiddenTransform = isLeft ? 'translateX(calc(-100% - 24px))' : 'translateX(calc(100% + 24px))';
  const CollapseIcon = dismissIcon === 'close' ? X : isLeft ? ChevronLeft : ChevronRight;
  const OpenIcon = isLeft ? ChevronRight : ChevronLeft;

  return (
    <>
      <section
        id={drawerId}
        aria-labelledby={titleId}
        data-open={open}
        inert={!open}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onOpenChange(false);
          }
        }}
        className={cx(
          'zk-overlay-panel absolute z-30 flex flex-col overflow-hidden',
          'transition-[transform,opacity] duration-[var(--zk-dur-3)] ease-[var(--zk-ease)] will-change-transform',
          isLeft ? 'left-[var(--zk-hud-inset)]' : 'right-[var(--zk-hud-inset)]',
          !open && 'opacity-0',
          className
        )}
        style={{
          top,
          bottom,
          width: px(width, 'var(--zk-drawer-w)'),
          maxWidth: 'calc(100% - 2 * var(--zk-hud-inset))',
          transform: open ? 'none' : hiddenTransform,
        }}
      >
        <header className="flex items-start gap-2 px-4 pt-3.5 pb-3 zk-hairline-b">
          <div className="min-w-0 flex-1">
            {eyebrow && <div className="zk-label mb-1">{eyebrow}</div>}
            <h2 id={titleId} className="text-[14px] font-semibold text-ink leading-tight truncate">
              {title}
            </h2>
          </div>
          {actions}
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={dismissIcon === 'close' ? 'Close panel' : 'Collapse panel'}
            aria-controls={drawerId}
            aria-expanded={open}
            className="size-7 -mr-1.5 grid place-items-center rounded-sm text-ink-3 hover:text-ink hover:bg-surface-3 cursor-pointer"
          >
            <CollapseIcon className="size-4" />
          </button>
        </header>
        <div className={cx('flex-1 min-h-0 overflow-y-auto px-4 py-3', bodyClassName)}>{children}</div>
        {footer && <footer className="px-4 py-3 border-t border-line flex items-center gap-2">{footer}</footer>}
      </section>

      {showHandle && !open && (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          aria-controls={drawerId}
          aria-expanded={false}
          className={cx(
            'zk-overlay-panel absolute z-30 top-1/2 -translate-y-1/2 flex flex-col items-center gap-2',
            'py-3 px-1 text-ink-2 hover:text-ink cursor-pointer',
            isLeft ? 'left-0 rounded-l-none border-l-0' : 'right-0 rounded-r-none border-r-0'
          )}
        >
          <OpenIcon className="size-3.5" aria-hidden />
          <span className="zk-label [writing-mode:vertical-rl] rotate-180 text-ink-2">
            {handleLabel ?? (typeof title === 'string' ? title : 'Open panel')}
          </span>
        </button>
      )}
    </>
  );
}
