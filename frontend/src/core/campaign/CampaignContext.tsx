import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  galaxiesApi,
  type CampaignCheckpoint,
  type CampaignStage,
  type CreateGalaxyInput,
  type GalaxyRecord,
  type ImportSandboxInput,
  type PromoteLobbyInput,
  type PromoteLobbyResponse,
  type TurnConfig,
  type UpdateResumeStateInput,
} from '../api/galaxiesApi';
import { isApiError } from '../api/client';
import { useSession } from '../api/useSession';
import { universeCache } from '../storage/universeCache';
import { toast } from '../../components/ui';
import { shellCommands } from '../../components/shell/shellEvents';
import {
  createDebouncedResumeSync,
  DEFAULT_RESUME_STATE,
  DEFAULT_TURN_CONFIG,
  galaxyToWorkspace,
  hasPendingCloudUpload,
  mergeResumeState,
  readStoredWorkspace,
  setPendingCloudUpload,
  writeStoredWorkspace,
  type CampaignSyncStatus,
  type ResumeState,
  type WorkspaceRef,
} from './campaignHelpers';
import {
  createSnapshotCollectorRegistry,
  type SandboxSnapshotGetter,
  type SnapshotCollectorRegistry,
} from './useSandboxSnapshotCollector';
import {
  CAMPAIGN_LIST_QUERY_KEY,
  checkpointsQueryKey,
  useCampaignActions,
} from './useCampaignActions';

export { CAMPAIGN_LIST_QUERY_KEY, checkpointsQueryKey };

export interface SaveToCloudOptions {
  name?: string;
  campaignStage?: CampaignStage;
}

export interface CampaignContextValue {
  activeGalaxy: GalaxyRecord | null;
  galaxyId: string | null;
  workspace: WorkspaceRef;
  campaignStage: CampaignStage;
  isLocalSandbox: boolean;
  isAuthenticated: boolean;
  syncStatus: CampaignSyncStatus;
  stardate: number;
  turnConfig: TurnConfig;
  resumeState: ResumeState;
  allGalaxies: GalaxyRecord[];
  soloSaves: GalaxyRecord[];
  lobbies: GalaxyRecord[];
  checkpoints: CampaignCheckpoint[];
  isLoadingSaves: boolean;
  isLoadingCheckpoints: boolean;
  isSavingToCloud: boolean;
  loadCampaign: (id: string) => Promise<GalaxyRecord | null>;
  createCampaign: (input: CreateGalaxyInput) => Promise<GalaxyRecord>;
  switchToLocalSandbox: () => void;
  renameCampaign: (id: string, name: string) => Promise<GalaxyRecord>;
  deleteCampaign: (id: string) => Promise<void>;
  joinLobbyByInvite: (inviteCode: string) => Promise<GalaxyRecord>;
  promoteToLobby: (id: string, input: PromoteLobbyInput) => Promise<PromoteLobbyResponse>;
  createCheckpoint: (label: string, snapshot?: Record<string, unknown>) => Promise<CampaignCheckpoint>;
  restoreCheckpoint: (cpId: string) => Promise<CampaignCheckpoint>;
  deleteCheckpoint: (cpId: string) => Promise<void>;
  syncResumeState: (patch: UpdateResumeStateInput) => void;
  scheduleAutoSave: (metaPatch?: Record<string, unknown>) => void;
  saveToCloud: (opts?: SaveToCloudOptions) => Promise<GalaxyRecord | null>;
  collectSandboxSnapshot: (opts?: SaveToCloudOptions) => ImportSandboxInput;
  registerSnapshotCollector: (sourceId: string, getter: SandboxSnapshotGetter) => () => void;
  snapshotRegistry: SnapshotCollectorRegistry;
  refreshSaves: () => Promise<void>;
}

const CampaignContext = createContext<CampaignContextValue | null>(null);

