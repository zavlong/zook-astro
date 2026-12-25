import { apiClient } from './client';
import { appQueryClient, DETERMINISTIC_STALE_TIME_MS, queryKeys } from './queryClient';
import type {
  PlanetaryEcosystemSummary,
  PlanetaryFungiSummary,
} from '../data/botanicalSpecimenData';
import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
} from '../data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../types/astrophysics';
import type {
  AtmosphereCloudPalette,
  CrustCompositionPalette,
  FloraPigmentPalette,
  SolventSeaPalette,
  SurfacePointTelemetry,
} from '../../components/stargen/surface/data/surfaceModelData';

export interface SurfaceModelRequest {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  zone?: RealisticPlanetaryZone | null;
  stars?: RealisticStarNode[];
  iconFastMode?: boolean;
}

export interface SurfaceTelemetrySummary {
  seed: number;
  isGasGiant: boolean;
  isIceGiant: boolean;
  isSupercritical: boolean;
  isNoSurface: boolean;
  isIcyWorld: boolean;
  isMoltenWorld: boolean;
  hasActiveGeology: boolean;
  hasBiosphere: boolean;
  isMulticellularLife: boolean;
  isUnicellularOnly: boolean;
  hasWaterLife: boolean;
  floraPalette: FloraPigmentPalette;
  compositionPalette: CrustCompositionPalette;
  hasLiquid: boolean;
  seaLevelNormalized: number;
  minElevationKm: number;
  maxElevationKm: number;
  craterProminence: number;
  volcanoCount: number;
  cloudOpacity: number;
  weatherRegime: string;
  axialTiltDeg: number;
  effectiveObliquityDeg: number;
  climateRegime: string;
  isInvertedInsolation: boolean;
  atmospherePalette: AtmosphereCloudPalette;
  platesCount: number;
  solvent: string;
  solventColorHex: string;
  seaPalette: SolventSeaPalette;
  skyColorHex: string;
  skyHorizonHex: string;
  starAngularDiameterDeg: number;
  starColorHex: string;
  starTeff: number;
  ambientIllumination: number;
  hasRings: boolean;
  ringInnerRp: number;
  ringOuterRp: number;
  ringColorHex: string;
  ringTau: number;
  moonsInSky: Array<{
    name: string;
    angularDiameterDeg: number;
    visualColor: string;
    altitudeDeg: number;
    azimuthDeg: number;
    phase: number;
    isParentPlanet?: boolean;
    hasRings?: boolean;
    ringColorHex?: string;
  }>;
}

export interface GridSummary {
  length: number;
  min: number;
  max: number;
  mean: number;
  samples16: number[];
}

export interface GridSummaries {
  hypsometry: GridSummary;
  temperatureK: GridSummary;
  moisture: GridSummary;
  cloud: GridSummary;
  crater: GridSummary;
  fracture: GridSummary;
  volcano: GridSummary;
  biomeHistogram: Record<string, number>;
}

export interface BiomeDef {
  id: number;
  name: string;
  color: string;
  isWater: boolean;
}

export interface SurfaceModelResponse {
  telemetry: SurfaceTelemetrySummary;
  gridSummaries: GridSummaries;
  biomes: BiomeDef[];
}

export interface SurfaceSampleRequest extends SurfaceModelRequest {
  lat?: number;
  lon?: number;
  points?: Array<{ lat: number; lon: number }>;
}

export interface SurfaceSampleResponse {
  seed: number;
  samples: SurfacePointTelemetry[];
}

export interface XenobiologyRequest {
  seed: number;
  hasBiosphere: boolean;
  biosphereDescription?: string;
  systemAgeGyr?: number;
  starTeff?: number;
  gravityG?: number;
  pressureBar?: number | null;
  solventKey?: string;
  hasLiquid?: boolean;
  hasLand?: boolean;
  coveragePct?: number;
  surfaceTempK?: number;
  planet?: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  zone?: RealisticPlanetaryZone | null;
  stars?: RealisticStarNode[];
}

export interface XenobiologyResponse {
  flora: PlanetaryEcosystemSummary;
  fungi: PlanetaryFungiSummary;
}

