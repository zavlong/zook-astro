import { useMemo, useState } from 'react';
import { CampaignManagerModal, type CampaignManagerTab, type PromoteLobbyInput } from '../campaign';
import { SyncStatusPill, toast } from '../ui';
import {
  campaignSyncToPillStatus,
  toCampaignSaveSummary,
  toCheckpointSummary,
  useCampaign,
} from '../../core/campaign';
import { isApiError } from '../../core/api/client';
import { useSession } from '../../core/api/useSession';
import { shellCommands } from './shellEvents';

export interface CampaignManagerHostProps {
  open: boolean;
  onClose: () => void;
  tab: CampaignManagerTab;
  onTabChange: (tab: CampaignManagerTab) => void;
}

/**
 * Shell container wiring `CampaignManagerModal` (presentational Wave 1 scaffold)
 * to `CampaignContext` & `galaxiesApi` mutations.
 */
export function CampaignManagerHost({ open, onClose, tab, onTabChange }: CampaignManagerHostProps) {
  const campaign = useCampaign();
  const { user } = useSession();

  const [busySaveId, setBusySaveId] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [isCreatingCp, setIsCreatingCp] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [deletingCpId, setDeletingCpId] = useState<string | null>(null);
  const [isPromoting, setIsPromoting] = useState(false);
  const [promoteError, setPromoteError] = useState<string | null>(null);
  const [promotedInviteCode, setPromotedInviteCode] = useState<string | null>(null);
  const [isRotatingInvite, setIsRotatingInvite] = useState(false);

  const soloSaves = useMemo(
    () => campaign.soloSaves.map((g) => toCampaignSaveSummary(g, user?.id)),
    [campaign.soloSaves, user?.id]
  );
  const lobbies = useMemo(
    () => campaign.lobbies.map((g) => toCampaignSaveSummary(g, user?.id)),
    [campaign.lobbies, user?.id]
  );
  const activeSave = useMemo(
    () => (campaign.activeGalaxy ? toCampaignSaveSummary(campaign.activeGalaxy, user?.id) : null),
    [campaign.activeGalaxy, user?.id]
  );
  const checkpoints = useMemo(
    () => campaign.checkpoints.map(toCheckpointSummary),
    [campaign.checkpoints]
  );

  const handleLoadSave = (id: string) => {
    setBusySaveId(id);
    setPromotedInviteCode(null);
    setPromoteError(null);
    void campaign.loadCampaign(id).finally(() => setBusySaveId(null));
  };

  const handleRenameSave = (id: string, name: string) => {
    setBusySaveId(id);
    void campaign
      .renameCampaign(id, name)
      .catch((err) =>
        toast({
          tone: 'danger',
          title: 'Could not rename campaign',
          description: isApiError(err) ? err.message : undefined,
        })
      )
      .finally(() => setBusySaveId(null));
  };

  const handleDeleteSave = (id: string) => {
    setBusySaveId(id);
    void campaign
      .deleteCampaign(id)
      .catch((err) =>
        toast({
          tone: 'danger',
          title: 'Could not delete campaign',
          description: isApiError(err) ? err.message : undefined,
        })
      )
      .finally(() => setBusySaveId(null));
  };

  const handleJoinLobby = (inviteCode: string) => {
    setJoinError(null);
    setIsJoining(true);
    void campaign
      .joinLobbyByInvite(inviteCode)
      .then(() => {
        setJoinError(null);
      })
      .catch((err) => {
        setJoinError(isApiError(err) ? err.message : 'Invalid or expired invite code.');
      })
      .finally(() => setIsJoining(false));
  };

  const handleCreateCheckpoint = (label: string) => {
    setIsCreatingCp(true);
    void campaign
      .createCheckpoint(label)
      .catch((err) =>
        toast({
          tone: 'danger',
          title: 'Could not create checkpoint',
          description: isApiError(err) ? err.message : undefined,
        })
      )
      .finally(() => setIsCreatingCp(false));
  };

  const handleRestoreCheckpoint = (cpId: string) => {
    setRestoringId(cpId);
    void campaign
      .restoreCheckpoint(cpId)
      .catch((err) =>
        toast({
          tone: 'danger',
          title: 'Could not restore checkpoint',
          description: isApiError(err) ? err.message : undefined,
        })
      )
      .finally(() => setRestoringId(null));
  };

  const handleDeleteCheckpoint = (cpId: string) => {
    setDeletingCpId(cpId);
    void campaign
      .deleteCheckpoint(cpId)
      .catch((err) =>
        toast({
          tone: 'danger',
          title: 'Could not delete checkpoint',
          description: isApiError(err) ? err.message : undefined,
        })
      )
      .finally(() => setDeletingCpId(null));
  };

  const handlePromote = (input: PromoteLobbyInput) => {
    if (!campaign.galaxyId) return;
    setPromoteError(null);
    setIsPromoting(true);
    const intervalSeconds =
      input.turnMode === 'scheduled' ? (input.scheduledTickHours ?? 24) * 3600 : 0;
    void campaign
      .promoteToLobby(campaign.galaxyId, {
        mode: input.mode,
        maxPlayers: input.maxPlayers,
        fogOfWar: input.fogOfWar,
        turnConfig: {
          mode: input.turnMode,
          intervalSeconds,
          autoAdvanceAllReady: input.turnMode === 'all_ready',
        },
      })
      .then((res) => setPromotedInviteCode(res.inviteCode))
      .catch((err) =>
        setPromoteError(isApiError(err) ? err.message : 'Could not promote campaign.')
      )
      .finally(() => setIsPromoting(false));
  };

  const canRotateInvite = Boolean(
    activeSave?.isMultiplayer &&
      campaign.activeGalaxy &&
      user?.id &&
      campaign.activeGalaxy.ownerUserId === user.id
  );

  const handleRotateInvite = () => {
    if (!campaign.galaxyId) return;
    setPromoteError(null);
    setIsRotatingInvite(true);
    void campaign
      .rotateInviteCode(campaign.galaxyId)
      .then((newCode) => setPromotedInviteCode(newCode))
      .catch((err) =>
        toast({
          tone: 'danger',
          title: 'Could not generate invite code',
          description: isApiError(err) ? err.message : undefined,
        })
      )
      .finally(() => setIsRotatingInvite(false));
  };

  return (
    <CampaignManagerModal
      open={open}
      onClose={onClose}
      tab={tab}
      onTabChange={onTabChange}
      isLocalSandbox={campaign.isLocalSandbox}
      isAuthenticated={campaign.isAuthenticated}
      isSaving={campaign.isSavingToCloud}
      onSaveToCloud={() => {
        void campaign.saveToCloud();
      }}
      soloSaves={soloSaves}
      lobbies={lobbies}
      activeSaveId={campaign.galaxyId}
      busySaveId={busySaveId}
      isLoading={campaign.isLoadingSaves}
      onLoadSave={handleLoadSave}
      onRenameSave={handleRenameSave}
      onDeleteSave={handleDeleteSave}
      onJoinLobby={handleJoinLobby}
      isJoining={isJoining}
      joinError={joinError}
      onNewGame={() => {
        onClose();
        shellCommands.openNewGame();
      }}
      onInviteCopied={(code) => toast({ tone: 'ok', title: 'Invite code copied', description: code })}
      checkpoints={{
        checkpoints,
        currentStardate: campaign.stardate,
        onCreate: handleCreateCheckpoint,
        onRestore: handleRestoreCheckpoint,
        onDelete: handleDeleteCheckpoint,
        isCreating: isCreatingCp,
        restoringId,
        deletingId: deletingCpId,
        isLoading: campaign.isLoadingCheckpoints,
      }}
      promote={{
        activeSave,
        onPromote: handlePromote,
        isPromoting,
        promotedInviteCode,
        error: promoteError,
        onInviteCopied: (code) => toast({ tone: 'ok', title: 'Invite code copied', description: code }),
        onRotateInvite: canRotateInvite ? handleRotateInvite : undefined,
        isRotatingInvite,
      }}
      footer={<SyncStatusPill status={campaignSyncToPillStatus(campaign.syncStatus)} />}
    />
  );
}
