import React, { useState } from 'react';
import { Check, Clock, Pencil, Play, Users, X } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { formatInt, formatRelativeTime } from '../../core/utils/format';
import { Badge, Button } from '../ui';
import { CampaignStageBadge } from './CampaignStageBadge';
import { ConfirmDeleteButton } from './CampaignControls';
import { InviteCodePill } from './InviteCodePill';
import type { CampaignSaveSummary } from './types';

export interface CampaignSaveRowProps {
  save: CampaignSaveSummary;
  isActive?: boolean;
  /** Disables actions and shows spinners while a mutation for this save is in flight. */
  busy?: boolean;
  onLoad?: (id: string) => void;
  onRename?: (id: string, name: string) => void;
  onDelete?: (id: string) => void;
  onInviteCopied?: (code: string) => void;
}

const canManage = (s: CampaignSaveSummary) => !s.role || s.role === 'owner' || s.role === 'officer';

/** One save / lobby: name, stage, stardate, members, last played, invite code and actions. */
export function CampaignSaveRow({
  save,
  isActive = false,
  busy = false,
  onLoad,
  onRename,
  onDelete,
  onInviteCopied,
}: CampaignSaveRowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(save.name);
  const manage = canManage(save);

  const submitRename = (e: React.FormEvent) => {
    e.preventDefault();
    const name = draft.trim();
    if (name && name !== save.name) onRename?.(save.id, name);
    setEditing(false);
  };

  return (
    <li
      className={cx(
        'relative flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 transition-colors',
        isActive ? 'bg-fill-2 shadow-[inset_2px_0_0_var(--zk-accent)]' : 'hover:bg-fill-1'
      )}
    >
      <div className="flex-1 min-w-0">
        {editing ? (
          <form onSubmit={submitRename} className="flex items-center gap-1.5">
            <input
              autoFocus
              value={draft}
              maxLength={80}
              aria-label="Save name"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setEditing(false);
                  setDraft(save.name);
                }
              }}
              className="h-7 flex-1 min-w-0 rounded-sm border border-signal/60 bg-fill-1 px-2 text-[13px] text-ink shadow-glow-ice focus-visible:outline-none"
            />
            <Button type="submit" variant="accent" size="xs" iconOnly aria-label="Save name" icon={<Check />} />
            <Button
              variant="ghost"
              size="xs"
              iconOnly
              aria-label="Cancel rename"
              icon={<X />}
              onClick={() => {
                setEditing(false);
                setDraft(save.name);
              }}
            />
          </form>
        ) : (
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate font-display text-[13.5px] font-semibold text-ink">{save.name}</span>
            <CampaignStageBadge stage={save.campaignStage} current={isActive} />
            {isActive && (
              <Badge tone="accent" variant="outline">
                Active
              </Badge>
            )}
          </div>
        )}
        <div className="mt-1 flex items-center gap-3 text-[11px] text-ink-3 whitespace-nowrap">
          <span className="zk-num">
            <span className="text-ink-3">SD </span>
            <span className="text-ink-2">{formatInt(save.stardate)}</span>
          </span>
          {save.isMultiplayer && (
            <span className="inline-flex items-center gap-1 [&_svg]:size-3.5" title="Players">
              <Users aria-hidden />
              <span className="zk-num text-ink-2">
                {save.memberCount ?? 0}/{save.maxPlayers ?? '∞'}
              </span>
            </span>
          )}
          <span className="inline-flex items-center gap-1 [&_svg]:size-3.5" title="Last played">
            <Clock aria-hidden />
            <span className="zk-num">{formatRelativeTime(save.lastPlayedAt)}</span>
          </span>
          {save.role && save.role !== 'owner' && <span className="zk-label">{save.role}</span>}
        </div>
      </div>

      {save.isMultiplayer && save.inviteCode && (
        <InviteCodePill code={save.inviteCode} onCopied={onInviteCopied} className="shrink-0" />
      )}

      {!editing && (
        <div className="flex items-center gap-1 shrink-0">
          {onRename && manage && (
            <Button
              variant="ghost"
              size="xs"
              iconOnly
              aria-label={`Rename ${save.name}`}
              title="Rename"
              icon={<Pencil />}
              disabled={busy}
              onClick={() => {
                setDraft(save.name);
                setEditing(true);
              }}
            />
          )}
          {onDelete && manage && (
            <ConfirmDeleteButton label={`Delete ${save.name}`} disabled={busy} onConfirm={() => onDelete(save.id)} />
          )}
          {onLoad && (
            <Button
              variant="secondary"
              size="xs"
              icon={<Play />}
              loading={busy}
              disabled={isActive}
              onClick={() => onLoad(save.id)}
            >
              {isActive ? 'Loaded' : 'Load'}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
