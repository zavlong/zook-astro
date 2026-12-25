import React from 'react';
import { cx } from '../../core/utils/cx';

export interface TelemetryStatProps {
  label: string;
  value: React.ReactNode;
  unit?: string;
  /** Secondary line under the value (uncertainty, source, delta). */
  hint?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'default' | 'accent' | 'ok' | 'warn' | 'danger';
  align?: 'start' | 'end';
  className?: string;
}

const VALUE_SIZE = {
  sm: 'text-[13px]',
  md: 'text-[17px]',
  lg: 'text-[26px] tracking-[-0.02em]',
} as const;

const TONE = {
  default: 'text-ink',
  accent: 'text-accent',
  ok: 'text-ok',
  warn: 'text-warn',
  danger: 'text-danger',
} as const;

/** Label-over-value readout with tabular numerics. Use for every physical quantity. */
export function TelemetryStat({
  label,
  value,
  unit,
  hint,
  size = 'md',
  tone = 'default',
  align = 'start',
  className,
}: TelemetryStatProps) {
  return (
    <div className={cx('min-w-0', align === 'end' && 'text-right', className)}>
      <div className="zk-label truncate">{label}</div>
      <div className={cx('zk-num mt-1 leading-none font-medium', VALUE_SIZE[size], TONE[tone])}>
        {value}
        {unit && <span className="ml-1 text-[0.68em] font-normal text-ink-3">{unit}</span>}
      </div>
      {hint && <div className="mt-1 text-[11px] text-ink-3 truncate">{hint}</div>}
    </div>
  );
}
