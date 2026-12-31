import { useState } from 'react';
import { Bookmark, BookmarkPlus, RotateCcw } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { formatDateTime, formatInt, formatRelativeTime } from '../../core/utils/format';
import { Badge, Button, EmptyState, TextField } from '../ui';
import { ConfirmDeleteButton, SectionHeader } from './CampaignControls';
import type { CampaignCheckpointSummary } from './types';

export interface CampaignCheckpointPanelProps {
  checkpoints: CampaignCheckpointSummary[];
  /** Stardate the new checkpoint will capture (shown in the form). */
  currentStardate?: number;
  onCreate: (label: string) => void;
  onRestore: (id: string) => void;
  onDelete?: (id: string) => void;
  isCreating?: boolean;
  restoringId?: string | null;
  deletingId?: string | null;
  /** Owner / officer may create, restore and delete. */
  canWrite?: boolean;
  /** Reason shown when the panel is read-only (e.g. "Local Sandbox"). */
  disabledReason?: string;
  isLoading?: boolean;
  className?: string;
}

/** Named manual snapshots for rollback / branching + inline create form. */
export function CampaignCheckpointPanel({
  checkpoints,
  currentStardate,
  onCreate,
  onRestore,
  onDelete,
  isCreating = false,
  restoringId = null,
  deletingId = null,
  canWrite = true,
  disabledReason,
  isLoading = false,
  className,
}: CampaignCheckpointPanelProps) {
  const [label, setLabel] = useState('');
  const trimmed = label.trim();
  const busy = Boolean(restoringId);

  return (
    <div className={cx('flex flex-col gap-4', className)}>
      <form
        className="flex items-end gap-2 rounded-md border border-line bg-fill-1 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!trimmed) return;
          onCreate(trimmed);
          setLabel('');
        }}
      >
        <TextField
          label="New checkpoint"
          size="sm"
          value={label}
          maxLength={80}
          placeholder="Before first contact with the Vex Collective"
          disabled={!canWrite}
          hint={
            disabledReason && !canWrite ? (
              disabledReason
            ) : currentStardate !== undefined ? (
              <>
                Captures stardate <span className="zk-num text-ink-2">{formatInt(currentStardate)}</span> — seed +
                deltas only, never raw grids.
              </>
            ) : undefined
          }
          onChange={(e) => setLabel(e.target.value)}
          className="flex-1"
        />
        <Button
          type="submit"
          variant="primary"
          size="sm"
          icon={<BookmarkPlus />}
          loading={isCreating}
          disabled={!trimmed || !canWrite}
          className="mb-[22px]"
        >
          Create Checkpoint
        </Button>
      </form>

      <section aria-label="Checkpoints">
        <SectionHeader label="Checkpoints" count={checkpoints.length} />
        {checkpoints.length === 0 ? (
          <EmptyState
            icon={<Bookmark />}
            title={isLoading ? 'Loading checkpoints…' : 'No checkpoints yet'}
            description="Auto-save keeps your latest state. Checkpoints are named restore points you can roll back to."
            className="rounded-md border border-dashed border-line"
          />
        ) : (
          <ol className="rounded-md border border-line divide-y divide-line overflow-hidden">
            {checkpoints.map((cp, i) => (
              <li key={cp.id} className="flex items-center gap-3 px-3 py-2.5 hover:bg-fill-1 transition-colors">
                <span
                  aria-hidden
                  className="size-7 shrink-0 grid place-items-center rounded-sm border border-line bg-fill-1 text-signal [&_svg]:size-3.5"
                >
                  <Bookmark />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="truncate text-[13px] font-medium text-ink">{cp.label}</span>
                    {i === 0 && <Badge tone="signal">Latest</Badge>}
                  </div>
                  <div className="mt-0.5 flex items-center gap-3 text-[11px] text-ink-3 whitespace-nowrap">
                    <span className="zk-num">
                      SD <span className="text-ink-2">{formatInt(cp.stardate)}</span>
                    </span>
                    <time className="zk-num" dateTime={cp.createdAt} title={formatDateTime(cp.createdAt)}>
                      {formatRelativeTime(cp.createdAt)}
                    </time>
                    {cp.createdByName && <span className="truncate">by {cp.createdByName}</span>}
                  </div>
                </div>
                {canWrite && onDelete && (
                  <ConfirmDeleteButton
                    label={`Delete checkpoint ${cp.label}`}
                    loading={deletingId === cp.id}
                    disabled={busy}
                    onConfirm={() => onDelete(cp.id)}
                  />
                )}
                <Button
                  variant="secondary"
                  size="xs"
                  icon={<RotateCcw />}
                  loading={restoringId === cp.id}
                  disabled={!canWrite || (busy && restoringId !== cp.id)}
                  onClick={() => onRestore(cp.id)}
                >
                  Restore
                </Button>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
