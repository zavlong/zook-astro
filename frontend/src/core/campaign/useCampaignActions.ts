import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import {
  galaxiesApi,
  type CampaignCheckpoint,
  type CreateGalaxyInput,
  type GalaxyRecord,
  type PromoteLobbyInput,
  type PromoteLobbyResponse,
} from '../api/galaxiesApi';
import { isApiError } from '../api/client';
import { toast } from '../../components/ui';
import {
  DEFAULT_RESUME_STATE,
  galaxyToWorkspace,
  LOCAL_WORKSPACE_REF,
  type DebouncedResumeSync,
  type ResumeState,
  type WorkspaceRef,
} from './campaignHelpers';

export const CAMPAIGN_LIST_QUERY_KEY = ['galaxies', 'list'] as const;
export const checkpointsQueryKey = (galaxyId: string) =>
  ['galaxies', galaxyId, 'checkpoints'] as const;

export interface UseCampaignActionsArgs {
  qc: QueryClient;
  userId?: string | null;
  isAuthenticated: boolean;
  workspaceId: string;
  galaxyId: string | null;
  resumeSync: DebouncedResumeSync;
  autoSaveTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  commitWorkspace: (ws: WorkspaceRef) => void;
  setActiveGalaxyOverride: Dispatch<SetStateAction<GalaxyRecord | null>>;
  setResumeState: Dispatch<SetStateAction<ResumeState>>;
  setLocalSyncState: Dispatch<SetStateAction<'idle' | 'saving' | 'saved' | 'error'>>;
}

