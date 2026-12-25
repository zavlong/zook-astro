import { apiClient } from './client';
import { appQueryClient, DETERMINISTIC_STALE_TIME_MS, queryKeys } from './queryClient';
import { sanitizeRealisticSystem } from '../data/starSystemHelpers';
import type {
  SectorHexConfig,
  SectorHexGridData,
  SectorHexSystem,
  SectorHyperlane,
} from '../data/sectorData';
import type { ColonyDesignation, ColonyStatusReport, SectorEmpire } from '../data/empireData';
import type {
  RealisticPlanetBody,
  PlanetaryNebulaData,
} from '../data/starSystemData';
import type { PlanetBlankFieldFlags, StarBlankFieldFlags } from '../data/systemEditorData';
import type {
  RealisticMoon,
  RealisticStarNode,
  SectorConfiguration,
  StarSystem,
} from '../../types/astrophysics';

export type SectorDeltaType =
  | 'system_add'
  | 'system_edit'
  | 'system_delete'
  | 'hyperlane_add'
  | 'hyperlane_delete'
  | 'wormhole_edit'
  | 'nebula_edit'
  | 'sector_rename';

export interface SectorConfigRecord {
  id: string;
  galaxyId?: string;
  ownerUserId: string;
  orgId?: string;
  coord: string;
  seed: number;
  config: SectorHexConfig | Record<string, unknown>;
  customName: string;
  createdAt: string;
  updatedAt: string;
}

export interface SectorDeltaRecord {
  id: string;
  sectorId: string;
  galaxyId?: string;
  deltaType: SectorDeltaType;
  targetKey: string;
  payload: Record<string, unknown>;
  version: number;
  updatedBy?: string;
  updatedAt: string;
}

export interface MergedSectorState {
  effectiveName: string;
  systemsAdded: Record<string, Record<string, unknown>>;
  systemsEdited: Record<string, Record<string, unknown>>;
  systemsDeleted: string[];
  hyperlanesAdded: Record<string, Record<string, unknown>>;
  hyperlanesDeleted: string[];
  wormholeEdits: Record<string, Record<string, unknown>>;
  nebulaEdits: Record<string, Record<string, unknown>>;
  totalDeltas: number;
  maxVersion: number;
}

export interface SectorWithDeltas {
  sector: SectorConfigRecord;
  deltas: SectorDeltaRecord[];
  merged: MergedSectorState;
}

