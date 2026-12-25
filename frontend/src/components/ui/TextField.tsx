import React, { useId } from 'react';
import { cx } from '../../core/utils/cx';

export interface TextFieldProps extends Omit<React.ComponentPropsWithRef<'input'>, 'size'> {
  label: string;
  hint?: React.ReactNode;
  error?: string;
  /** Render a <textarea> instead of <input>. */
  multiline?: boolean;
  rows?: number;
  size?: 'sm' | 'md';
}

const FIELD =
  'w-full rounded-sm border bg-fill-1 text-ink placeholder:text-ink-3 px-2.5 shadow-[inset_0_1px_0_var(--zk-spec)] ' +
  'transition-[border-color,background-color,box-shadow] duration-200 hover:bg-fill-2 hover:border-line-strong ' +
  'focus-visible:outline-none focus-visible:border-signal/60 focus-visible:shadow-glow-ice';

/** Labelled input / textarea. */
export function TextField({
  label,
  hint,
  error,
  multiline = false,
  rows = 4,
  size = 'md',
  className,
  id,
  ...rest
}: TextFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const hintId = hint || error ? `${fieldId}-hint` : undefined;
  const border = error ? 'border-danger' : 'border-line-strong';
  return (
    <div className={cx('flex flex-col gap-1.5 min-w-0', className)}>
      <label htmlFor={fieldId} className="zk-label">
        {label}
      </label>
      {multiline ? (
        <textarea
          id={fieldId}
          rows={rows}
          aria-describedby={hintId}
          aria-invalid={error ? true : undefined}
          className={cx(FIELD, border, 'py-2 text-[13px] leading-relaxed resize-y')}
          {...(rest as React.ComponentPropsWithoutRef<'textarea'>)}
        />
      ) : (
        <input
          id={fieldId}
          aria-describedby={hintId}
          aria-invalid={error ? true : undefined}
          className={cx(FIELD, border, size === 'sm' ? 'h-7 text-xs' : 'h-8 text-[13px]')}
          {...rest}
        />
      )}
      {(error || hint) && (
        <p id={hintId} className={cx('text-[11px]', error ? 'text-danger' : 'text-ink-3')}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