export interface SurfaceBookmarkRecord {
  id: string;
  ownerUserId: string;
  orgId?: string;
  galaxyId: string;
  planetKey: string;
  lat: number;
  lon: number;
  label: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface SurfaceBookmarkInput {
  orgId?: string;
  galaxyId: string;
  planetKey: string;
  lat: number;
  lon: number;
  label: string;
  notes?: string;
}

export interface SurfaceColonyRecord {
  id: string;
  ownerUserId: string;
  orgId?: string;
  galaxyId: string;
  planetKey: string;
  cityName: string;
  designation: string;
  coords: Record<string, unknown>;
  metrics: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface SurfaceColonyInput {
  orgId?: string;
  galaxyId: string;
  planetKey: string;
  cityName: string;
  designation: string;
  coords: Record<string, unknown>;
  metrics: Record<string, unknown>;
}

export interface XenobiologyDiscoveryRecord {
  id: string;
  ownerUserId: string;
  orgId?: string;
  galaxyId: string;
  planetKey: string;
  speciesKey: string;
  kingdom: 'Flora' | 'Fungi';
  binomialName: string;
  commonName: string;
  species: Record<string, unknown>;
  isPublic: boolean;
  discoveredAt: string;
}

export interface XenobiologyDiscoveryInput {
  orgId?: string;
  galaxyId: string;
  planetKey: string;
  speciesKey: string;
  kingdom: 'Flora' | 'Fungi';
  binomialName: string;
  commonName: string;
  species: Record<string, unknown>;
  isPublic?: boolean;
}

export interface SurfaceListFilter {
  scope?: string;
  galaxyId?: string;
  planetKey?: string;
  kingdom?: string;
  q?: string;
}

function surfaceBodyKey(req: SurfaceModelRequest): string {
  const m = req.moon;
  const p = req.planet;
  return m
    ? `m:${m.id || m.name}:${m.moonClass}:${m.radiusKm}:${m.surfaceTempK}:${req.iconFastMode ? 1 : 0}`
    : `p:${p.planetClass}:${p.a}:${p.massEarth}:${p.radiusEarth}:${p.surfaceTempK}:${req.iconFastMode ? 1 : 0}`;
}

function xenobiologyKey(req: XenobiologyRequest): string {
  return `${req.seed}:${req.hasBiosphere}:${req.starTeff ?? ''}:${req.gravityG ?? ''}:${req.solventKey ?? ''}:${req.coveragePct ?? ''}:${req.planet?.a ?? ''}:${req.moon?.name ?? ''}`;
}

export const surfaceApi = {
  generateSurfaceModel: (req: SurfaceModelRequest): Promise<SurfaceModelResponse> =>
    apiClient.post<SurfaceModelResponse>('/surface/model', req),

  fetchSurfaceModelCached: (req: SurfaceModelRequest): Promise<SurfaceModelResponse> =>
    appQueryClient.fetchQuery({
      queryKey: queryKeys.surfaceModel(surfaceBodyKey(req)),
      queryFn: () => apiClient.post<SurfaceModelResponse>('/surface/model', req),
      staleTime: DETERMINISTIC_STALE_TIME_MS,
    }),

  prefetchSurfaceModel: (req: SurfaceModelRequest): Promise<void> =>
    appQueryClient.prefetchQuery({
      queryKey: queryKeys.surfaceModel(surfaceBodyKey(req)),
      queryFn: () => apiClient.post<SurfaceModelResponse>('/surface/model', req),
      staleTime: DETERMINISTIC_STALE_TIME_MS,
    }),

  sampleSurfacePoints: (req: SurfaceSampleRequest): Promise<SurfaceSampleResponse> =>
    apiClient.post<SurfaceSampleResponse>('/surface/sample', req),

  generateXenobiology: (req: XenobiologyRequest): Promise<XenobiologyResponse> =>
    apiClient.post<XenobiologyResponse>('/surface/xenobiology', req),

  fetchXenobiologyCached: (req: XenobiologyRequest): Promise<XenobiologyResponse> =>
    appQueryClient.fetchQuery({
      queryKey: queryKeys.xenobiology(xenobiologyKey(req)),
      queryFn: () => apiClient.post<XenobiologyResponse>('/surface/xenobiology', req),
      staleTime: DETERMINISTIC_STALE_TIME_MS,
    }),

  prefetchXenobiology: (req: XenobiologyRequest): Promise<void> =>
    appQueryClient.prefetchQuery({
      queryKey: queryKeys.xenobiology(xenobiologyKey(req)),
      queryFn: () => apiClient.post<XenobiologyResponse>('/surface/xenobiology', req),
      staleTime: DETERMINISTIC_STALE_TIME_MS,
    }),

  listBookmarks: async (filter?: SurfaceListFilter): Promise<SurfaceBookmarkRecord[]> => {
    const res = await apiClient.get<{ bookmarks: SurfaceBookmarkRecord[] }>('/surface/bookmarks', {
      query: filter as Record<string, string | undefined>,
    });
    return res.bookmarks ?? [];
  },

  createBookmark: async (input: SurfaceBookmarkInput): Promise<SurfaceBookmarkRecord> => {
    const res = await apiClient.post<{ bookmark: SurfaceBookmarkRecord }>('/surface/bookmarks', input);
    return res.bookmark;
  },

  getBookmark: async (id: string): Promise<SurfaceBookmarkRecord> => {
    const res = await apiClient.get<{ bookmark: SurfaceBookmarkRecord }>(
      `/surface/bookmarks/${encodeURIComponent(id)}`
    );
    return res.bookmark;
  },

  deleteBookmark: (id: string): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(`/surface/bookmarks/${encodeURIComponent(id)}`),

  listColonies: async (filter?: SurfaceListFilter): Promise<SurfaceColonyRecord[]> => {
    const res = await apiClient.get<{ colonies: SurfaceColonyRecord[] }>('/surface/colonies', {
      query: filter as Record<string, string | undefined>,
    });
    return res.colonies ?? [];
  },

  createColony: async (input: SurfaceColonyInput): Promise<SurfaceColonyRecord> => {
    const res = await apiClient.post<{ colony: SurfaceColonyRecord }>('/surface/colonies', input);
    return res.colony;
  },

  getColony: async (id: string): Promise<SurfaceColonyRecord> => {
    const res = await apiClient.get<{ colony: SurfaceColonyRecord }>(
      `/surface/colonies/${encodeURIComponent(id)}`
    );
    return res.colony;
  },

  updateColony: async (id: string, input: SurfaceColonyInput): Promise<SurfaceColonyRecord> => {
    const res = await apiClient.put<{ colony: SurfaceColonyRecord }>(
      `/surface/colonies/${encodeURIComponent(id)}`,
      input
    );
    return res.colony;
  },

  deleteColony: (id: string): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(`/surface/colonies/${encodeURIComponent(id)}`),

  listDiscoveries: async (filter?: SurfaceListFilter): Promise<XenobiologyDiscoveryRecord[]> => {
    const res = await apiClient.get<{ discoveries: XenobiologyDiscoveryRecord[] }>(
      '/surface/discoveries',
      { query: filter as Record<string, string | undefined> }
    );
    return res.discoveries ?? [];
  },

  createDiscovery: async (input: XenobiologyDiscoveryInput): Promise<XenobiologyDiscoveryRecord> => {
    const res = await apiClient.post<{ discovery: XenobiologyDiscoveryRecord }>(
      '/surface/discoveries',
      input
    );
    return res.discovery;
  },

  getDiscovery: async (id: string): Promise<XenobiologyDiscoveryRecord> => {
    const res = await apiClient.get<{ discovery: XenobiologyDiscoveryRecord }>(
      `/surface/discoveries/${encodeURIComponent(id)}`
    );
    return res.discovery;
  },

  deleteDiscovery: (id: string): Promise<{ ok: boolean }> =>
    apiClient.delete<{ ok: boolean }>(`/surface/discoveries/${encodeURIComponent(id)}`),
};
