import { apiClient } from './client';
import type { SectorEmpire, ColonyDesignation } from '../data/empireData';
import type {
  EconomyTurnTriggerKind,
  EmpireEconomyResponse,
  TurnAdvanceResponse,
  TurnHistoryResponse,
  TurnReadyResponse,
  UpdateDiplomacyIntelInput,
} from './economyTurnsTypes';

export type {
  ApiColonyEconomyBreakdown,
  ApiSpawnedColony,
  EconomyTurnTriggerKind,
  EmpireEconomyResponse,
  EmpireScoreSnapshot,
  EmpireTreasury,
  ProspectingBonusSummary,
  ResourceBundle,
  TurnAdvanceResponse,
  TurnHistoryEntry,
  TurnHistoryResponse,
  TurnReadyResponse,
  UpdateDiplomacyIntelInput,
} from './economyTurnsTypes';

export interface EmpireRecord {
  id: string;
  galaxyId: string;
  orgId?: string;
  ownerUserId?: string;
  name: string;
  colorHex: string;
  phenotype: Record<string, unknown>;
  governmentType: string;
  ethics: unknown[];
  homeworldSystemId?: string;
  homeworldName?: string;
  homeworldCoord?: string;
  homeworldPlanetKey?: string;
  isAi: boolean;
  version: number;
  metadata?: Record<string, unknown>;
  claimedSystemIds: string[];
  claimedPlanetKeys: string[];
  planetDesignations: Record<string, ColonyDesignation | string>;
  createdAt: string;
  updatedAt: string;
}

export interface SystemClaimRecord {
  id: string;
  galaxyId: string;
  empireId: string;
  systemId: string;
  sectorCoord?: string;
  claimedByUserId?: string;
  version: number;
  claimedAt: string;
}

export interface PlanetClaimRecord {
  id: string;
  galaxyId: string;
  empireId: string;
  systemId: string;
  planetKey: string;
  designation: ColonyDesignation | string;
  version: number;
  claimedByUserId?: string;
  claimedAt: string;
  updatedAt: string;
}

export type AllianceRank = 'leader' | 'officer' | 'member';

export interface AllianceMemberRecord {
  allianceId: string;
  empireId: string;
  rank: AllianceRank;
  joinedAt: string;
  updatedAt: string;
}

export interface AllianceRecord {
  id: string;
  galaxyId: string;
  orgId?: string;
  tag: string;
  name: string;
  leaderEmpireId: string;
  bannerColor: string;
  members?: AllianceMemberRecord[];
  createdAt: string;
  updatedAt: string;
}

export type DiplomacyStatus =
  | 'neutral'
  | 'nap'
  | 'defensive_pact'
  | 'federation'
  | 'war'
  | 'rival';

export interface DiplomacyTreatyRecord {
  id: string;
  galaxyId: string;
  empireAId: string;
  empireBId: string;
  status: DiplomacyStatus;
  proposedByEmpireId?: string;
  proposalStatus: 'pending' | 'active' | 'rejected';
  proposedStatus?: DiplomacyStatus;
  shareStarCharts?: boolean;
  shareSensors?: boolean;
  updatedAt: string;
}

export interface CreateEmpireInput {
  galaxyId: string;
  orgId?: string;
  name: string;
  colorHex?: string;
  color?: string;
  phenotype?: Record<string, unknown>;
  governmentType: string;
  ethics?: unknown[];
  homeworldSystemId?: string;
  homeworldName?: string;
  homeworldCoord?: string;
  homeworldPlanetKey?: string;
  isAi?: boolean;
  metadata?: Record<string, unknown>;
}

export interface UpdateEmpireInput {
  name?: string;
  colorHex?: string;
  phenotype?: Record<string, unknown>;
  governmentType?: string;
  ethics?: unknown[];
  homeworldSystemId?: string;
  homeworldName?: string;
  homeworldCoord?: string;
  homeworldPlanetKey?: string;
  metadata?: Record<string, unknown>;
  version?: number;
}

