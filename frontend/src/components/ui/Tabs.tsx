import React, { useRef } from 'react';
import { cx } from '../../core/utils/cx';

export interface TabItem<T extends string> {
  id: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  disabled?: boolean;
}

export interface TabsProps<T extends string> {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  /** `segmented` for toolbars/drawers; `underline` for page-level sections. */
  variant?: 'segmented' | 'underline';
  size?: 'sm' | 'md';
  'aria-label': string;
  className?: string;
  /** Prefix for tab/panel ids so callers can wire `aria-controls`. */
  idPrefix?: string;
}

/** Accessible tablist with roving focus (←/→/Home/End). Render panels yourself. */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  variant = 'segmented',
  size = 'sm',
  className,
  idPrefix,
  ...aria
}: TabsProps<T>) {
  const listRef = useRef<HTMLDivElement>(null);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const enabled = items.filter((t) => !t.disabled);
    const idx = enabled.findIndex((t) => t.id === value);
    let next = -1;
    if (e.key === 'ArrowRight') next = (idx + 1) % enabled.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + enabled.length) % enabled.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = enabled.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(enabled[next].id);
    const btn = listRef.current?.querySelector<HTMLButtonElement>(`[data-tab="${enabled[next].id}"]`);
    btn?.focus();
  };

  const segmented = variant === 'segmented';

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={aria['aria-label']}
      onKeyDown={onKeyDown}
      className={cx(
        segmented
          ? 'inline-flex items-center gap-0.5 p-0.5 rounded-sm bg-fill-1 border border-rim shadow-[inset_0_1px_2px_rgb(0_0_0/0.25)]'
          : 'flex items-center gap-6 border-b border-line',
        className
      )}
    >
      {items.map((t) => {
        const selected = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            data-tab={t.id}
            id={idPrefix ? `${idPrefix}-tab-${t.id}` : undefined}
            aria-controls={idPrefix ? `${idPrefix}-panel-${t.id}` : undefined}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            disabled={t.disabled}
            onClick={() => onChange(t.id)}
            className={cx(
              'relative inline-flex items-center gap-1.5 whitespace-nowrap font-medium cursor-pointer',
              'transition-[color,background-color,box-shadow,border-color] duration-200',
              'disabled:opacity-40 disabled:pointer-events-none [&_svg]:size-3.5',
              segmented
                ? cx(
                    'rounded-xs px-2.5 border',
                    size === 'sm' ? 'h-6 text-xs' : 'h-7 text-[13px]',
                    selected
                      ? 'bg-fill-3 text-ink border-accent/35 shadow-[inset_0_1px_0_var(--zk-spec),0_0_12px_rgb(245_184_76/0.12)]'
                      : 'text-ink-2 border-transparent hover:text-ink hover:bg-fill-2'
                  )
                : cx(
                    'h-9 text-[13px] font-display tracking-[0.01em]',
                    selected ? 'text-ink' : 'text-ink-3 hover:text-ink'
                  )
            )}
          >
            {t.icon}
            {t.label}
            {!segmented && selected && (
              <span
                aria-hidden
                className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-accent shadow-[0_0_10px_rgb(245_184_76/0.55)]"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
