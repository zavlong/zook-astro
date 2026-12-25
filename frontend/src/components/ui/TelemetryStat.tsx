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
  md: 'text-[17px] tracking-[-0.01em]',
  lg: 'text-[28px] tracking-[-0.03em]',
} as const;

const TONE = {
  default: 'text-ink',
  accent: 'text-accent [text-shadow:0_0_18px_rgb(245_184_76/0.35)]',
  ok: 'text-ok',
  warn: 'text-warn',
  danger: 'text-danger',
} as const;

/**
 * Label-over-value instrument readout with tabular numerics. Use for every physical quantity.
 * The label carries a tiny ice-cyan reticle tick so readouts scan as telemetry, not prose.
 */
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
      <div className={cx('zk-label truncate flex items-center gap-1.5', align === 'end' && 'justify-end')}>
        <span aria-hidden className="inline-block w-1.5 h-px bg-signal/70 shrink-0" />
        {label}
      </div>
      <div className={cx('zk-num mt-1.5 leading-none font-medium', VALUE_SIZE[size], TONE[tone])}>
        {value}
        {unit && <span className="ml-1 text-[0.62em] font-normal text-ink-3 tracking-normal">{unit}</span>}
      </div>
      {hint && <div className="mt-1.5 text-[11px] text-ink-3 truncate">{hint}</div>}
    </div>
  );
}