export interface EmpireExportBackup {
  version: number;
  sectors: Record<string, SectorEmpire[]>;
  lastActiveEmpireBySector: Record<string, string>;
  autoSeededSectors?: Record<string, boolean>;
  exportedAt: string;
}

export const empiresApi = {
  listEmpires: async (galaxyId?: string): Promise<EmpireRecord[]> => {
    const path = galaxyId
      ? `/galaxies/${encodeURIComponent(galaxyId)}/empires`
      : '/empires';
    const res = await apiClient.get<{ empires: EmpireRecord[] }>(path);
    return res.empires ?? [];
  },

  createEmpire: async (input: CreateEmpireInput): Promise<EmpireRecord> => {
    const path = input.galaxyId
      ? `/galaxies/${encodeURIComponent(input.galaxyId)}/empires`
      : '/empires';
    const res = await apiClient.post<{ empire: EmpireRecord }>(path, input);
    return res.empire;
  },

  getEmpire: async (empireId: string, galaxyId?: string): Promise<EmpireRecord> => {
    const path = galaxyId
      ? `/galaxies/${encodeURIComponent(galaxyId)}/empires/${encodeURIComponent(empireId)}`
      : `/empires/${encodeURIComponent(empireId)}`;
    const res = await apiClient.get<{ empire: EmpireRecord }>(path);
    return res.empire;
  },

  updateEmpire: async (
    empireId: string,
    input: UpdateEmpireInput,
    galaxyId?: string
  ): Promise<EmpireRecord> => {
    const path = galaxyId
      ? `/galaxies/${encodeURIComponent(galaxyId)}/empires/${encodeURIComponent(empireId)}`
      : `/empires/${encodeURIComponent(empireId)}`;
    const res = await apiClient.patch<{ empire: EmpireRecord }>(path, input);
    return res.empire;
  },

  deleteEmpire: (empireId: string, galaxyId?: string): Promise<{ ok: boolean }> => {
    const path = galaxyId
      ? `/galaxies/${encodeURIComponent(galaxyId)}/empires/${encodeURIComponent(empireId)}`
      : `/empires/${encodeURIComponent(empireId)}`;
    return apiClient.delete<{ ok: boolean }>(path);
  },

  claimSystem: async (
    empireId: string,
    input: { galaxyId: string; systemId: string; sectorCoord?: string }
  ): Promise<SystemClaimRecord> => {
    const res = await apiClient.post<{ claim: SystemClaimRecord }>(
      `/galaxies/${encodeURIComponent(input.galaxyId)}/empires/${encodeURIComponent(
        empireId
      )}/systems/${encodeURIComponent(input.systemId)}/claim`,
      { sectorCoord: input.sectorCoord }
    );
    return res.claim;
  },

  unclaimSystem: (
    empireId: string,
    systemId: string,
    galaxyId?: string
  ): Promise<{ ok: boolean }> => {
    const path = galaxyId
      ? `/galaxies/${encodeURIComponent(galaxyId)}/empires/${encodeURIComponent(
          empireId
        )}/systems/${encodeURIComponent(systemId)}/claim`
      : `/empires/${encodeURIComponent(empireId)}/systems/${encodeURIComponent(systemId)}`;
    return apiClient.delete<{ ok: boolean }>(path);
  },

  claimPlanet: async (
    empireId: string,
    input: { galaxyId: string; systemId?: string; planetKey: string; designation?: string }
  ): Promise<PlanetClaimRecord> => {
    const res = await apiClient.post<{ claim: PlanetClaimRecord }>(
      `/galaxies/${encodeURIComponent(input.galaxyId)}/empires/${encodeURIComponent(
        empireId
      )}/planets/${encodeURIComponent(input.planetKey)}/claim`,
      { systemId: input.systemId, designation: input.designation }
    );
    return res.claim;
  },

  updatePlanetDesignation: async (
    empireId: string,
    planetKey: string,
    designation: string,
    version = 0,
    galaxyId?: string
  ): Promise<PlanetClaimRecord> => {
    const path = galaxyId
      ? `/galaxies/${encodeURIComponent(galaxyId)}/empires/${encodeURIComponent(
          empireId
        )}/planets/${encodeURIComponent(planetKey)}/designation`
      : `/empires/${encodeURIComponent(empireId)}/planets/${encodeURIComponent(
          planetKey
        )}/designation`;
    const res = await apiClient.patch<{ claim: PlanetClaimRecord }>(path, {
      designation,
      version,
    });
    return res.claim;
  },

  unclaimPlanet: (
    empireId: string,
    planetKey: string,
    galaxyId?: string
  ): Promise<{ ok: boolean }> => {
    const path = galaxyId
      ? `/galaxies/${encodeURIComponent(galaxyId)}/empires/${encodeURIComponent(
          empireId
        )}/planets/${encodeURIComponent(planetKey)}/claim`
      : `/empires/${encodeURIComponent(empireId)}/planets/${encodeURIComponent(planetKey)}`;
    return apiClient.delete<{ ok: boolean }>(path);
  },

  exportEmpires: (galaxyId?: string): Promise<EmpireExportBackup> =>
    apiClient.get<EmpireExportBackup>('/empires/export', { query: { galaxyId } }),

  importEmpires: (
    backup: EmpireExportBackup
  ): Promise<{ empires: EmpireRecord[]; imported: number; warnings: string[] }> =>
    apiClient.post<{ empires: EmpireRecord[]; imported: number; warnings: string[] }>(
      '/empires/import',
      backup
    ),

  listAlliances: async (galaxyId: string): Promise<AllianceRecord[]> => {
    const res = await apiClient.get<{ alliances: AllianceRecord[] }>(
      `/galaxies/${encodeURIComponent(galaxyId)}/alliances`
    );
    return res.alliances ?? [];
  },

  createAlliance: async (
    galaxyId: string,
    input: { tag: string; name: string; leaderEmpireId: string; bannerColor?: string }
  ): Promise<AllianceRecord> => {
    const res = await apiClient.post<{ alliance: AllianceRecord }>(
      `/galaxies/${encodeURIComponent(galaxyId)}/alliances`,
      input
    );
    return res.alliance;
  },

  getAlliance: async (galaxyId: string, allianceId: string): Promise<AllianceRecord> => {
    const res = await apiClient.get<{ alliance: AllianceRecord }>(
      `/galaxies/${encodeURIComponent(galaxyId)}/alliances/${encodeURIComponent(allianceId)}`
    );
    return res.alliance;
  },

  updateAlliance: async (
    galaxyId: string,
    allianceId: string,
    input: { actorEmpireId: string; tag?: string; name?: string; bannerColor?: string }
  ): Promise<AllianceRecord> => {
    const res = await apiClient.patch<{ alliance: AllianceRecord }>(
      `/galaxies/${encodeURIComponent(galaxyId)}/alliances/${encodeURIComponent(allianceId)}`,
      input
    );
    return res.alliance;
  },

  deleteAlliance: (
    galaxyId: string,
    allianceId: string,
    actorEmpireId: string
  ): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(
      `/galaxies/${encodeURIComponent(galaxyId)}/alliances/${encodeURIComponent(allianceId)}`,
      { query: { actorEmpireId } }
    ),

  createAllianceInvite: (
    galaxyId: string,
    allianceId: string,
    input: { actorEmpireId?: string; assignedRank?: AllianceRank; ttlHours?: number } = {}
  ): Promise<{ inviteToken: string; expiresAt: string }> =>
    apiClient.post<{ inviteToken: string; expiresAt: string }>(
      `/galaxies/${encodeURIComponent(galaxyId)}/alliances/${encodeURIComponent(
        allianceId
      )}/invite`,
      input
    ),

  joinAlliance: (
    galaxyId: string,
    empireId: string,
    inviteToken: string
  ): Promise<{ alliance: AllianceRecord; member: AllianceMemberRecord }> =>
    apiClient.post<{ alliance: AllianceRecord; member: AllianceMemberRecord }>(
      `/galaxies/${encodeURIComponent(galaxyId)}/alliances/join`,
      { empireId, inviteToken }
    ),

  updateAllianceMemberRank: (
    galaxyId: string,
    allianceId: string,
    empireId: string,
    actorEmpireId: string,
    rank: AllianceRank
  ): Promise<{ alliance: AllianceRecord; member: AllianceMemberRecord }> =>
    apiClient.patch<{ alliance: AllianceRecord; member: AllianceMemberRecord }>(
      `/galaxies/${encodeURIComponent(galaxyId)}/alliances/${encodeURIComponent(
        allianceId
      )}/members/${encodeURIComponent(empireId)}/rank`,
      { actorEmpireId, rank }
    ),

  removeAllianceMember: (
    galaxyId: string,
    allianceId: string,
    empireId: string,
    actorEmpireId: string
  ): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(
      `/galaxies/${encodeURIComponent(galaxyId)}/alliances/${encodeURIComponent(
        allianceId
      )}/members/${encodeURIComponent(empireId)}`,
      { query: { actorEmpireId } }
    ),

  listDiplomacy: async (galaxyId: string): Promise<DiplomacyTreatyRecord[]> => {
    const res = await apiClient.get<{ treaties: DiplomacyTreatyRecord[] }>(
      `/galaxies/${encodeURIComponent(galaxyId)}/diplomacy`
    );
    return res.treaties ?? [];
  },

  proposeDiplomacy: async (
    galaxyId: string,
    input: {
      fromEmpireId: string;
      toEmpireId: string;
      status: DiplomacyStatus;
      shareStarCharts?: boolean;
      shareSensors?: boolean;
    }
  ): Promise<DiplomacyTreatyRecord> => {
    const res = await apiClient.post<{ treaty: DiplomacyTreatyRecord }>(
      `/galaxies/${encodeURIComponent(galaxyId)}/diplomacy/propose`,
      input
    );
    return res.treaty;
  },

  respondDiplomacy: async (
    galaxyId: string,
    input: {
      responderEmpireId: string;
      otherEmpireId: string;
      accept: boolean;
      shareStarCharts?: boolean;
      shareSensors?: boolean;
    }
  ): Promise<DiplomacyTreatyRecord> => {
    const res = await apiClient.post<{ treaty: DiplomacyTreatyRecord }>(
      `/galaxies/${encodeURIComponent(galaxyId)}/diplomacy/respond`,
      input
    );
    return res.treaty;
  },

  updateDiplomacyIntel: async (
    galaxyId: string,
    input: UpdateDiplomacyIntelInput
  ): Promise<DiplomacyTreatyRecord> => {
    const res = await apiClient.patch<{ treaty: DiplomacyTreatyRecord }>(
      `/galaxies/${encodeURIComponent(galaxyId)}/diplomacy/intel`,
      input
    );
    return res.treaty;
  },

  getEmpireEconomy: (
    galaxyId: string,
    empireId: string
  ): Promise<EmpireEconomyResponse> =>
    apiClient.get<EmpireEconomyResponse>(
      `/galaxies/${encodeURIComponent(galaxyId)}/empires/${encodeURIComponent(empireId)}/economy`
    ),

  setTurnReady: (
    galaxyId: string,
    ready: boolean
  ): Promise<TurnReadyResponse> =>
    apiClient.post<TurnReadyResponse>(
      `/galaxies/${encodeURIComponent(galaxyId)}/turns/ready`,
      { ready }
    ),

  advanceTurn: (
    galaxyId: string,
    triggerKind?: EconomyTurnTriggerKind
  ): Promise<TurnAdvanceResponse> =>
    apiClient.post<TurnAdvanceResponse>(
      `/galaxies/${encodeURIComponent(galaxyId)}/turns/advance`,
      triggerKind ? { triggerKind } : {}
    ),

  getTurnHistory: (
    galaxyId: string,
    limit?: number
  ): Promise<TurnHistoryResponse> =>
    apiClient.get<TurnHistoryResponse>(
      `/galaxies/${encodeURIComponent(galaxyId)}/turns/history`,
      limit !== undefined ? { query: { limit } } : undefined
    ),
};
