import React from 'react';
import { cx } from '../../core/utils/cx';

export type BadgeTone = 'neutral' | 'accent' | 'signal' | 'ok' | 'warn' | 'danger';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  /** `outline` = hairline only (default); `soft` = tinted fill. */
  variant?: 'outline' | 'soft';
  dot?: boolean;
  mono?: boolean;
}

const TEXT: Record<BadgeTone, string> = {
  neutral: 'text-ink-2',
  accent: 'text-accent',
  signal: 'text-signal',
  ok: 'text-ok',
  warn: 'text-warn',
  danger: 'text-danger',
};

const OUTLINE: Record<BadgeTone, string> = {
  neutral: 'border-rim',
  accent: 'border-accent/40',
  signal: 'border-signal/40',
  ok: 'border-ok/40',
  warn: 'border-warn/40',
  danger: 'border-danger/40',
};

const SOFT: Record<BadgeTone, string> = {
  neutral: 'bg-fill-2 border-rim',
  accent: 'bg-accent-soft border-accent/25',
  signal: 'bg-signal/12 border-signal/25',
  ok: 'bg-ok/12 border-ok/25',
  warn: 'bg-warn/12 border-warn/25',
  danger: 'bg-danger/12 border-danger/25',
};

/** Luminous status dot: a coloured core with a soft halo of the same hue. */
const DOT: Record<BadgeTone, string> = {
  neutral: 'bg-ink-3',
  accent: 'bg-accent shadow-[0_0_6px_var(--zk-accent)]',
  signal: 'bg-signal shadow-[0_0_6px_var(--zk-signal)]',
  ok: 'bg-ok shadow-[0_0_6px_var(--zk-ok)]',
  warn: 'bg-warn shadow-[0_0_6px_var(--zk-warn)]',
  danger: 'bg-danger shadow-[0_0_6px_var(--zk-danger)]',
};

export function Badge({
  tone = 'neutral',
  variant = 'outline',
  dot = false,
  mono = true,
  className,
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 h-5 px-1.5 rounded-xs border whitespace-nowrap',
        'text-[10px] font-medium uppercase tracking-[0.08em]',
        mono && 'font-mono',
        variant === 'outline' ? OUTLINE[tone] : SOFT[tone],
        TEXT[tone],
        className
      )}
      {...rest}
    >
      {dot && <span aria-hidden className={cx('size-1.5 rounded-full', DOT[tone])} />}
      {children}
    </span>
  );
}
