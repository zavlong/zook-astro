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

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-ink text-canvas border-transparent hover:bg-ink/85',
  secondary: 'bg-surface-2 text-ink border-line-strong hover:bg-surface-3',
  ghost:
    'bg-transparent text-ink-2 border-transparent hover:text-ink hover:bg-surface-3 aria-pressed:text-ink aria-pressed:bg-surface-3',
  accent: 'bg-accent text-canvas border-transparent hover:bg-accent/88',
  danger: 'bg-transparent text-danger border-line-strong hover:bg-danger/10',
};

const SIZES: Record<ButtonSize, string> = {
  xs: 'h-6 text-[11px] gap-1 [&_svg]:size-3',
  sm: 'h-7 text-xs gap-1.5 [&_svg]:size-3.5',
  md: 'h-8 text-[13px] gap-1.5 [&_svg]:size-4',
  lg: 'h-10 text-sm gap-2 [&_svg]:size-4',
};

/** Padding is applied separately so icon-only buttons never fight utility order. */
const PAD: Record<ButtonSize, string> = { xs: 'px-2', sm: 'px-2.5', md: 'px-3', lg: 'px-4' };
const ICON_ONLY: Record<ButtonSize, string> = { xs: 'w-6', sm: 'w-7', md: 'w-8', lg: 'w-10' };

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
        'rounded-sm border font-medium cursor-pointer',
        'transition-[background-color,border-color,color,opacity] duration-150',
        'disabled:opacity-45 disabled:pointer-events-none',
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
        <kbd className="ml-0.5 px-1 rounded-xs border border-line text-[10px] leading-4 text-ink-3">
          {kbd}
        </kbd>
      )}
    </button>
  );
}
