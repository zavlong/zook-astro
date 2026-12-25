import React, { useId } from 'react';
import { cx } from '../../core/utils/cx';

export interface SliderProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  /** Formats the readout (defaults to fixed decimals derived from `step`). */
  format?: (value: number) => string;
  hint?: string;
  disabled?: boolean;
  /** Fires on pointer release / key up — use for expensive regenerations. */
  onCommit?: (value: number) => void;
  className?: string;
}

function decimalsOf(step: number): number {
  const s = String(step);
  return s.includes('.') ? s.split('.')[1].length : 0;
}

/** Labelled native range input with a tabular numeric readout. */
export function Slider({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
  format,
  hint,
  disabled,
  onCommit,
  className,
}: SliderProps) {
  const id = useId();
  const readout = format ? format(value) : value.toFixed(decimalsOf(step));
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const commit = (e: React.SyntheticEvent<HTMLInputElement>) =>
    onCommit?.(Number((e.target as HTMLInputElement).value));

  return (
    <div className={cx('flex flex-col gap-2', disabled && 'opacity-50', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="zk-label">
          {label}
        </label>
        <output htmlFor={id} className="zk-num text-xs text-ink">
          {readout}
          {unit && <span className="ml-1 text-ink-3">{unit}</span>}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        className="w-full cursor-pointer"
        style={{
          background: `linear-gradient(to right, var(--zk-text-2) ${pct}%, var(--zk-surface-3) ${pct}%)`,
        }}
      />
      {hint && <p className="text-[11px] text-ink-3 leading-snug">{hint}</p>}
    </div>
  );
}
