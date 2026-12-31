import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cx } from '../../core/utils/cx';

export interface InviteCodePillProps {
  code: string;
  /** Called after a successful clipboard write (e.g. to raise a toast). */
  onCopied?: (code: string) => void;
  size?: 'sm' | 'md';
  className?: string;
}

/** Mono capsule showing a lobby invite code with one-click copy feedback. */
export function InviteCodePill({ code, onCopied, size = 'sm', className }: InviteCodePillProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      onCopied?.(code);
    } catch {
      /* Clipboard denied: the code stays selectable. */
    }
  };

  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full border bg-fill-1 shadow-[inset_0_1px_0_var(--zk-spec)]',
        copied ? 'border-signal/50' : 'border-rim',
        size === 'sm' ? 'h-6 pl-2.5 pr-0.5 gap-1.5' : 'h-8 pl-3.5 pr-1 gap-2',
        className
      )}
    >
      <span className="zk-label !text-ink-3">Invite</span>
      <span
        className={cx(
          'zk-num select-all font-semibold tracking-[0.14em] text-signal',
          size === 'sm' ? 'text-[11px]' : 'text-[13px]'
        )}
      >
        {code}
      </span>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? 'Invite code copied' : `Copy invite code ${code}`}
        className={cx(
          'grid place-items-center rounded-full text-ink-3 hover:text-ink hover:bg-fill-2 cursor-pointer transition-colors',
          'focus-visible:outline-none focus-visible:shadow-glow-ice',
          size === 'sm' ? 'size-5 [&_svg]:size-3' : 'size-6 [&_svg]:size-3.5'
        )}
      >
        {copied ? <Check className="text-signal" /> : <Copy />}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {copied ? 'Copied' : ''}
      </span>
    </span>
  );
}
