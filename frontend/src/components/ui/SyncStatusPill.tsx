import { cx } from '../../core/utils/cx';

export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'error' | 'local';

const CONFIG: Record<SyncStatus, { label: string; dot: string; title: string }> = {
  synced: { label: 'Synced', dot: 'bg-ok shadow-[0_0_6px_var(--zk-ok)]', title: 'All changes saved to the cloud' },
  syncing: {
    label: 'Syncing',
    dot: 'bg-signal shadow-[0_0_6px_var(--zk-signal)] animate-pulse',
    title: 'Saving changes…',
  },
  offline: { label: 'Offline', dot: 'bg-warn shadow-[0_0_6px_var(--zk-warn)]', title: 'No network — changes stay on this device' },
  error: { label: 'Sync error', dot: 'bg-danger shadow-[0_0_6px_var(--zk-danger)]', title: 'Last save failed — will retry' },
  local: { label: 'Local only', dot: 'bg-ink-3', title: 'Sign in to sync worlds across devices' },
};

export interface SyncStatusPillProps {
  status: SyncStatus;
  label?: string;
  /** Hide the text below this breakpoint (dot stays). */
  compact?: boolean;
  className?: string;
}

export function SyncStatusPill({ status, label, compact = false, className }: SyncStatusPillProps) {
  const cfg = CONFIG[status];
  return (
    <span
      role="status"
      title={cfg.title}
      className={cx(
        'inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full border border-rim bg-fill-1',
        'shadow-[inset_0_1px_0_var(--zk-spec)]',
        'font-mono text-[10px] uppercase tracking-[0.08em] text-ink-2 whitespace-nowrap',
        className
      )}
    >
      <span aria-hidden className={cx('size-1.5 rounded-full', cfg.dot)} />
      <span className={cx(compact && 'sr-only')}>{label ?? cfg.label}</span>
    </span>
  );
}
