import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type { SpecimenSpecies } from '../../../../core/data/botanicalSpecimenData';
import type { ColonyDesignation } from '../../../../core/data/empireData';
import { useOptionalCampaign } from '../../../../core/campaign';
import { useSession } from '../../../../core/api/useSession';
import { isApiError } from '../../../../core/api/client';
import {
  surfaceApi,
  type SurfaceBookmarkRecord,
  type SurfaceColonyRecord,
  type XenobiologyDiscoveryRecord,
} from '../../../../core/api/surfaceApi';
import {
  progressionApi,
  progressionQueryKeys,
  type CodexRarity,
  type FirstDiscoveryCredit,
  type ScanResponse,
  type ScanScopeType,
} from '../../../../core/api/progressionApi';
import { toast } from '../../../ui';
import type { SurfaceDisplayMode } from '../ui/SurfaceTopToolbar';
import type { PlanetarySurfaceModel, SurfacePointTelemetry } from '../surfaceGenMath';
import {
  buildPlanetKey,
  buildPlanetScanSummary,
  buildPlanetTitle,
  detectProspectableFeature,
  parseStoredSurfacePose,
  toProspectedFeature,
  type DetectedFeaturePreview,
} from './fieldHelpers';

export interface SurfacePersistenceOptions {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  surfaceModel: PlanetarySurfaceModel | null;
  selectedCoords: { lat: number; lon: number };
  displayMode: SurfaceDisplayMode;
  currentTelemetry: SurfacePointTelemetry;
  colonyDesignation?: ColonyDesignation;
  colonyPopulation?: number;
  headingDeg?: number;
  onRestoreCoords?: (coords: { lat: number; lon: number }) => void;
  onRestoreMode?: (mode: SurfaceDisplayMode) => void;
}

const VALID_MODES: readonly SurfaceDisplayMode[] = ['map', 'globe', 'overview', 'first-person'];

