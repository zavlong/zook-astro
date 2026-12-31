import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { Button } from '../ui';

/* Small form/list primitives shared by the campaign scaffolds. Glass-safe, theme-safe. */

const SOLAR_SELECTED =
  'border-accent/45 bg-fill-3 shadow-[inset_0_1px_0_var(--zk-spec),0_0_18px_rgb(245_184_76/0.12)]';
const FOCUS_RING = 'has-[:focus-visible]:border-signal/60 has-[:focus-visible]:shadow-glow-ice';

export interface OptionCardProps {
  name: string;
  value: string;
  checked: boolean;
  onSelect: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  /** Extra content under the description (chips, stats). */
  meta?: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

/** Radio card: a native radio (sr-only) inside a selectable glass tile. Selected = solar rim. */
export function OptionCard({
  name,
  value,
  checked,
  onSelect,
  title,
  description,
  icon,
  meta,
  disabled,
  className,
}: OptionCardProps) {
  return (
    <label
      className={cx(
        'relative flex items-start gap-3 rounded-md border p-3 cursor-pointer',
        'transition-[background-color,border-color,box-shadow] duration-200',
        checked ? SOLAR_SELECTED : 'border-rim bg-fill-1 hover:bg-fill-2 hover:border-line-strong',
        FOCUS_RING,
        disabled && 'opacity-45 pointer-events-none',
        className
      )}
    >
      <input
        type="radio"
        className="sr-only"
        name={name}
        value={value}
        checked={checked}
        onChange={onSelect}
        disabled={disabled}
      />
      {icon && (
        <span
          aria-hidden
          className={cx(
            'size-8 shrink-0 grid place-items-center rounded-sm border [&_svg]:size-4',
            checked ? 'border-accent/40 bg-accent-soft text-accent' : 'border-line bg-fill-1 text-signal'
          )}
        >
          {icon}
        </span>
      )}
      <span className="flex-1 min-w-0">
        <span className="block font-display text-[13px] font-semibold tracking-[0.01em] text-ink">{title}</span>
        {description && <span className="mt-0.5 block text-xs leading-snug text-ink-2">{description}</span>}
        {meta && <span className="mt-2 block">{meta}</span>}
      </span>
      <span
        aria-hidden
        className={cx(
          'mt-0.5 size-3.5 shrink-0 grid place-items-center rounded-full border transition-colors',
          checked ? 'border-accent' : 'border-line-strong'
        )}
      >
        {checked && <span className="size-1.5 rounded-full bg-accent shadow-[0_0_6px_var(--zk-accent)]" />}
      </span>
    </label>
  );
}

export interface SegmentedChoiceOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  disabled?: boolean;
}

export interface SegmentedChoiceProps<T extends string> {
  name: string;
  value: T;
  onChange: (value: T) => void;
  options: SegmentedChoiceOption<T>[];
  'aria-label': string;
  className?: string;
}

/** Radio-group styled like the segmented `Tabs` track (for value choices, not panels). */
export function SegmentedChoice<T extends string>({
  name,
  value,
  onChange,
  options,
  className,
  ...aria
}: SegmentedChoiceProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={aria['aria-label']}
      className={cx(
        'inline-flex items-center gap-0.5 p-0.5 rounded-sm bg-fill-1 border border-rim shadow-[inset_0_1px_2px_rgb(0_0_0/0.25)]',
        className
      )}
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <label
            key={o.value}
            className={cx(
              'relative inline-flex items-center gap-1.5 h-6 px-2.5 rounded-xs border text-xs font-medium whitespace-nowrap cursor-pointer',
              'transition-[color,background-color,box-shadow,border-color] duration-200 [&_svg]:size-3.5',
              selected
                ? 'bg-fill-3 text-ink border-accent/35 shadow-[inset_0_1px_0_var(--zk-spec),0_0_12px_rgb(245_184_76/0.12)]'
                : 'text-ink-2 border-transparent hover:text-ink hover:bg-fill-2',
              'has-[:focus-visible]:border-signal/60',
              o.disabled && 'opacity-40 pointer-events-none'
            )}
          >
            <input
              type="radio"
              className="sr-only"
              name={name}
              value={o.value}
              checked={selected}
              disabled={o.disabled}
              onChange={() => onChange(o.value)}
            />
            {o.icon}
            {o.label}
          </label>
        );
      })}
    </div>
  );
}

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

/** Full-row ice-cyan switch (`role="switch"`). */
export function ToggleSwitch({ checked, onChange, label, description, disabled, className }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'w-full flex items-center gap-3 text-left rounded-sm px-3 py-2.5 border border-rim bg-fill-1 cursor-pointer',
        'transition-[background-color,border-color,box-shadow] duration-200 hover:bg-fill-2',
        'focus-visible:outline-none focus-visible:border-signal/60 focus-visible:shadow-glow-ice',
        'disabled:opacity-45 disabled:pointer-events-none',
        className
      )}
    >
      <span className="flex-1 min-w-0">
        <span className="block text-[13px] font-medium text-ink">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-ink-2 leading-snug">{description}</span>}
      </span>
      <span
        aria-hidden
        className={cx(
          'relative shrink-0 h-[18px] w-8 rounded-full border transition-colors duration-200',
          checked ? 'bg-signal/25 border-signal/50' : 'bg-fill-2 border-rim'
        )}
      >
        <span
          className={cx(
            'absolute top-[2px] size-3 rounded-full transition-transform duration-200 ease-[var(--zk-ease)]',
            checked ? 'translate-x-[15px] bg-signal shadow-[0_0_8px_var(--zk-signal)]' : 'translate-x-[2px] bg-ink-3'
          )}
        />
      </span>
    </button>
  );
}

export interface SectionHeaderProps {
  label: string;
  count?: number;
  action?: React.ReactNode;
  className?: string;
}

/** `.zk-label` section header with a mono count and optional trailing action. */
export function SectionHeader({ label, count, action, className }: SectionHeaderProps) {
  return (
    <div className={cx('flex items-center gap-2 h-7', className)}>
      <h3 className="zk-label flex items-center gap-1.5">
        <span aria-hidden className="inline-block w-1.5 h-px bg-signal/70" />
        {label}
      </h3>
      {count !== undefined && <span className="zk-num text-[10px] text-ink-3">{count}</span>}
      <span className="flex-1" />
      {action}
    </div>
  );
}

export interface ConfirmDeleteButtonProps {
  onConfirm: () => void;
  label: string;
  loading?: boolean;
  disabled?: boolean;
}

/** Two-step destructive action: icon → "Confirm" (auto-disarms after 3s). */
export function ConfirmDeleteButton({ onConfirm, label, loading, disabled }: ConfirmDeleteButtonProps) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 3000);
    return () => window.clearTimeout(t);
  }, [armed]);

  if (armed || loading) {
    return (
      <Button
        variant="danger"
        size="xs"
        loading={loading}
        onClick={() => {
          setArmed(false);
          onConfirm();
        }}
      >
        Confirm
      </Button>
    );
  }
  return (
    <Button
      variant="ghost"
      size="xs"
      iconOnly
      aria-label={label}
      title={label}
      disabled={disabled}
      icon={<Trash2 />}
      className="hover:text-danger"
      onClick={() => setArmed(true)}
    />
  );
}