export function useCampaignActions({
  qc,
  userId,
  isAuthenticated,
  workspaceId,
  galaxyId,
  resumeSync,
  autoSaveTimerRef,
  commitWorkspace,
  setActiveGalaxyOverride,
  setResumeState,
  setLocalSyncState,
}: UseCampaignActionsArgs) {
  const refreshSaves = useCallback(async () => {
    if (!isAuthenticated) return;
    await qc.invalidateQueries({ queryKey: CAMPAIGN_LIST_QUERY_KEY });
  }, [isAuthenticated, qc]);

  const loadCampaign = useCallback(
    async (id: string): Promise<GalaxyRecord | null> => {
      if (!isAuthenticated) return null;
      resumeSync.cancel();
      setLocalSyncState('saving');
      try {
        const gal = await galaxiesApi.getGalaxy(id);
        setActiveGalaxyOverride(gal);
        commitWorkspace(galaxyToWorkspace(gal));
        setLocalSyncState('saved');
        try {
          const members = await galaxiesApi.listMembers(id);
          const mine = userId ? members.find((m) => m.userId === userId) : members[0];
          if (mine) {
            setResumeState({
              lastScale: mine.lastScale || 'galaxy',
              lastSectorCoord: mine.lastSectorCoord || '',
              lastSystemKey: mine.lastSystemKey || '',
              lastPlanetKey: mine.lastPlanetKey || '',
              lastSurfacePose: mine.lastSurfacePose || {},
              readyForTurn: Boolean(mine.readyForTurn),
            });
          }
        } catch {
          // Member resume hydrate is best-effort
        }
        void qc.invalidateQueries({ queryKey: checkpointsQueryKey(id) });
        return gal;
      } catch (err) {
        setLocalSyncState('error');
        toast({
          tone: 'danger',
          title: 'Could not load campaign',
          description: isApiError(err) ? err.message : undefined,
        });
        return null;
      }
    },
    [isAuthenticated, resumeSync, setLocalSyncState, setActiveGalaxyOverride, commitWorkspace, userId, setResumeState, qc]
  );

  const switchToLocalSandbox = useCallback(() => {
    resumeSync.cancel();
    if (autoSaveTimerRef.current !== null) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    setActiveGalaxyOverride(null);
    setResumeState(DEFAULT_RESUME_STATE);
    setLocalSyncState('idle');
    commitWorkspace(LOCAL_WORKSPACE_REF);
  }, [resumeSync, autoSaveTimerRef, setActiveGalaxyOverride, setResumeState, setLocalSyncState, commitWorkspace]);

  const createCampaign = useCallback(
    async (input: CreateGalaxyInput): Promise<GalaxyRecord> => {
      setLocalSyncState('saving');
      try {
        const gal = await galaxiesApi.createGalaxy(input);
        setActiveGalaxyOverride(gal);
        commitWorkspace(galaxyToWorkspace(gal));
        setLocalSyncState('saved');
        await qc.invalidateQueries({ queryKey: CAMPAIGN_LIST_QUERY_KEY });
        toast({ tone: 'ok', title: `Created ${gal.name}` });
        return gal;
      } catch (err) {
        setLocalSyncState('error');
        throw err;
      }
    },
    [setLocalSyncState, setActiveGalaxyOverride, commitWorkspace, qc]
  );

  const renameCampaign = useCallback(
    async (id: string, name: string): Promise<GalaxyRecord> => {
      setLocalSyncState('saving');
      try {
        const updated = await galaxiesApi.updateGalaxy(id, { name });
        if (workspaceId === id) {
          setActiveGalaxyOverride(updated);
          commitWorkspace(galaxyToWorkspace(updated));
        }
        setLocalSyncState('saved');
        await qc.invalidateQueries({ queryKey: CAMPAIGN_LIST_QUERY_KEY });
        return updated;
      } catch (err) {
        setLocalSyncState('error');
        throw err;
      }
    },
    [workspaceId, setLocalSyncState, setActiveGalaxyOverride, commitWorkspace, qc]
  );

  const deleteCampaign = useCallback(
    async (id: string): Promise<void> => {
      await galaxiesApi.deleteGalaxy(id);
      if (workspaceId === id) switchToLocalSandbox();
      await qc.invalidateQueries({ queryKey: CAMPAIGN_LIST_QUERY_KEY });
      toast({ tone: 'neutral', title: 'Campaign deleted' });
    },
    [workspaceId, switchToLocalSandbox, qc]
  );

  const joinLobbyByInvite = useCallback(
    async (inviteCode: string): Promise<GalaxyRecord> => {
      const { galaxy } = await galaxiesApi.joinByInvite({ inviteCode: inviteCode.trim() });
      setActiveGalaxyOverride(galaxy);
      commitWorkspace(galaxyToWorkspace(galaxy));
      await qc.invalidateQueries({ queryKey: CAMPAIGN_LIST_QUERY_KEY });
      toast({ tone: 'ok', title: `Joined ${galaxy.name}` });
      return galaxy;
    },
    [setActiveGalaxyOverride, commitWorkspace, qc]
  );

  const promoteToLobby = useCallback(
    async (id: string, input: PromoteLobbyInput): Promise<PromoteLobbyResponse> => {
      const res = await galaxiesApi.promoteToLobby(id, input);
      await qc.invalidateQueries({ queryKey: CAMPAIGN_LIST_QUERY_KEY });
      if (input.mode === 'keep_empire') {
        setActiveGalaxyOverride(res.galaxy);
        commitWorkspace(galaxyToWorkspace(res.galaxy));
      }
      toast({
        tone: 'ok',
        title: input.mode === 'keep_empire' ? 'Promoted to Multiplayer Lobby' : 'Lobby created from seed',
        description: `Invite code: ${res.inviteCode}`,
      });
      return res;
    },
    [setActiveGalaxyOverride, commitWorkspace, qc]
  );

  const rotateInviteCode = useCallback(
    async (id: string): Promise<string> => {
      const res = await galaxiesApi.rotateInviteCode(id);
      qc.setQueryData<GalaxyRecord[]>(CAMPAIGN_LIST_QUERY_KEY, (prev) =>
        prev ? prev.map((g) => (g.id === id ? { ...g, inviteCode: res.inviteCode } : g)) : prev
      );
      setActiveGalaxyOverride((prev) =>
        prev && prev.id === id ? { ...prev, inviteCode: res.inviteCode } : prev
      );
      await qc.invalidateQueries({ queryKey: CAMPAIGN_LIST_QUERY_KEY });
      toast({
        tone: 'ok',
        title: 'New invite code generated',
        description: res.inviteCode,
      });
      return res.inviteCode;
    },
    [qc, setActiveGalaxyOverride]
  );

  const createCheckpoint = useCallback(
    async (label: string, snapshot?: Record<string, unknown>): Promise<CampaignCheckpoint> => {
      if (!galaxyId) throw new Error('No active cloud campaign');
      const cp = await galaxiesApi.createCheckpoint(galaxyId, { label, snapshot });
      await qc.invalidateQueries({ queryKey: checkpointsQueryKey(galaxyId) });
      toast({ tone: 'ok', title: `Checkpoint "${cp.label}" saved` });
      return cp;
    },
    [galaxyId, qc]
  );

  const restoreCheckpoint = useCallback(
    async (cpId: string): Promise<CampaignCheckpoint> => {
      if (!galaxyId) throw new Error('No active cloud campaign');
      const { galaxy, checkpoint } = await galaxiesApi.restoreCheckpoint(galaxyId, cpId);
      setActiveGalaxyOverride(galaxy);
      await qc.invalidateQueries({ queryKey: CAMPAIGN_LIST_QUERY_KEY });
      await qc.invalidateQueries({ queryKey: checkpointsQueryKey(galaxyId) });
      toast({ tone: 'ok', title: `Restored "${checkpoint.label}"` });
      return checkpoint;
    },
    [galaxyId, setActiveGalaxyOverride, qc]
  );

  const deleteCheckpoint = useCallback(
    async (cpId: string): Promise<void> => {
      if (!galaxyId) return;
      await galaxiesApi.deleteCheckpoint(galaxyId, cpId);
      await qc.invalidateQueries({ queryKey: checkpointsQueryKey(galaxyId) });
      toast({ tone: 'neutral', title: 'Checkpoint removed' });
    },
    [galaxyId, qc]
  );

  return {
    refreshSaves,
    loadCampaign,
    switchToLocalSandbox,
    createCampaign,
    renameCampaign,
    deleteCampaign,
    joinLobbyByInvite,
    promoteToLobby,
    rotateInviteCode,
    createCheckpoint,
    restoreCheckpoint,
    deleteCheckpoint,
  };
}
