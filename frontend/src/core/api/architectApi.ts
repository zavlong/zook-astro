import { apiClient } from './client';
import type {
  ArchitectSystem,
  GalaxySystemNode,
  Hyperlane,
  SystemScaling,
} from '../../types/architect';
import type { RealisticStarSystemResult } from '../../components/stargen/types';
import type { SectorHexConfig, SectorHexGridData } from '../generation/sectorHex';
import type { SectorEmpire } from '../generation/empireGen';

export type ExportFormatType = 'stargen' | 'spaceengine' | 'stellaris';
export type SystemExportFormat = ExportFormatType | 'architect_stellaris';

export type SectorExportFormatType =
  | 'stellaris-static-galaxy'
  | 'stargen-sector'
  | 'spaceengine-sector';

export type StellarisDistanceConversionMode = 'power_law' | 'linear';

export interface StellarisImportConversionConfig {
  distanceMode: StellarisDistanceConversionMode;
  stellarisUnitsPerAU: number;
  powerLawScale: number;
  powerLawExponent: number;
  powerLawOffset: number;
  cumulativeOrbitDistance: boolean;
  planetSizeScaleFactor: number;
  stellarisSizeAtOneEarthRadius: number;
  preferCommentedStargenTelemetry: boolean;
}

export const DEFAULT_STELLARIS_IMPORT_CONFIG: StellarisImportConversionConfig = {
  distanceMode: 'power_law',
  stellarisUnitsPerAU: 30,
  powerLawScale: 50,
  powerLawExponent: 0.667,
  powerLawOffset: 0,
  cumulativeOrbitDistance: true,
  planetSizeScaleFactor: 1.0,
  stellarisSizeAtOneEarthRadius: 16,
  preferCommentedStargenTelemetry: false,
};

export interface ParsedStellarisInitializer {
  id: string;
  name: string;
  systemClass: string;
  belts: Array<{ type: string; radius: number; commentTelemetry: Record<string, string> }>;
  planets: Array<Record<string, unknown>>;
  systemCommentTelemetry: Record<string, string>;
}

export interface ParsedSectorImportResult {
  config: SectorHexConfig;
  gridData: SectorHexGridData;
  empires?: SectorEmpire[];
  activeEmpireId?: string | null;
  sourceFormat: 'stargen-sector' | 'stellaris-static-galaxy';
}

export interface ArchitectProjectRecord {
  id: string;
  ownerUserId: string;
  orgId?: string;
  name: string;
  description: string;
  galaxyNodes: GalaxySystemNode[];
  hyperlanes: Hyperlane[];
  systems: Record<string, ArchitectSystem>;
  scalingConfig: SystemScaling;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateArchitectProjectInput {
  name: string;
  description?: string;
  orgId?: string;
  galaxyNodes: GalaxySystemNode[];
  hyperlanes: Hyperlane[];
  systems: Record<string, ArchitectSystem>;
  scalingConfig?: SystemScaling;
  isPublic?: boolean;
}

export interface UpdateArchitectProjectInput {
  name?: string;
  description?: string;
  galaxyNodes?: GalaxySystemNode[];
  hyperlanes?: Hyperlane[];
  systems?: Record<string, ArchitectSystem>;
  scalingConfig?: SystemScaling;
  isPublic?: boolean;
}

export interface ArchitectPresetsCatalog {
  presets: Record<string, ArchitectSystem>;
  initialGalaxySystems: GalaxySystemNode[];
  initialHyperlanes: Hyperlane[];
  celestialClasses: Array<{ value: string; label: string; category: string }>;
  classColors: Record<string, string>;
  defaultScaling: SystemScaling;
}

export interface ExportArtifactResponse {
  format: string;
  filename: string;
  mimeType: string;
  content: string;
}

export interface ImportStellarisRequest {
  script: string;
  mode?: 'system' | 'sector' | 'auto';
  config?: StellarisImportConversionConfig;
}

export interface ImportStellarisResponse {
  mode: 'system' | 'sector';
  initializers?: ParsedStellarisInitializer[];
  systems?: RealisticStarSystemResult[];
  sectorImport?: ParsedSectorImportResult;
}

export interface CompileProjectResponse {
  projectId: string;
  projectName: string;
  systemCount: number;
  hyperlaneCount: number;
  staticGalaxyScenario: string;
  systemInitializers: Record<string, string>;
  combinedScript: string;
}

export const architectApi = {
  getPresets: (): Promise<ArchitectPresetsCatalog> =>
    apiClient.get<ArchitectPresetsCatalog>('/architect/presets'),

  listProjects: async (includePublic = false): Promise<ArchitectProjectRecord[]> => {
    const res = await apiClient.get<{ projects: ArchitectProjectRecord[]; count: number }>(
      '/architect/projects',
      { query: { includePublic } }
    );
    return res.projects ?? [];
  },

  createProject: (input: CreateArchitectProjectInput): Promise<ArchitectProjectRecord> =>
    apiClient.post<ArchitectProjectRecord>('/architect/projects', input),

  getProject: (id: string): Promise<ArchitectProjectRecord> =>
    apiClient.get<ArchitectProjectRecord>(`/architect/projects/${encodeURIComponent(id)}`),

  updateProject: (
    id: string,
    input: UpdateArchitectProjectInput
  ): Promise<ArchitectProjectRecord> =>
    apiClient.put<ArchitectProjectRecord>(
      `/architect/projects/${encodeURIComponent(id)}`,
      input
    ),

  deleteProject: (id: string): Promise<{ deleted: boolean; id: string }> =>
    apiClient.delete<{ deleted: boolean; id: string }>(
      `/architect/projects/${encodeURIComponent(id)}`
    ),

  exportSystem: (req: {
    format: SystemExportFormat;
    system?: RealisticStarSystemResult;
    architectSystem?: ArchitectSystem;
  }): Promise<ExportArtifactResponse> =>
    apiClient.post<ExportArtifactResponse>('/architect/export/system', req),

  exportSector: (req: {
    format: SectorExportFormatType;
    gridData: SectorHexGridData;
    empires?: SectorEmpire[];
    activeEmpireId?: string | null;
    includeSystemInitializers?: boolean;
  }): Promise<ExportArtifactResponse> =>
    apiClient.post<ExportArtifactResponse>('/architect/export/sector', req),

  importStellaris: (req: ImportStellarisRequest): Promise<ImportStellarisResponse> =>
    apiClient.post<ImportStellarisResponse>('/architect/import/stellaris', req),

  compileProject: (id: string): Promise<CompileProjectResponse> =>
    apiClient.post<CompileProjectResponse>(
      `/architect/compile-project/${encodeURIComponent(id)}`
    ),
};
