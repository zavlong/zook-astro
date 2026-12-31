import React, { useState } from 'react';
import { CircleCheck, Crown, EyeOff, Hand, RefreshCw, Repeat2, Timer, Users, UsersRound } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { formatInt } from '../../core/utils/format';
import { Button, EmptyState, Select, Slider } from '../ui';
import { OptionCard, SectionHeader, SegmentedChoice, ToggleSwitch } from './CampaignControls';
import { CampaignStageBadge } from './CampaignStageBadge';
import { InviteCodePill } from './InviteCodePill';
import type { CampaignSaveSummary, PromoteLobbyInput, PromoteMode, ScheduledTickHours, TurnMode } from './types';

export interface CampaignPromotePanelProps {
  /** Save currently loaded; `null` while in Local Sandbox. */
  activeSave: CampaignSaveSummary | null;
  onPromote: (input: PromoteLobbyInput) => void;
  isPromoting?: boolean;
  /** Set once the server returns the new lobby's invite code. */
  promotedInviteCode?: string | null;
  error?: string | null;
  /** Upper bound for the max-players slider (server-enforced). */
  maxPlayersLimit?: number;
  defaultValues?: Partial<PromoteLobbyInput>;
  onInviteCopied?: (code: string) => void;
  onRotateInvite?: () => void;
  isRotatingInvite?: boolean;
  className?: string;
}

const TURN_MODE_COPY: Record<TurnMode, string> = {
  manual: 'The host advances each stardate year by hand.',
  all_ready: 'The year advances automatically once every player marks Ready.',
  scheduled: 'The year ticks on a fixed real-time schedule, ready or not.',
};

const TICK_OPTIONS: { value: `${ScheduledTickHours}`; label: string }[] = [
  { value: '1', label: 'Every hour' },
  { value: '6', label: 'Every 6 hours' },
  { value: '24', label: 'Every 24 hours' },
];

function InviteSuccess({
  code,
  onInviteCopied,
  onRotateInvite,
  isRotatingInvite,
}: {
  code: string;
  onInviteCopied?: (c: string) => void;
  onRotateInvite?: () => void;
  isRotatingInvite?: boolean;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-md border border-signal/30 bg-signal/12 px-4 py-5 text-center">
      <CircleCheck aria-hidden className="size-4 text-signal" />
      <div>
        <p className="font-display text-[14px] font-semibold uppercase tracking-[0.06em] text-ink">Lobby is live</p>
        <p className="mt-1 text-xs text-ink-2">Share this code. Players join from Saves &amp; Lobbies → Join via invite code.</p>
      </div>
      <InviteCodePill code={code} size="md" onCopied={onInviteCopied} />
      {onRotateInvite && (
        <Button variant="secondary" size="sm" icon={<RefreshCw />} loading={isRotatingInvite} onClick={onRotateInvite}>
          Generate new code
        </Button>
      )}
    </div>
  );
}

