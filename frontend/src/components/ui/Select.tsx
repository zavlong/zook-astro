import React, { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { cx } from '../../core/utils/cx';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SelectProps<T extends string>
  extends Omit<React.ComponentPropsWithRef<'select'>, 'onChange' | 'value' | 'size'> {
  label?: string;
  hint?: string;
  options: SelectOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
}

/** Native <select> styled as a glass instrument field — keeps platform pickers & a11y for free. */
export function Select<T extends string>({
  label,
  hint,
  options,
  value,
  onChange,
  size = 'md',
  className,
  id,
  ...rest
}: SelectProps<T>) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <div className={cx('flex flex-col gap-1.5 min-w-0', className)}>
      {label && (
        <label htmlFor={selectId} className="zk-label">
          {label}
        </label>
      )}
      <div className="relative group">
        <select
          id={selectId}
          value={value}
          onChange={(e) => onChange(e.target.value as T)}
          className={cx(
            'w-full appearance-none truncate whitespace-nowrap rounded-sm border border-rim bg-fill-1 text-ink',
            'shadow-[inset_0_1px_0_var(--zk-spec)] pl-2.5 pr-8 cursor-pointer',
            'transition-[border-color,background-color,box-shadow] duration-200',
            'hover:border-line-strong hover:bg-fill-2 focus-visible:border-signal/60 focus-visible:shadow-glow-ice',
            '[&>option]:bg-surface-2 [&>option]:text-ink',
            size === 'sm' ? 'h-7 text-xs' : 'h-8 text-[13px]'
          )}
          {...rest}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
        <span
          aria-hidden
          className="pointer-events-none absolute right-0 inset-y-1 w-7 grid place-items-center border-l border-line"
        >
          <ChevronDown className="size-3.5 text-signal/80 transition-transform group-hover:translate-y-px" />
        </span>
      </div>
      {hint && <p className="text-[11px] text-ink-3">{hint}</p>}
    </div>
  );
}
