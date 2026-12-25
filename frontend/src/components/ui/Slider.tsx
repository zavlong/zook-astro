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

/**
 * Labelled native range input with a tabular numeric readout.
 * Optical track: ice-cyan → solar-amber filled beam, illuminated solar thumb (index.css).
 */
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
  const pct = max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;
  const commit = (e: React.SyntheticEvent<HTMLInputElement>) =>
    onCommit?.(Number((e.target as HTMLInputElement).value));

  return (
    <div className={cx('flex flex-col gap-2', disabled && 'opacity-45', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="zk-label">
          {label}
        </label>
        <output
          htmlFor={id}
          className="zk-num text-[11.5px] text-ink px-1.5 h-5 inline-flex items-center rounded-xs border border-rim bg-fill-1"
        >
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
          background: `linear-gradient(90deg, rgb(88 196 255 / 0.85) 0%, var(--zk-solar) ${pct}%, var(--zk-fill-2) ${pct}%)`,
          boxShadow: pct > 0 ? 'inset 0 0 0 1px var(--zk-line)' : undefined,
        }}
      />
      {hint && <p className="text-[11px] text-ink-3 leading-snug">{hint}</p>}
    </div>
  );
}
