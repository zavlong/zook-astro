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

/** Native <select> styled to the system — keeps platform pickers & a11y for free. */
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
      <div className="relative">
        <select
          id={selectId}
          value={value}
          onChange={(e) => onChange(e.target.value as T)}
          className={cx(
            'w-full appearance-none truncate whitespace-nowrap rounded-sm border border-line-strong bg-surface-2 text-ink',
            'pl-2.5 pr-7 cursor-pointer hover:border-ink-3 transition-colors',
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
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 size-3.5 text-ink-3"
        />
      </div>
      {hint && <p className="text-[11px] text-ink-3">{hint}</p>}
    </div>
  );
}