export function useSurfacePersistence({
  planet,
  moon,
  surfaceModel,
  selectedCoords,
  displayMode,
  currentTelemetry,
  colonyDesignation,
  colonyPopulation,
  headingDeg = 0,
  onRestoreCoords,
  onRestoreMode,
}: SurfacePersistenceOptions) {
  const qc = useQueryClient();
  const campaign = useOptionalCampaign();
  const { user, isAuthenticated } = useSession();

  const galaxyId = campaign?.galaxyId ?? null;
  const isLocalSandbox = !campaign || campaign.isLocalSandbox || !isAuthenticated || !galaxyId;
  const canPersist = !isLocalSandbox && Boolean(galaxyId);

  const planetKey = useMemo(
    () => buildPlanetKey(planet, moon, surfaceModel?.seed),
    [planet, moon, surfaceModel?.seed]
  );
  const planetTitle = useMemo(() => buildPlanetTitle(planet, moon), [planet, moon]);
  const detectedFeature: DetectedFeaturePreview | null = useMemo(
    () => detectProspectableFeature(currentTelemetry, surfaceModel),
    [currentTelemetry, surfaceModel]
  );

  const [lastScanResult, setLastScanResult] = useState<ScanResponse | null>(null);
  const restoredForKeyRef = useRef<string | null>(null);
  const initialMountPoseRef = useRef<{ key: string; lat: number; lon: number; mode: SurfaceDisplayMode } | null>(null);

  // Restore saved surface pose once when switching into a cloud campaign on this planet.
  useEffect(() => {
    if (!canPersist || !campaign) return;
    if (campaign.isResumeHydrated === false) return;
    const poseKey = `${galaxyId}:${planetKey}`;
    if (restoredForKeyRef.current === poseKey) return;
    const rs = campaign.resumeState;
    if (rs.lastPlanetKey && rs.lastPlanetKey !== planetKey) {
      restoredForKeyRef.current = poseKey;
      return;
    }
    const pose = parseStoredSurfacePose(rs.lastSurfacePose);
    restoredForKeyRef.current = poseKey;
    if (pose.lat !== undefined && pose.lon !== undefined && onRestoreCoords) {
      onRestoreCoords({ lat: pose.lat, lon: pose.lon });
    }
    if (pose.viewMode && (VALID_MODES as readonly string[]).includes(pose.viewMode) && onRestoreMode) {
      onRestoreMode(pose.viewMode as SurfaceDisplayMode);
    }
  }, [canPersist, campaign, galaxyId, planetKey, onRestoreCoords, onRestoreMode]);

  // Persist first-person / surface pose debounced only after user moves away from initial mount state.
  const syncResumeState = campaign?.syncResumeState;
  const isResumeHydrated = campaign?.isResumeHydrated ?? true;
  useEffect(() => {
    if (!canPersist || !syncResumeState || !isResumeHydrated) return;
    const poseKey = `${galaxyId}:${planetKey}`;
    const lat = Math.round(selectedCoords.lat * 1000) / 1000;
    const lon = Math.round(selectedCoords.lon * 1000) / 1000;
    if (!initialMountPoseRef.current || initialMountPoseRef.current.key !== poseKey) {
      initialMountPoseRef.current = { key: poseKey, lat, lon, mode: displayMode };
      return;
    }
    const init = initialMountPoseRef.current;
    if (init.lat === lat && init.lon === lon && init.mode === displayMode && headingDeg === 0) {
      return;
    }
    syncResumeState({
      lastScale: 'surface',
      lastPlanetKey: planetKey,
      lastSurfacePose: {
        lat,
        lon,
        headingDeg: Math.round(headingDeg * 10) / 10,
        viewMode: displayMode,
      },
    });
  }, [canPersist, syncResumeState, isResumeHydrated, galaxyId, planetKey, selectedCoords.lat, selectedCoords.lon, headingDeg, displayMode]);

  const bookmarksKey = useMemo(() => ['surface', 'bookmarks', galaxyId ?? '', planetKey] as const, [galaxyId, planetKey]);
  const coloniesKey = useMemo(() => ['surface', 'colonies', galaxyId ?? '', planetKey] as const, [galaxyId, planetKey]);
  const discoveriesKey = useMemo(() => ['surface', 'discoveries', galaxyId ?? '', planetKey] as const, [galaxyId, planetKey]);

  const bookmarksQuery = useQuery<SurfaceBookmarkRecord[]>({
    queryKey: bookmarksKey,
    queryFn: () => surfaceApi.listBookmarks({ galaxyId: galaxyId!, planetKey }),
    enabled: canPersist,
    staleTime: 20_000,
  });

  const coloniesQuery = useQuery<SurfaceColonyRecord[]>({
    queryKey: coloniesKey,
    queryFn: () => surfaceApi.listColonies({ galaxyId: galaxyId!, planetKey }),
    enabled: canPersist,
    staleTime: 20_000,
  });

  const discoveriesQuery = useQuery<XenobiologyDiscoveryRecord[]>({
    queryKey: discoveriesKey,
    queryFn: () => surfaceApi.listDiscoveries({ galaxyId: galaxyId!, planetKey }),
    enabled: canPersist,
    staleTime: 20_000,
  });

  const explorationQuery = useQuery({
    queryKey: progressionQueryKeys.exploration(galaxyId ?? '__none__'),
    queryFn: () => progressionApi.getExploration(galaxyId!),
    enabled: canPersist,
    staleTime: 30_000,
  });

  const firstDiscoveryByScope = useMemo(() => {
    const map = new Map<string, FirstDiscoveryCredit>();
    for (const fd of explorationQuery.data?.firstDiscoveries ?? []) {
      map.set(`${fd.scopeType}:${fd.scopeKey}`, fd);
    }
    return map;
  }, [explorationQuery.data?.firstDiscoveries]);

  const createBookmarkMut = useMutation({
    mutationFn: (input: { label: string; notes?: string; lat?: number; lon?: number }) =>
      surfaceApi.createBookmark({
        galaxyId: galaxyId!,
        planetKey,
        lat: input.lat ?? selectedCoords.lat,
        lon: input.lon ?? selectedCoords.lon,
        label: input.label.trim() || 'Field Beacon',
        notes: input.notes?.trim() ?? '',
      }),
    onSuccess: (bm) => {
      void qc.invalidateQueries({ queryKey: bookmarksKey });
      toast({ tone: 'ok', title: 'Field beacon deployed', description: `${bm.label} (${bm.lat.toFixed(1)}°, ${bm.lon.toFixed(1)}°)` });
    },
    onError: (err) => toast({ tone: 'danger', title: 'Could not save beacon', description: isApiError(err) ? err.message : undefined }),
  });

  const deleteBookmarkMut = useMutation({
    mutationFn: (id: string) => surfaceApi.deleteBookmark(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: bookmarksKey });
      toast({ tone: 'neutral', title: 'Field beacon removed' });
    },
    onError: (err) => toast({ tone: 'danger', title: 'Could not remove beacon', description: isApiError(err) ? err.message : undefined }),
  });

  const createColonyMut = useMutation({
    mutationFn: (input: { cityName: string; designation?: string }) =>
      surfaceApi.createColony({
        galaxyId: galaxyId!,
        planetKey,
        cityName: input.cityName.trim() || `${planetTitle} Outpost`,
        designation: input.designation || colonyDesignation || 'Outpost',
        coords: { lat: selectedCoords.lat, lon: selectedCoords.lon, elevationM: currentTelemetry.elevationMeters },
        metrics: {
          population: colonyPopulation ?? 0,
          biome: currentTelemetry.biome,
          temperatureK: currentTelemetry.temperatureK,
          pressureBar: currentTelemetry.pressureBar,
        },
      }),
    onSuccess: (col) => {
      void qc.invalidateQueries({ queryKey: coloniesKey });
      toast({ tone: 'ok', title: 'Colony outpost saved', description: `${col.cityName} · ${col.designation}` });
    },
    onError: (err) => toast({ tone: 'danger', title: 'Could not save outpost', description: isApiError(err) ? err.message : undefined }),
  });

  const createDiscoveryMut = useMutation({
    mutationFn: (input: { species: SpecimenSpecies; isPublic: boolean }) => {
      const sp = input.species;
      const kingdom: 'Flora' | 'Fungi' = 'kingdom' in sp && sp.kingdom === 'Fungi' ? 'Fungi' : 'Flora';
      return surfaceApi.createDiscovery({
        galaxyId: galaxyId!,
        planetKey,
        speciesKey: sp.id || sp.scientificName.toLowerCase().replace(/\s+/g, '-'),
        kingdom,
        binomialName: sp.scientificName,
        commonName: sp.commonName,
        species: sp as unknown as Record<string, unknown>,
        isPublic: input.isPublic,
      });
    },
    onSuccess: (rec) => {
      void qc.invalidateQueries({ queryKey: discoveriesKey });
      toast({ tone: 'ok', title: 'Specimen logged', description: `${rec.commonName} (${rec.binomialName})` });
    },
    onError: (err) => toast({ tone: 'danger', title: 'Could not log specimen', description: isApiError(err) ? err.message : undefined }),
  });

  const scanMut = useMutation({
    mutationFn: (opts?: {
      scopeType?: ScanScopeType;
      scopeKey?: string;
      title?: string;
      subtitle?: string;
      rarity?: CodexRarity;
      includeFeature?: boolean;
      isPublic?: boolean;
    }) => {
      const scopeType: ScanScopeType = opts?.scopeType ?? (opts?.includeFeature && detectedFeature ? 'landmark' : 'planet');
      const scopeKey =
        opts?.scopeKey ??
        (scopeType === 'landmark' && detectedFeature
          ? `${planetKey}:${detectedFeature.featureType}:${selectedCoords.lat.toFixed(1)},${selectedCoords.lon.toFixed(1)}`
          : planetKey);
      const feature =
        opts?.includeFeature !== false && detectedFeature
          ? toProspectedFeature(detectedFeature, selectedCoords)
          : undefined;
      return progressionApi.scanBody(galaxyId!, {
        scopeType,
        scopeKey,
        planetKey,
        title: opts?.title ?? (feature ? `${detectedFeature!.label} · ${planetTitle}` : planetTitle),
        subtitle: opts?.subtitle ?? currentTelemetry.biome,
        rarity: opts?.rarity ?? detectedFeature?.rarity ?? 'common',
        summary: buildPlanetScanSummary(planet, moon, surfaceModel),
        prospectedFeature: feature,
        isPublic: opts?.isPublic ?? false,
      });
    },
    onSuccess: (res) => {
      setLastScanResult(res);
      void qc.invalidateQueries({ queryKey: ['progression'] });
      void qc.invalidateQueries({ queryKey: progressionQueryKeys.exploration(galaxyId ?? '__none__') });
      toast({
        tone: res.isFirstDiscoverer ? 'ok' : 'neutral',
        title: res.isFirstDiscoverer ? `First Discovery! +${res.xpAwarded} XP` : `Scan Logged · +${res.xpAwarded} XP`,
        description:
          res.newAchievements.length > 0
            ? `Unlocked: ${res.newAchievements.map((a) => a.title || a.achievementKey).join(', ')}`
            : `Rank ${res.profile.explorerRank} · ${res.profile.rankTitle}`,
      });
    },
    onError: (err) => toast({ tone: 'danger', title: 'Field scan failed', description: isApiError(err) ? err.message : undefined }),
  });

  const scanCurrentSite = useCallback(
    async (opts?: Parameters<typeof scanMut.mutateAsync>[0]) => {
      if (!canPersist) return null;
      return scanMut.mutateAsync(opts);
    },
    [canPersist, scanMut]
  );

  const planetFirstDiscovery = firstDiscoveryByScope.get(`planet:${planetKey}`) ?? null;

  return {
    canPersist,
    isLocalSandbox,
    isAuthenticated,
    currentUserId: user?.id ?? null,
    galaxyId,
    planetKey,
    planetTitle,
    detectedFeature,
    lastScanResult,
    planetFirstDiscovery,
    firstDiscoveryByScope,
    bookmarks: bookmarksQuery.data ?? [],
    colonies: coloniesQuery.data ?? [],
    discoveries: discoveriesQuery.data ?? [],
    isLoadingBookmarks: bookmarksQuery.isLoading,
    isLoadingColonies: coloniesQuery.isLoading,
    isLoadingDiscoveries: discoveriesQuery.isLoading,
    isScanning: scanMut.isPending,
    isSavingBookmark: createBookmarkMut.isPending,
    isSavingColony: createColonyMut.isPending,
    isLoggingDiscovery: createDiscoveryMut.isPending,
    scanCurrentSite,
    createBookmark: (label: string, notes?: string) => createBookmarkMut.mutateAsync({ label, notes }),
    deleteBookmark: (id: string) => deleteBookmarkMut.mutateAsync(id),
    createColony: (cityName: string, designation?: string) => createColonyMut.mutateAsync({ cityName, designation }),
    logSpecimen: (species: SpecimenSpecies, isPublic: boolean) => createDiscoveryMut.mutateAsync({ species, isPublic }),
  };
}
