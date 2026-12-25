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

const SOFT: Record<BadgeTone, string> = {
  neutral: 'bg-surface-3',
  accent: 'bg-accent-soft',
  signal: 'bg-signal/12',
  ok: 'bg-ok/12',
  warn: 'bg-warn/12',
  danger: 'bg-danger/12',
};

const DOT: Record<BadgeTone, string> = {
  neutral: 'bg-ink-3',
  accent: 'bg-accent',
  signal: 'bg-signal',
  ok: 'bg-ok',
  warn: 'bg-warn',
  danger: 'bg-danger',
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
        'inline-flex items-center gap-1.5 h-5 px-1.5 rounded-xs whitespace-nowrap',
        'text-[10px] font-medium uppercase tracking-[0.06em]',
        mono && 'font-mono',
        variant === 'outline' ? 'border border-line-strong' : cx('border border-transparent', SOFT[tone]),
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
