import React, { useState } from 'react';
import { ChevronsUpDown, HardDrive, Globe2, Users, Check, KeyRound, FolderKanban, CloudUpload, RefreshCw } from 'lucide-react';
import { Popover, Badge, Button, TextField, EmptyState, toast } from '../ui';
import { isApiError, type GalaxyRecord } from '../../core/api';
import { useSession } from '../../core/api/useSession';
import { useOptionalCampaign } from '../../core/campaign';
import { cx } from '../../core/utils/cx';
import { InviteCodePill } from '../campaign/InviteCodePill';
import { shellCommands } from './shellEvents';

export interface Workspace {
  id: string;
  name: string;
  kind: 'local' | 'galaxy';
}

export const LOCAL_WORKSPACE: Workspace = { id: 'local', name: 'Local sandbox', kind: 'local' };
export const GALAXIES_QUERY_KEY = ['galaxies', 'list'] as const;

export interface LobbySwitcherProps {
  workspace: Workspace;
  onChange: (ws: Workspace) => void;
  isAuthenticated: boolean;
  onRequestSignIn: () => void;
}

const toWorkspace = (g: GalaxyRecord): Workspace => ({ id: g.id, name: g.name, kind: 'galaxy' });

/** Workspace / campaign & multiplayer galaxy lobby switcher backed by CampaignContext. */
export function LobbySwitcher({ workspace: propWorkspace, onChange, isAuthenticated: propAuth, onRequestSignIn }: LobbySwitcherProps) {
  const campaign = useOptionalCampaign();
  const { user } = useSession();
  const [invite, setInvite] = useState('');
  const [isJoining, setIsJoining] = useState(false);
  const [isRotating, setIsRotating] = useState(false);

  const workspace = campaign?.workspace ?? propWorkspace;
  const isAuthenticated = campaign?.isAuthenticated ?? propAuth;
  const isLocalSandbox = campaign ? campaign.isLocalSandbox : workspace.kind === 'local';
  const galaxiesList = campaign?.allGalaxies ?? [];
  const isLoading = campaign?.isLoadingSaves ?? false;
  const activeGalaxy = campaign?.activeGalaxy ?? null;
  const isActiveLobby = Boolean(
    activeGalaxy && (activeGalaxy.isMultiplayer || activeGalaxy.visibility === 'lobby')
  );
  const canRotateInvite = Boolean(
    isActiveLobby && activeGalaxy && user?.id && activeGalaxy.ownerUserId === user.id
  );

  const handleSelectWorkspace = (ws: Workspace) => {
    if (campaign) {
      if (ws.kind === 'local') campaign.switchToLocalSandbox();
      else void campaign.loadCampaign(ws.id);
      return;
    }
    onChange(ws);
  };

  const handleJoin = async (code: string) => {
    if (!campaign) return;
    setIsJoining(true);
    try {
      await campaign.joinLobbyByInvite(code.trim().toUpperCase());
      setInvite('');
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not join lobby',
        description: isApiError(err) ? err.message : undefined,
      });
    } finally {
      setIsJoining(false);
    }
  };

  const handleRotateInvite = async () => {
    if (!campaign || !activeGalaxy) return;
    setIsRotating(true);
    try {
      await campaign.rotateInviteCode(activeGalaxy.id);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not generate invite code',
        description: isApiError(err) ? err.message : undefined,
      });
    } finally {
      setIsRotating(false);
    }
  };

  const Icon = workspace.kind === 'local' ? HardDrive : Globe2;

  return (
    <Popover
      label="Switch workspace"
      align="end"
      width={348}
      trigger={({ toggle, open, triggerProps }) => (
        <button
          type="button"
          onClick={toggle}
          className={cx(
            'h-7 max-w-[180px] pl-2 pr-1.5 rounded-sm inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer',
            'border border-rim bg-fill-1 shadow-[inset_0_1px_0_var(--zk-spec)] hover:border-line-strong hover:bg-fill-2 text-ink transition-colors',
            open && 'bg-fill-2 border-signal/40'
          )}
          {...triggerProps}
        >
          <Icon className="size-3.5 text-signal shrink-0" aria-hidden />
          <span className="truncate">{workspace.name}</span>
          <ChevronsUpDown className="size-3 text-ink-3 shrink-0" aria-hidden />
        </button>
      )}
    >
      {(close) => {
        const pick = (ws: Workspace) => {
          handleSelectWorkspace(ws);
          close();
        };
        return (
          <div>
            <div className="px-3 pt-2.5 pb-1.5 zk-label">Workspace</div>
            <WorkspaceRow
              icon={<HardDrive />}
              name={LOCAL_WORKSPACE.name}
              meta="This device"
              active={workspace.id === 'local'}
              onClick={() => pick(LOCAL_WORKSPACE)}
            />
            <div className="px-3 pt-3 pb-1.5 zk-label border-t border-line mt-1.5">Cloud saves &amp; lobbies</div>
            {!isAuthenticated ? (
              <EmptyState
                title="Sign in to join lobbies"
                description="Save your sandbox to the cloud or join shared multiplayer galaxies."
                action={
                  <Button size="sm" variant="primary" onClick={() => (close(), onRequestSignIn())}>
                    Sign in
                  </Button>
                }
                className="py-4"
              />
            ) : isLoading ? (
              <div className="px-3 py-3 text-xs text-ink-3">Loading saves &amp; lobbies…</div>
            ) : galaxiesList.length === 0 ? (
              <div className="px-3 py-3 text-xs text-ink-3">No cloud saves yet — save your sandbox or join with a code.</div>
            ) : (
              <div className="max-h-56 overflow-y-auto">
                {galaxiesList.map((g) => (
                  <WorkspaceRow
                    key={g.id}
                    icon={<Globe2 />}
                    name={g.name}
                    meta={
                      g.isMultiplayer || g.visibility === 'lobby' ? (
                        <span className="inline-flex items-center gap-1 zk-num">
                          <Users className="size-3" aria-hidden />
                          {g.memberCount ?? 1}/{g.maxPlayers}
                        </span>
                      ) : (
                        <span className="zk-num">SD {g.currentStardate ?? 2200}</span>
                      )
                    }
                    badge={g.isMultiplayer || g.visibility === 'lobby' ? 'lobby' : g.campaignStage}
                    active={workspace.id === g.id}
                    onClick={() => pick(toWorkspace(g))}
                  />
                ))}
              </div>
            )}
            {isAuthenticated && isActiveLobby && activeGalaxy && (
              <div className="px-3 py-3 border-t border-line mt-1.5 bg-fill-1/60 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="zk-label !text-signal">Share this lobby</span>
                  {canRotateInvite && (
                    <Button
                      variant="ghost"
                      size="xs"
                      icon={<RefreshCw />}
                      loading={isRotating}
                      onClick={() => void handleRotateInvite()}
                    >
                      New code
                    </Button>
                  )}
                </div>
                {activeGalaxy.inviteCode ? (
                  <InviteCodePill
                    code={activeGalaxy.inviteCode}
                    onCopied={(c) => toast({ tone: 'ok', title: 'Invite code copied', description: c })}
                    className="w-full justify-between"
                  />
                ) : canRotateInvite ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<RefreshCw />}
                    loading={isRotating}
                    className="w-full justify-center"
                    onClick={() => void handleRotateInvite()}
                  >
                    Generate code
                  </Button>
                ) : (
                  <p className="text-[11px] text-ink-3">No active invite code yet.</p>
                )}
                <p className="text-[11px] text-ink-3 leading-snug">
                  Send this code to friends so they can join below.
                </p>
              </div>
            )}
            {isAuthenticated && (
              <form
                className="flex items-end gap-2 px-3 py-3 border-t border-line"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (invite.trim()) void handleJoin(invite);
                }}
              >
                <TextField
                  label="Join another lobby"
                  size="sm"
                  value={invite}
                  onChange={(e) => setInvite(e.target.value)}
                  placeholder="Paste code (GAL-…)"
                  autoComplete="off"
                  spellCheck={false}
                  className="flex-1 [&_input]:font-mono [&_input]:uppercase [&_input]:tracking-[0.08em]"
                />
                <Button type="submit" size="sm" icon={<KeyRound />} loading={isJoining} disabled={!invite.trim()}>
                  Join
                </Button>
              </form>
            )}
            <div className="px-3 py-2.5 border-t border-line bg-fill-1">
              <Button
                variant={isLocalSandbox ? 'primary' : 'secondary'}
                size="sm"
                icon={isLocalSandbox ? <CloudUpload /> : <FolderKanban />}
                className="w-full justify-center"
                onClick={() => {
                  close();
                  shellCommands.openCampaignManager('saves');
                }}
              >
                Manage Campaigns / Save to Cloud
              </Button>
            </div>
          </div>
        );
      }}
    </Popover>
  );
}

function WorkspaceRow({
  icon,
  name,
  meta,
  badge,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  name: string;
  meta?: React.ReactNode;
  badge?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active || undefined}
      className="w-full flex items-center gap-2.5 px-3 h-9 text-left cursor-pointer text-ink-2 hover:text-ink hover:bg-fill-2 aria-[current]:text-ink aria-[current]:bg-fill-1 [&_svg]:size-3.5"
    >
      <span className="text-ink-3 shrink-0">{icon}</span>
      <span className="flex-1 min-w-0 truncate text-[13px]">{name}</span>
      {badge && <Badge>{badge}</Badge>}
      {meta && <span className="text-[11px] text-ink-3 shrink-0">{meta}</span>}
      <Check className={cx('text-accent shrink-0', !active && 'invisible')} aria-hidden />
    </button>
  );
}
