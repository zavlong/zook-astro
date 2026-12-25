import React from 'react';
import { Loader2 } from 'lucide-react';
import { cx } from '../../core/utils/cx';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'accent' | 'danger';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ComponentPropsWithRef<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Leading icon (lucide element, sized automatically). */
  icon?: React.ReactNode;
  /** Trailing icon. */
  iconRight?: React.ReactNode;
  /** Square icon-only button. Always pass `aria-label`. */
  iconOnly?: boolean;
  loading?: boolean;
  /** Keyboard hint rendered as a trailing <kbd>. */
  kbd?: string;
}

/**
 * primary   — luminous Solar Amber CTA (`.zk-btn-solar`), one per region.
 * secondary — frosted spatial glass with rim + specular edge.
 * ghost     — toolbar control; pressed state lights an ice-cyan rim.
 * accent    — ice-cyan telemetry action (live / commit / sync).
 * danger    — hairline red, destructive only.
 */
const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'zk-btn-solar font-semibold',
  secondary:
    'text-ink border-rim bg-glass backdrop-blur-md shadow-[inset_0_1px_0_var(--zk-spec)] ' +
    'hover:bg-glass-strong hover:border-line-strong',
  ghost:
    'bg-transparent text-ink-2 border-transparent hover:text-ink hover:bg-fill-2 ' +
    'aria-pressed:text-ink aria-pressed:bg-fill-2 aria-pressed:border-signal/35 ' +
    'aria-pressed:shadow-[inset_0_1px_0_var(--zk-spec),0_0_14px_rgb(88_196_255/0.12)]',
  accent:
    'text-signal border-signal/40 bg-signal/12 shadow-[inset_0_1px_0_var(--zk-spec)] ' +
    'hover:bg-signal/18 hover:border-signal/60 hover:shadow-glow-ice',
  danger: 'bg-transparent text-danger border-danger/35 hover:bg-danger/10 hover:border-danger/60',
};

const SIZES: Record<ButtonSize, string> = {
  xs: 'h-6 text-[11px] gap-1 rounded-xs [&_svg]:size-3',
  sm: 'h-7 text-xs gap-1.5 rounded-sm [&_svg]:size-3.5',
  md: 'h-8 text-[13px] gap-1.5 rounded-sm [&_svg]:size-4',
  lg: 'h-11 text-[13px] gap-2 rounded-sm tracking-[0.06em] uppercase font-display [&_svg]:size-4',
};

/** Padding is applied separately so icon-only buttons never fight utility order. */
const PAD: Record<ButtonSize, string> = { xs: 'px-2', sm: 'px-2.5', md: 'px-3', lg: 'px-5' };
const ICON_ONLY: Record<ButtonSize, string> = { xs: 'w-6', sm: 'w-7', md: 'w-8', lg: 'w-11' };

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  iconRight,
  iconOnly = false,
  loading = false,
  kbd,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        'inline-flex items-center justify-center shrink-0 whitespace-nowrap select-none [&_svg]:shrink-0',
        'border font-medium cursor-pointer',
        'transition-[background-color,border-color,color,box-shadow,filter,transform] duration-200 ease-[var(--zk-ease)]',
        'active:translate-y-px disabled:opacity-40 disabled:pointer-events-none',
        VARIANTS[variant],
        SIZES[size],
        iconOnly ? ICON_ONLY[size] : PAD[size],
        className
      )}
      {...rest}
    >
      {loading ? <Loader2 className="animate-spin" aria-hidden /> : icon}
      {children}
      {iconRight}
      {kbd && (
        <kbd
          className={cx(
            'ml-0.5 px-1 rounded-xs border text-[10px] leading-4 normal-case tracking-normal',
            variant === 'primary' ? 'border-solar-ink/25 text-solar-ink/70' : 'border-line text-ink-3'
          )}
        >
          {kbd}
        </kbd>
      )}
    </button>
  );
}
