import { useState } from 'react';
import { CloudUpload, Globe, LogIn, Plus, Rocket, UserPlus } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { Button, EmptyState, TextField } from '../ui';
import { SectionHeader } from './CampaignControls';
import { CampaignSaveRow } from './CampaignSaveRow';
import type { CampaignSaveSummary } from './types';

export interface LocalSandboxBannerProps {
  isLocalSandbox: boolean;
  isAuthenticated: boolean;
  isSaving?: boolean;
  onSaveToCloud: () => void;
  className?: string;
}

/** Prominent solar banner shown while progress only lives in this browser. */
export function LocalSandboxBanner({
  isLocalSandbox,
  isAuthenticated,
  isSaving = false,
  onSaveToCloud,
  className,
}: LocalSandboxBannerProps) {
  if (!isLocalSandbox) return null;
  return (
    <section
      aria-label="Local sandbox"
      className={cx(
        'zk-corner-ticks zk-corner-ticks-solar relative flex items-center gap-4 rounded-md border border-accent/35 bg-accent-soft px-4 py-3.5',
        'shadow-[inset_0_1px_0_var(--zk-spec)]',
        className
      )}
    >
      <span
        aria-hidden
        className="size-10 shrink-0 grid place-items-center rounded-md border border-accent/40 bg-fill-1 text-accent [&_svg]:size-4"
      >
        <CloudUpload />
      </span>
      <div className="flex-1 min-w-0">
        <p className="font-display text-[14px] font-semibold uppercase tracking-[0.06em] text-ink">Local Sandbox</p>
        <p className="mt-0.5 text-xs leading-snug text-ink-2">
          Progress lives only in this browser. Upload your galaxy seed, sector edits, empires and custom cells into a
          Solo Cloud Save with auto-save and checkpoints.
          {!isAuthenticated && <span className="text-ink"> You will be asked to sign in first.</span>}
        </p>
      </div>
      <Button
        variant="primary"
        size="lg"
        loading={isSaving}
        icon={isAuthenticated ? <CloudUpload /> : <LogIn />}
        onClick={onSaveToCloud}
      >
        Save to Cloud
      </Button>
    </section>
  );
}

export interface CampaignSavesTabProps {
  isLocalSandbox: boolean;
  isAuthenticated: boolean;
  isSaving?: boolean;
  onSaveToCloud: () => void;
  soloSaves: CampaignSaveSummary[];
  lobbies: CampaignSaveSummary[];
  activeSaveId?: string | null;
  /** Save id with an in-flight load/rename/delete. */
  busySaveId?: string | null;
  isLoading?: boolean;
  onLoadSave: (id: string) => void;
  onRenameSave?: (id: string, name: string) => void;
  onDeleteSave?: (id: string) => void;
  onJoinLobby?: (inviteCode: string) => void;
  isJoining?: boolean;
  joinError?: string | null;
  onNewGame?: () => void;
  onInviteCopied?: (code: string) => void;
}

function SaveList({
  saves,
  activeSaveId,
  busySaveId,
  ...handlers
}: Pick<CampaignSavesTabProps, 'activeSaveId' | 'busySaveId' | 'onRenameSave' | 'onDeleteSave' | 'onInviteCopied'> & {
  saves: CampaignSaveSummary[];
  onLoadSave: (id: string) => void;
}) {
  return (
    <ul className="rounded-md border border-line divide-y divide-line overflow-hidden">
      {saves.map((s) => (
        <CampaignSaveRow
          key={s.id}
          save={s}
          isActive={s.id === activeSaveId}
          busy={s.id === busySaveId}
          onLoad={handlers.onLoadSave}
          onRename={handlers.onRenameSave}
          onDelete={handlers.onDeleteSave}
          onInviteCopied={handlers.onInviteCopied}
        />
      ))}
    </ul>
  );
}

/** "Saves & Lobbies" tab: sandbox banner, solo cloud saves, lobbies, join-by-code. */
export function CampaignSavesTab(props: CampaignSavesTabProps) {
  const {
    soloSaves,
    lobbies,
    isAuthenticated,
    isLoading = false,
    onJoinLobby,
    isJoining = false,
    joinError,
    onNewGame,
  } = props;
  const [code, setCode] = useState('');
  const normalized = code.trim().toUpperCase();

  const listProps = {
    activeSaveId: props.activeSaveId,
    busySaveId: props.busySaveId,
    onLoadSave: props.onLoadSave,
    onRenameSave: props.onRenameSave,
    onDeleteSave: props.onDeleteSave,
    onInviteCopied: props.onInviteCopied,
  };

  return (
    <div className="flex flex-col gap-5">
      <LocalSandboxBanner
        isLocalSandbox={props.isLocalSandbox}
        isAuthenticated={isAuthenticated}
        isSaving={props.isSaving}
        onSaveToCloud={props.onSaveToCloud}
      />

      <section aria-label="Solo cloud saves">
        <SectionHeader
          label="Solo Cloud Saves"
          count={soloSaves.length}
          action={
            onNewGame && (
              <Button variant="ghost" size="xs" icon={<Plus />} onClick={onNewGame} disabled={!isAuthenticated}>
                New Game
              </Button>
            )
          }
        />
        {soloSaves.length > 0 ? (
          <SaveList saves={soloSaves} {...listProps} />
        ) : (
          <EmptyState
            icon={<Rocket />}
            title={isLoading ? 'Scanning saves…' : 'No cloud saves yet'}
            description={
              isAuthenticated
                ? 'Start a new campaign or upload your Local Sandbox to create one.'
                : 'Sign in to keep campaigns across devices.'
            }
            className="rounded-md border border-dashed border-line"
          />
        )}
      </section>

      <section aria-label="Multiplayer lobbies">
        <SectionHeader label="Multiplayer Lobbies" count={lobbies.length} />
        {lobbies.length > 0 ? (
          <SaveList saves={lobbies} {...listProps} />
        ) : (
          <EmptyState
            icon={<Globe />}
            title={isLoading ? 'Scanning lobbies…' : 'No lobbies joined'}
            description="Promote a solo save from the Multiplayer tab, or join a friend with an invite code."
            className="rounded-md border border-dashed border-line"
          />
        )}

        {onJoinLobby && (
          <form
            className="mt-3 flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (normalized) onJoinLobby(normalized);
            }}
          >
            <TextField
              label="Join via invite code"
              size="sm"
              value={code}
              placeholder="e.g. ORION-7K2Q"
              autoComplete="off"
              spellCheck={false}
              maxLength={24}
              error={joinError ?? undefined}
              disabled={!isAuthenticated}
              onChange={(e) => setCode(e.target.value)}
              className="flex-1 [&_input]:font-mono [&_input]:uppercase [&_input]:tracking-[0.12em]"
            />
            <Button
              type="submit"
              variant="accent"
              size="sm"
              icon={<UserPlus />}
              loading={isJoining}
              disabled={!normalized || !isAuthenticated}
              className={joinError ? 'mb-[22px]' : undefined}
            >
              Join Lobby
            </Button>
          </form>
        )}
      </section>
    </div>
  );
}