export interface Sector3DPresetRecord {
  id: string;
  ownerUserId: string;
  orgId?: string;
  name: string;
  config: SectorConfiguration | Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSectorInput {
  galaxyId?: string;
  orgId?: string;
  coord?: string;
  seed: number;
  config?: SectorHexConfig | Record<string, unknown>;
  customName?: string;
}

export interface UpdateSectorInput {
  coord?: string;
  seed?: number;
  config?: SectorHexConfig | Record<string, unknown>;
  customName?: string;
}

export interface ApplySectorDeltaInput {
  deltaId?: string;
  deltaType: SectorDeltaType;
  targetKey: string;
  payload?: Record<string, unknown>;
  expectedVersion: number;
}

export interface Create3DPresetInput {
  orgId?: string;
  name: string;
  config: SectorConfiguration | Record<string, unknown>;
}

export interface GenerateEmpiresRequest {
  systems?: SectorHexSystem[];
  hyperlanes?: SectorHyperlane[];
  sectorSeed?: number;
  sectorConfig?: Partial<SectorHexConfig>;
  terrestrialSpawnChance?: number;
  oceanSpawnChance?: number;
}

export type RecomputeSystemRequest =
  | { mode: 'star_calc'; star: RealisticStarNode; sysAge: number; sysFeh: number }
  | {
      mode: 'star_autofill';
      star: RealisticStarNode;
      sysAge: number;
      sysFeh: number;
      starBlankFlags: StarBlankFieldFlags;
    }
  | { mode: 'planet_calc'; planet: RealisticPlanetBody; hostStarMass: number; hostStarLum: number }
  | {
      mode: 'planet_autofill';
      planet: RealisticPlanetBody;
      hostStarMass: number;
      hostStarLum: number;
      planetBlankFlags: PlanetBlankFieldFlags;
    }
  | { mode: 'moon_calc'; moon: RealisticMoon; hostPlanet: RealisticPlanetBody; hostStarLum: number }
  | {
      mode: 'greenhouse';
      pressureBar: number | null | undefined;
      gases: Record<string, number> | null | undefined;
      teq: number;
      grav: number;
    }
  | {
      mode: 'colony_stats';
      claimInfo: { empire: SectorEmpire; key: string; designation: ColonyDesignation };
      planet: RealisticPlanetBody;
      moon?: RealisticMoon | null;
      hostName: string;
    }
  | { mode: 'planetary_nebula'; stars: RealisticStarNode[]; seedInput: unknown; chance?: number }
  | { mode: 'hyperlanes'; systems: SectorHexSystem[]; hexVertices: Array<{ x: number; y: number }> };

export interface RecomputeSystemResponse {
  star?: RealisticStarNode;
  planet?: RealisticPlanetBody;
  moon?: RealisticMoon;
  greenhouseK?: number;
  report?: ColonyStatusReport;
  planetaryNebula?: PlanetaryNebulaData | null;
  hyperlanes?: SectorHyperlane[];
}

function normalizeSectorGridData(grid: SectorHexGridData): SectorHexGridData {
  if (!Array.isArray(grid.systems)) grid.systems = [];
  if (!Array.isArray(grid.hyperlanes)) grid.hyperlanes = [];
  if (!Array.isArray(grid.cells)) grid.cells = [];
  for (const sys of grid.systems) {
    if (sys?.sysResult) {
      sanitizeRealisticSystem(sys.sysResult);
    }
  }
  return grid;
}

export const sectorsApi = {
  generateSector: async (config: Partial<SectorHexConfig> = {}): Promise<SectorHexGridData> =>
    normalizeSectorGridData(await apiClient.post<SectorHexGridData>('/sectors/generate', config)),

  fetchSectorFastCached: (config: Partial<SectorHexConfig> = {}): Promise<SectorHexGridData> =>
    appQueryClient.fetchQuery({
      queryKey: queryKeys.sectorFast(JSON.stringify(config)),
      queryFn: async () => {
        const grid = normalizeSectorGridData(
          await apiClient.post<SectorHexGridData>('/sectors/generate', {
            ...config,
            fast: true,
            compact: true,
          })
        );
        grid.isFastSkeleton = true;
        return grid;
      },
      staleTime: DETERMINISTIC_STALE_TIME_MS,
    }),

  fetchSectorCached: (config: Partial<SectorHexConfig> = {}): Promise<SectorHexGridData> =>
    appQueryClient.fetchQuery({
      queryKey: queryKeys.sector(JSON.stringify(config)),
      queryFn: async () => {
        const grid = normalizeSectorGridData(
          await apiClient.post<SectorHexGridData>('/sectors/generate', {
            ...config,
            compact: true,
            includeEmpires: true,
          })
        );
        grid.isFastSkeleton = false;
        return grid;
      },
      staleTime: DETERMINISTIC_STALE_TIME_MS,
    }),

  prefetchSector: (config: Partial<SectorHexConfig> = {}): Promise<void> =>
    appQueryClient.prefetchQuery({
      queryKey: queryKeys.sector(JSON.stringify(config)),
      queryFn: async () =>
        normalizeSectorGridData(
          await apiClient.post<SectorHexGridData>('/sectors/generate', {
            ...config,
            compact: true,
            includeEmpires: true,
          })
        ),
      staleTime: DETERMINISTIC_STALE_TIME_MS,
    }),

  generateSector3D: (
    config: Partial<SectorConfiguration> = {}
  ): Promise<{ config: SectorConfiguration; stars: StarSystem[] }> =>
    apiClient.post<{ config: SectorConfiguration; stars: StarSystem[] }>(
      '/sectors/generate-3d',
      config
    ),

  generateEmpires: async (req: GenerateEmpiresRequest): Promise<SectorEmpire[]> => {
    const res = await apiClient.post<{ empires: SectorEmpire[] }>('/sectors/generate-empires', req);
    return res.empires ?? [];
  },

  recomputeSystem: (req: RecomputeSystemRequest): Promise<RecomputeSystemResponse> =>
    apiClient.post<RecomputeSystemResponse>('/sectors/recompute-system', req),

  listSectors: async (galaxyId?: string): Promise<SectorConfigRecord[]> => {
    const res = await apiClient.get<{ sectors: SectorConfigRecord[] }>('/sectors', {
      query: { galaxyId },
    });
    return res.sectors ?? [];
  },

  createSector: async (input: CreateSectorInput): Promise<SectorConfigRecord> => {
    const res = await apiClient.post<{ sector: SectorConfigRecord }>('/sectors', input);
    return res.sector;
  },

  getSector: async (id: string): Promise<SectorConfigRecord> => {
    const res = await apiClient.get<{ sector: SectorConfigRecord }>(
      `/sectors/${encodeURIComponent(id)}`
    );
    return res.sector;
  },

  updateSector: async (id: string, input: UpdateSectorInput): Promise<SectorConfigRecord> => {
    const res = await apiClient.put<{ sector: SectorConfigRecord }>(
      `/sectors/${encodeURIComponent(id)}`,
      input
    );
    return res.sector;
  },

  deleteSector: (id: string): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(`/sectors/${encodeURIComponent(id)}`),

  getGalaxySectorByCoord: (galaxyId: string, coord: string): Promise<SectorWithDeltas> =>
    apiClient.get<SectorWithDeltas>(
      `/galaxies/${encodeURIComponent(galaxyId)}/sectors/${encodeURIComponent(coord)}`
    ),

  renameSector: async (id: string, customName: string): Promise<SectorConfigRecord> => {
    const res = await apiClient.put<{ sector: SectorConfigRecord }>(
      `/sectors/${encodeURIComponent(id)}/rename`,
      { customName, name: customName }
    );
    return res.sector;
  },

  listDeltas: async (sectorId: string): Promise<SectorDeltaRecord[]> => {
    const res = await apiClient.get<{ deltas: SectorDeltaRecord[] }>(
      `/sectors/${encodeURIComponent(sectorId)}/deltas`
    );
    return res.deltas ?? [];
  },

  applyDelta: async (
    sectorId: string,
    input: ApplySectorDeltaInput
  ): Promise<SectorDeltaRecord> => {
    const res = await apiClient.post<{ delta: SectorDeltaRecord }>(
      `/sectors/${encodeURIComponent(sectorId)}/deltas`,
      input
    );
    return res.delta;
  },

  deleteDelta: (
    sectorId: string,
    deltaId: string,
    expectedVersion?: number
  ): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(
      `/sectors/${encodeURIComponent(sectorId)}/deltas/${encodeURIComponent(deltaId)}`,
      { query: expectedVersion !== undefined ? { expectedVersion } : undefined }
    ),

  list3DPresets: async (): Promise<Sector3DPresetRecord[]> => {
    const res = await apiClient.get<{ presets: Sector3DPresetRecord[] }>('/sectors/presets-3d');
    return res.presets ?? [];
  },

  create3DPreset: async (input: Create3DPresetInput): Promise<Sector3DPresetRecord> => {
    const res = await apiClient.post<{ preset: Sector3DPresetRecord }>(
      '/sectors/presets-3d',
      input
    );
    return res.preset;
  },

  delete3DPreset: (id: string): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(`/sectors/presets-3d/${encodeURIComponent(id)}`),
};