/** Solo → Multiplayer promotion: mode cards, lobby rules, solar Promote CTA, invite pill. */
export function CampaignPromotePanel({
  activeSave,
  onPromote,
  isPromoting = false,
  promotedInviteCode,
  error,
  maxPlayersLimit = 16,
  defaultValues,
  onInviteCopied,
  onRotateInvite,
  isRotatingInvite = false,
  className,
}: CampaignPromotePanelProps) {
  const [mode, setMode] = useState<PromoteMode>(defaultValues?.mode ?? 'keep_empire');
  const [maxPlayers, setMaxPlayers] = useState(defaultValues?.maxPlayers ?? 6);
  const [fogOfWar, setFogOfWar] = useState(defaultValues?.fogOfWar ?? true);
  const [turnMode, setTurnMode] = useState<TurnMode>(defaultValues?.turnMode ?? 'all_ready');
  const [tick, setTick] = useState<ScheduledTickHours>(defaultValues?.scheduledTickHours ?? 24);

  if (!activeSave) {
    return (
      <EmptyState
        icon={<Users />}
        title="Save to Cloud first"
        description="Multiplayer lobbies are promoted from a Solo Cloud Save. Upload your Local Sandbox to continue."
        className={cx('rounded-md border border-dashed border-line', className)}
      />
    );
  }

  const liveCode = promotedInviteCode ?? (activeSave.isMultiplayer ? activeSave.inviteCode : undefined);
  if (activeSave.isMultiplayer || promotedInviteCode) {
    return (
      <div className={cx('flex flex-col gap-4', className)}>
        <div className="flex items-center gap-2">
          <span className="font-display text-[14px] font-semibold text-ink truncate">{activeSave.name}</span>
          <CampaignStageBadge stage={activeSave.campaignStage} current />
          {activeSave.isMultiplayer && (
            <span className="zk-num text-[11px] text-ink-3 ml-auto">
              {activeSave.memberCount ?? 1}/{activeSave.maxPlayers ?? maxPlayers} players
            </span>
          )}
        </div>
        {liveCode ? (
          <InviteSuccess
            code={liveCode}
            onInviteCopied={onInviteCopied}
            onRotateInvite={onRotateInvite}
            isRotatingInvite={isRotatingInvite}
          />
        ) : (
          <div className="flex flex-col items-start gap-2.5">
            <p className="text-xs text-ink-2">This lobby has no active invite code.</p>
            {onRotateInvite ? (
              <Button variant="secondary" size="sm" icon={<RefreshCw />} loading={isRotatingInvite} onClick={onRotateInvite}>
                Generate new code
              </Button>
            ) : (
              <p className="text-xs text-ink-3">Ask the host to rotate one.</p>
            )}
          </div>
        )}
      </div>
    );
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onPromote({
      mode,
      maxPlayers,
      fogOfWar,
      turnMode,
      scheduledTickHours: turnMode === 'scheduled' ? tick : undefined,
    });
  };

  return (
    <form onSubmit={submit} className={cx('flex flex-col gap-5', className)}>
      <div className="flex items-center gap-2 text-xs text-ink-2">
        Promoting
        <span className="font-display text-[13px] font-semibold text-ink truncate">{activeSave.name}</span>
        <span className="zk-num text-ink-3">SD {formatInt(activeSave.stardate)}</span>
      </div>

      <fieldset>
        <legend className="sr-only">Promotion mode</legend>
        <SectionHeader label="Starting conditions" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <OptionCard
            name="promote-mode"
            value="keep_empire"
            checked={mode === 'keep_empire'}
            onSelect={() => setMode('keep_empire')}
            icon={<Crown />}
            title="Keep my empire"
            description="Your empire, colonies, discoveries and stardate carry over. Joiners spawn in balanced unclaimed frontier sectors."
          />
          <OptionCard
            name="promote-mode"
            value="fresh_start"
            checked={mode === 'fresh_start'}
            onSelect={() => setMode('fresh_start')}
            icon={<Repeat2 />}
            title="Fresh start"
            description="Clone the same galaxy seed into a new balanced lobby. Your solo save stays untouched for history."
          />
        </div>
      </fieldset>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
        <Slider
          label="Max players"
          value={maxPlayers}
          min={2}
          max={maxPlayersLimit}
          step={1}
          onChange={setMaxPlayers}
          format={(v) => String(v)}
        />
        <ToggleSwitch
          checked={fogOfWar}
          onChange={setFogOfWar}
          label={
            <span className="inline-flex items-center gap-1.5 [&_svg]:size-3.5">
              <EyeOff aria-hidden className="text-signal" /> Competitive fog of war
            </span>
          }
          description="Rival claims and unscouted telemetry stay hidden until scouted or shared by treaty."
        />
      </div>

      <div>
        <SectionHeader label="Turn mode" />
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedChoice<TurnMode>
            name="turn-mode"
            aria-label="Turn mode"
            value={turnMode}
            onChange={setTurnMode}
            options={[
              { value: 'manual', label: 'Host advance', icon: <Hand /> },
              { value: 'all_ready', label: 'All ready', icon: <UsersRound /> },
              { value: 'scheduled', label: 'Scheduled', icon: <Timer /> },
            ]}
          />
          {turnMode === 'scheduled' && (
            <Select
              aria-label="Tick interval"
              size="sm"
              value={`${tick}` as `${ScheduledTickHours}`}
              options={TICK_OPTIONS}
              onChange={(v) => setTick(Number(v) as ScheduledTickHours)}
              className="w-40"
            />
          )}
        </div>
        <p className="mt-2 text-xs text-ink-3">{TURN_MODE_COPY[turnMode]}</p>
      </div>

      <div className="flex items-center gap-3 border-t border-line pt-4">
        {error ? (
          <p role="alert" className="flex-1 text-xs text-danger">
            {error}
          </p>
        ) : (
          <p className="flex-1 text-xs text-ink-3">A fresh invite code is generated on promotion.</p>
        )}
        <Button type="submit" variant="primary" icon={<Users />} loading={isPromoting}>
          Promote to Lobby
        </Button>
      </div>
    </form>
  );
}
