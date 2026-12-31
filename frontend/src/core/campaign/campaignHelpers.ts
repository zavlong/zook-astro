/**
 * Pure helpers & debounced controllers for CampaignContext.
 * Decoupled from React so unit tests can exercise every transition cleanly in Node.
 */
import type {
  CampaignCheckpoint,
  CampaignScale,
  CampaignStage,
  GalaxyRecord,
  SurfacePose,
  TurnConfig,
  UpdateResumeStateInput,
} from '../api/galaxiesApi';
import type {
  CampaignCheckpointSummary,
  CampaignMemberRole,
  CampaignSaveSummary,
} from '../../components/campaign/types';
import type { SyncStatus } from '../../components/ui/SyncStatusPill';

export type CampaignSyncStatus = 'local' | 'saving' | 'saved' | 'error' | 'offline';

export interface WorkspaceRef {
  id: string;
  name: string;
  kind: 'local' | 'galaxy';
}

export interface ResumeState {
  lastScale: CampaignScale;
  lastSectorCoord: string;
  lastSystemKey: string;
  lastPlanetKey: string;
  lastSurfacePose: SurfacePose;
  readyForTurn: boolean;
}

export const WORKSPACE_STORAGE_KEY = 'zk:workspace';
export const PENDING_CLOUD_UPLOAD_KEY = 'zk:pending-cloud-upload';

export const LOCAL_WORKSPACE_REF: WorkspaceRef = {
  id: 'local',
  name: 'Local sandbox',
  kind: 'local',
};

export const DEFAULT_TURN_CONFIG: TurnConfig = {
  mode: 'manual',
  intervalSeconds: 0,
  autoAdvanceAllReady: false,
};

export const DEFAULT_RESUME_STATE: ResumeState = {
  lastScale: 'galaxy',
  lastSectorCoord: '',
  lastSystemKey: '',
  lastPlanetKey: '',
  lastSurfacePose: {},
  readyForTurn: false,
};

let pendingUploadMemory = false;

export function readStoredWorkspace(): WorkspaceRef {
  try {
    if (typeof localStorage === 'undefined') return LOCAL_WORKSPACE_REF;
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return LOCAL_WORKSPACE_REF;
    const parsed = JSON.parse(raw) as Partial<WorkspaceRef> | null;
    if (parsed && typeof parsed.id === 'string' && parsed.id.length > 0) {
      return {
        id: parsed.id,
        name: typeof parsed.name === 'string' && parsed.name ? parsed.name : parsed.id,
        kind: parsed.kind === 'galaxy' && parsed.id !== 'local' ? 'galaxy' : 'local',
      };
    }
  } catch {
    // Ignore storage read errors (private browsing / node tests)
  }
  return LOCAL_WORKSPACE_REF;
}

export function writeStoredWorkspace(ws: WorkspaceRef): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(ws));
    }
  } catch {
    // Ignore storage write errors
  }
}

export function setPendingCloudUpload(flag: boolean): void {
  pendingUploadMemory = flag;
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (flag) sessionStorage.setItem(PENDING_CLOUD_UPLOAD_KEY, '1');
      else sessionStorage.removeItem(PENDING_CLOUD_UPLOAD_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function hasPendingCloudUpload(): boolean {
  if (pendingUploadMemory) return true;
  try {
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage.getItem(PENDING_CLOUD_UPLOAD_KEY) === '1';
    }
  } catch {
    // Ignore storage errors
  }
  return false;
}

export function galaxyToWorkspace(g: GalaxyRecord): WorkspaceRef {
  return { id: g.id, name: g.name, kind: 'galaxy' };
}

export function toCampaignSaveSummary(
  g: GalaxyRecord,
  currentUserId?: string | null
): CampaignSaveSummary {
  const stage: CampaignStage = g.campaignStage || 'space';
  const role: CampaignMemberRole =
    currentUserId && g.ownerUserId === currentUserId ? 'owner' : 'player';
  return {
    id: g.id,
    name: g.name,
    campaignStage: stage,
    stardate: Number.isFinite(g.currentStardate) ? g.currentStardate : 2200,
    isMultiplayer: Boolean(g.isMultiplayer || g.visibility === 'lobby'),
    lastPlayedAt: g.lastPlayedAt || g.updatedAt || g.createdAt,
    memberCount: g.memberCount,
    maxPlayers: g.maxPlayers,
    inviteCode: g.inviteCode || undefined,
    role,
    turnMode: g.turnConfig?.mode ?? 'manual',
  };
}

export function toCheckpointSummary(cp: CampaignCheckpoint): CampaignCheckpointSummary {
  return {
    id: cp.id,
    label: cp.label,
    stardate: Number.isFinite(cp.stardate) ? cp.stardate : 2200,
    createdAt: cp.createdAt,
  };
}

export function campaignSyncToPillStatus(status: CampaignSyncStatus): SyncStatus {
  switch (status) {
    case 'saving':
      return 'syncing';
    case 'saved':
      return 'synced';
    case 'error':
      return 'error';
    case 'offline':
      return 'offline';
    case 'local':
    default:
      return 'local';
  }
}

export function mergeResumeState(
  prev: ResumeState,
  patch: UpdateResumeStateInput
): ResumeState {
  return {
    lastScale: patch.lastScale ?? prev.lastScale,
    lastSectorCoord: patch.lastSectorCoord ?? prev.lastSectorCoord,
    lastSystemKey: patch.lastSystemKey ?? prev.lastSystemKey,
    lastPlanetKey: patch.lastPlanetKey ?? prev.lastPlanetKey,
    lastSurfacePose: patch.lastSurfacePose
      ? { ...prev.lastSurfacePose, ...patch.lastSurfacePose }
      : prev.lastSurfacePose,
    readyForTurn: patch.readyForTurn ?? prev.readyForTurn,
  };
}

export interface DebouncedResumeSync {
  queue: (galaxyId: string, patch: UpdateResumeStateInput) => void;
  flush: () => Promise<void>;
  cancel: () => void;
}

/**
 * Coalesces rapid resume-state updates (scale switches, panning sectors, selecting systems)
 * into a single debounced PATCH `/api/galaxies/{id}/resume-state` call per galaxy.
 */
export function createDebouncedResumeSync(
  send: (galaxyId: string, patch: UpdateResumeStateInput) => Promise<void>,
  delayMs = 600
): DebouncedResumeSync {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingGalaxyId: string | null = null;
  let pendingPatch: UpdateResumeStateInput = {};

  const reset = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    pendingGalaxyId = null;
    pendingPatch = {};
  };

  const flush = async () => {
    if (!pendingGalaxyId) return;
    const targetId = pendingGalaxyId;
    const payload = pendingPatch;
    reset();
    await send(targetId, payload);
  };

  const queue = (galaxyId: string, patch: UpdateResumeStateInput) => {
    if (!galaxyId) return;
    if (pendingGalaxyId && pendingGalaxyId !== galaxyId) {
      // Drop stale patches belonging to a previous campaign when switching
      pendingPatch = {};
    }
    pendingGalaxyId = galaxyId;
    pendingPatch = {
      ...pendingPatch,
      ...patch,
      ...(patch.lastSurfacePose
        ? { lastSurfacePose: { ...(pendingPatch.lastSurfacePose ?? {}), ...patch.lastSurfacePose } }
        : {}),
    };
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      void flush();
    }, delayMs);
  };

  return { queue, flush, cancel: reset };
}