function useBrowserOnline(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean'
      ? true
      : navigator.onLine
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

export interface CampaignProviderProps {
  children: React.ReactNode;
}

export function CampaignProvider({ children }: CampaignProviderProps) {
  const qc = useQueryClient();
  const { user, isAuthenticated, isLoading: isSessionLoading } = useSession();
  const online = useBrowserOnline();

  const [workspace, setWorkspaceState] = useState<WorkspaceRef>(readStoredWorkspace);
  const [activeGalaxyOverride, setActiveGalaxyOverride] = useState<GalaxyRecord | null>(null);
  const [localSyncState, setLocalSyncState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [isSavingToCloud, setIsSavingToCloud] = useState(false);
  const [resumeState, setResumeState] = useState<ResumeState>(DEFAULT_RESUME_STATE);

  const snapshotRegistry = useMemo(() => createSnapshotCollectorRegistry(), []);
  const pendingSaveOptsRef = useRef<SaveToCloudOptions | undefined>(undefined);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingAutoSaveMetaRef = useRef<Record<string, unknown>>({});

  const commitWorkspace = useCallback((ws: WorkspaceRef) => {
    setWorkspaceState(ws);
    writeStoredWorkspace(ws);
    universeCache.setActiveCloudGalaxyId(ws.kind === 'galaxy' ? ws.id : null);
  }, []);

  useEffect(() => {
    universeCache.setActiveCloudGalaxyId(workspace.kind === 'galaxy' ? workspace.id : null);
  }, [workspace]);

  const galaxiesQuery = useQuery({
    queryKey: CAMPAIGN_LIST_QUERY_KEY,
    queryFn: () => galaxiesApi.listGalaxies(true),
    enabled: isAuthenticated,
    staleTime: 30_000,
  });

  const allGalaxies = galaxiesQuery.data ?? [];
  const isLocalSandbox = !isAuthenticated || workspace.kind === 'local';

  const activeGalaxy = useMemo<GalaxyRecord | null>(() => {
    if (isLocalSandbox) return null;
    const fromList = allGalaxies.find((g) => g.id === workspace.id);
    if (fromList) return fromList;
    if (activeGalaxyOverride && activeGalaxyOverride.id === workspace.id) {
      return activeGalaxyOverride;
    }
    return null;
  }, [isLocalSandbox, allGalaxies, workspace.id, activeGalaxyOverride]);

  const galaxyId = activeGalaxy?.id ?? (isLocalSandbox ? null : workspace.id);
  const campaignStage: CampaignStage = activeGalaxy?.campaignStage ?? 'space';
  const stardate = activeGalaxy?.currentStardate ?? 2200;
  const turnConfig = activeGalaxy?.turnConfig ?? DEFAULT_TURN_CONFIG;

  const { soloSaves, lobbies } = useMemo(() => {
    const solo: GalaxyRecord[] = [];
    const multi: GalaxyRecord[] = [];
    for (const g of allGalaxies) {
      if (g.isMultiplayer || g.visibility === 'lobby') multi.push(g);
      else solo.push(g);
    }
    return { soloSaves: solo, lobbies: multi };
  }, [allGalaxies]);

  const checkpointsQuery = useQuery({
    queryKey: checkpointsQueryKey(galaxyId ?? '__none__'),
    queryFn: () => galaxiesApi.listCheckpoints(galaxyId!),
    enabled: isAuthenticated && Boolean(galaxyId) && !isLocalSandbox,
    staleTime: 15_000,
  });

  const resumeSync = useMemo(
    () =>
      createDebouncedResumeSync(async (targetId, patch) => {
        setLocalSyncState('saving');
        try {
          await galaxiesApi.updateResumeState(targetId, patch);
          setLocalSyncState('saved');
        } catch {
          setLocalSyncState('error');
        }
      }, 600),
    []
  );

  useEffect(() => {
    return () => {
      resumeSync.cancel();
      if (autoSaveTimerRef.current !== null) clearTimeout(autoSaveTimerRef.current);
    };
  }, [resumeSync]);

  const actions = useCampaignActions({
    qc,
    userId: user?.id,
    isAuthenticated,
    workspaceId: workspace.id,
    galaxyId,
    resumeSync,
    autoSaveTimerRef,
    commitWorkspace,
    setActiveGalaxyOverride,
    setResumeState,
    setLocalSyncState,
  });

  const syncResumeState = useCallback(
    (patch: UpdateResumeStateInput) => {
      setResumeState((prev) => mergeResumeState(prev, patch));
      if (!isAuthenticated || isLocalSandbox || !galaxyId) return;
      resumeSync.queue(galaxyId, patch);
    },
    [isAuthenticated, isLocalSandbox, galaxyId, resumeSync]
  );

  const scheduleAutoSave = useCallback(
    (metaPatch?: Record<string, unknown>) => {
      if (!isAuthenticated || isLocalSandbox || !galaxyId) return;
      if (metaPatch) {
        pendingAutoSaveMetaRef.current = { ...pendingAutoSaveMetaRef.current, ...metaPatch };
      }
      if (autoSaveTimerRef.current !== null) clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = setTimeout(() => {
        autoSaveTimerRef.current = null;
        const meta = pendingAutoSaveMetaRef.current;
        pendingAutoSaveMetaRef.current = {};
        const snap = snapshotRegistry.collect();
        setLocalSyncState('saving');
        void galaxiesApi
          .saveSnapshot(galaxyId, {
            config: snap.config,
            quantizerMap: snap.quantizerMap,
            snapshotMeta: { ...(snap.snapshotMeta ?? {}), ...meta },
          })
          .then(() => setLocalSyncState('saved'))
          .catch(() => setLocalSyncState('error'));
      }, 2000);
    },
    [isAuthenticated, isLocalSandbox, galaxyId, snapshotRegistry]
  );

  const runSandboxImport = useCallback(
    async (opts?: SaveToCloudOptions): Promise<GalaxyRecord | null> => {
      setIsSavingToCloud(true);
      setLocalSyncState('saving');
      try {
        const payload = snapshotRegistry.collect(opts);
        const res = await galaxiesApi.importSandbox(payload);
        setPendingCloudUpload(false);
        pendingSaveOptsRef.current = undefined;
        setActiveGalaxyOverride(res.galaxy);
        commitWorkspace(galaxyToWorkspace(res.galaxy));
        setLocalSyncState('saved');
        await qc.invalidateQueries({ queryKey: CAMPAIGN_LIST_QUERY_KEY });
        toast({
          tone: 'ok',
          title: `Saved "${res.galaxy.name}" to cloud`,
          description: `${res.imported.sectors} sectors · ${res.imported.empires} empires · ${res.imported.molecules} molecules`,
        });
        return res.galaxy;
      } catch (err) {
        setLocalSyncState('error');
        setPendingCloudUpload(false);
        toast({
          tone: 'danger',
          title: 'Cloud upload failed',
          description: isApiError(err) ? err.message : undefined,
        });
        return null;
      } finally {
        setIsSavingToCloud(false);
      }
    },
    [snapshotRegistry, commitWorkspace, qc]
  );

  const saveToCloud = useCallback(
    async (opts?: SaveToCloudOptions): Promise<GalaxyRecord | null> => {
      if (!isAuthenticated) {
        pendingSaveOptsRef.current = opts;
        setPendingCloudUpload(true);
        shellCommands.openAuth();
        return null;
      }
      return runSandboxImport(opts);
    },
    [isAuthenticated, runSandboxImport]
  );

  useEffect(() => {
    if (!isAuthenticated || isSessionLoading || isSavingToCloud) return;
    if (!hasPendingCloudUpload()) return;
    void runSandboxImport(pendingSaveOptsRef.current);
  }, [isAuthenticated, isSessionLoading, isSavingToCloud, runSandboxImport]);

  const syncStatus: CampaignSyncStatus = !online
    ? 'offline'
    : isLocalSandbox
      ? 'local'
      : localSyncState === 'saving' || isSavingToCloud
        ? 'saving'
        : localSyncState === 'error'
          ? 'error'
          : 'saved';

  const value = useMemo<CampaignContextValue>(
    () => ({
      activeGalaxy,
      galaxyId,
      workspace,
      campaignStage,
      isLocalSandbox,
      isAuthenticated,
      syncStatus,
      stardate,
      turnConfig,
      resumeState,
      allGalaxies,
      soloSaves,
      lobbies,
      checkpoints: checkpointsQuery.data ?? [],
      isLoadingSaves: galaxiesQuery.isLoading,
      isLoadingCheckpoints: checkpointsQuery.isLoading,
      isSavingToCloud,
      ...actions,
      syncResumeState,
      scheduleAutoSave,
      saveToCloud,
      collectSandboxSnapshot: (opts) => snapshotRegistry.collect(opts),
      registerSnapshotCollector: snapshotRegistry.register,
      snapshotRegistry,
    }),
    [
      activeGalaxy,
      galaxyId,
      workspace,
      campaignStage,
      isLocalSandbox,
      isAuthenticated,
      syncStatus,
      stardate,
      turnConfig,
      resumeState,
      allGalaxies,
      soloSaves,
      lobbies,
      checkpointsQuery.data,
      galaxiesQuery.isLoading,
      checkpointsQuery.isLoading,
      isSavingToCloud,
      actions,
      syncResumeState,
      scheduleAutoSave,
      saveToCloud,
      snapshotRegistry,
    ]
  );

  return <CampaignContext.Provider value={value}>{children}</CampaignContext.Provider>;
}

export function useCampaign(): CampaignContextValue {
  const ctx = useContext(CampaignContext);
  if (!ctx) throw new Error('useCampaign must be used inside <CampaignProvider>');
  return ctx;
}

export function useOptionalCampaign(): CampaignContextValue | null {
  return useContext(CampaignContext);
}
