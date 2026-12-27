import { useState, useMemo, useCallback, useEffect } from 'react';
import {
  GalaxyConfig,
  GalaxySectorHex,
  GalaxyMorphology,
  GalaxyGridData,
  applyCachedSectorsToGalaxyGrid,
} from '../../core/data/galaxyData';
import { DEFAULT_SECTOR_CONFIG } from '../../core/data/sectorData';
import type { StarGenParams } from '../../core/data/starSystemData';
import { galaxiesApi } from '../../core/api/galaxiesApi';
import { sectorsApi } from '../../core/api/sectorsApi';
import {
  createGalaxyRealtimeClient,
  realtimeApi,
  type PresenceEntry,
  type RealtimeConnectionState,
} from '../../core/api/realtimeClient';
import { universeCache, SavedGalaxy } from '../../core/storage/universeCache';
import { toast } from '../ui';
import { useGalaxyCompactState, type CompactGalaxyResult } from './useGalaxyCompactState';

export type { CompactGalaxyResult };

export function useGalaxyState(options: {
  initialConfig?: Partial<GalaxyConfig>;
  initialSelectedCoord?: string | null;
  galaxyMode: 'sectors' | 'compact';
  onLaunchStarGen?: (params: StarGenParams, coord?: string) => void;
}) {
  const { initialConfig, initialSelectedCoord, galaxyMode, onLaunchStarGen } = options;

  const [config, setConfig] = useState<GalaxyConfig>(() => ({
    ...universeCache.getActiveGalaxyConfig(),
    ...(initialConfig || {}),
  }));
  const [draftConfig, setDraftConfig] = useState<GalaxyConfig>(config);
  const [customGalaxyData, setCustomGalaxyData] = useState<GalaxyGridData | null>(null);
  const [bgImageUrl, setBgImageUrl] = useState<string | null>(null);
  const [saveCatalogVersion, setSaveCatalogVersion] = useState(0);
  const [isGeneratingGalaxy, setIsGeneratingGalaxy] = useState(false);

  useEffect(() => {
    setDraftConfig(config);
    universeCache.saveActiveGalaxyConfig(config);
  }, [config]);

  const [serverGalaxyData, setServerGalaxyData] = useState<GalaxyGridData | null>(null);
  useEffect(() => {
    if (customGalaxyData) return;
    let cancelled = false;
    galaxiesApi
      .fetchGalaxyCached(config)
      .then((grid) => {
        if (!cancelled) setServerGalaxyData(grid);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [customGalaxyData, config]);

  const baseGalaxyData = useMemo<GalaxyGridData>(
    () =>
      customGalaxyData ||
      serverGalaxyData || {
        config,
        sectors: [],
        stats: {
          totalSectors: config.columns * config.rows,
          activeSectors: 0,
          avgDensity: 0,
          avgAge: 0,
          avgMetallicity: 0,
          totalEstimatedStars: 0,
          nebulaCount: 0,
        },
      },
    [customGalaxyData, serverGalaxyData, config]
  );

  const galaxyData = useMemo(
    () =>
      applyCachedSectorsToGalaxyGrid(baseGalaxyData, (coord, seed) =>
        universeCache.getCachedSectorByCoord(coord, seed)
      ),
    [baseGalaxyData, saveCatalogVersion]
  );

  const sectorByCoordMap = useMemo(() => {
    const map = new Map<string, GalaxySectorHex>();
    for (const s of galaxyData.sectors) map.set(s.coord, s);
    return map;
  }, [galaxyData.sectors]);

  const cachedSectorCoords = useMemo(() => {
    const set = new Set<string>();
    for (const s of galaxyData.sectors) {
      if (universeCache.isSectorCached(s.seed, s.coord)) set.add(s.coord);
    }
    return set;
  }, [galaxyData.sectors, saveCatalogVersion]);

  const [selectedSector, setSelectedSector] = useState<GalaxySectorHex | null>(() => {
    if (initialSelectedCoord) {
      const m = sectorByCoordMap.get(initialSelectedCoord);
      if (m) return m;
    }
    return sectorByCoordMap.get('2525') || galaxyData.sectors[0] || null;
  });
  const [hoveredSector, setHoveredSector] = useState<GalaxySectorHex | null>(null);

  useEffect(() => {
    if (selectedSector) {
      const match = sectorByCoordMap.get(selectedSector.coord);
      if (match) {
        setSelectedSector(match);
        return;
      }
    }
    if (initialSelectedCoord) {
      const initMatch = sectorByCoordMap.get(initialSelectedCoord);
      if (initMatch) {
        setSelectedSector(initMatch);
        return;
      }
    }
    setSelectedSector(sectorByCoordMap.get('2525') || galaxyData.sectors[0] || null);
  }, [galaxyData, sectorByCoordMap, initialSelectedCoord]);

  useEffect(() => {
    if (!selectedSector || galaxyMode !== 'sectors') return;
    if (universeCache.isSectorCached(selectedSector.seed, selectedSector.coord)) return;
    const timer = window.setTimeout(() => {
      void sectorsApi.prefetchSector({
        seed: selectedSector.seed,
        name: selectedSector.name,
        coord: selectedSector.coord,
        columns: 50,
        rows: 50,
        density: selectedSector.density,
        meanAge: selectedSector.meanAge,
        ageRange: selectedSector.ageRange,
        ageDistribution: selectedSector.ageDistribution,
        metallicityMean: selectedSector.metallicityMean,
        hasNebula: selectedSector.hasNebula,
        galaxyColorHex: selectedSector.colorHex,
        galaxyOpacity: selectedSector.opacity,
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [selectedSector, galaxyMode]);

  const [customSectorNames, setCustomSectorNames] = useState<Record<string, string>>(() =>
    universeCache.getSectorNamesForSeed(config.seed)
  );
  useEffect(() => {
    setCustomSectorNames(universeCache.getSectorNamesForSeed(config.seed));
  }, [config.seed]);

  const activeCloudGalaxyId = universeCache.getActiveCloudGalaxyId();
  const [presence, setPresence] = useState<PresenceEntry[]>([]);
  const [rtState, setRtState] = useState<RealtimeConnectionState>('idle');

  useEffect(() => {
    if (!activeCloudGalaxyId) {
      setPresence([]);
      setRtState('idle');
      return;
    }
    const rt = createGalaxyRealtimeClient(activeCloudGalaxyId, {
      view: galaxyMode === 'compact' ? 'galaxy-compact' : 'galaxy',
      coord: selectedSector?.coord,
      onStateChange: setRtState,
      onConnected: (hs) => setPresence(hs.presence || []),
    });
    const refreshPresence = () => {
      void realtimeApi
        .getPresence(activeCloudGalaxyId)
        .then((res) => setPresence(res.presence || []))
        .catch(() => {});
    };
    rt.on('sector.renamed', (msg) => {
      const p = msg.payload as { coord?: string; customName?: string } | undefined;
      if (p?.coord && p?.customName) {
        universeCache.setSectorNameForSeed(config.seed, p.coord, p.customName);
        setCustomSectorNames(universeCache.getSectorNamesForSeed(config.seed));
        toast({ tone: 'neutral', title: `Sector ${p.coord} renamed to "${p.customName}"` });
      }
    });
    rt.on('sector.delta_applied', (msg) => {
      const p = msg.payload as { coord?: string } | undefined;
      toast({
        tone: 'ok',
        title: `Sector ${p?.coord ?? ''} delta applied`,
        description: 'Galaxy state synced from lobby.',
      });
    });
    rt.on('empire.system_claimed', (msg) => {
      const p = msg.payload as { systemName?: string; empireName?: string } | undefined;
      toast({
        tone: 'ok',
        title: `${p?.empireName ?? 'Empire'} claimed ${p?.systemName ?? 'a star system'}`,
      });
    });
    rt.on('galaxy.updated', () => {
      void universeCache.syncGalaxiesFromCloud();
    });
    rt.on('presence.*', refreshPresence);
    rt.connect();
    return () => {
      rt.close();
    };
  }, [activeCloudGalaxyId, config.seed, galaxyMode]);

  const compact = useGalaxyCompactState({
    config,
    galaxyMode,
    galaxyData,
    saveCatalogVersion,
    activeCloudGalaxyId,
    onLaunchStarGen,
  });

  const handleSaveCurrentGalaxy = useCallback(() => {
    const secCount = universeCache.getLoadedSectorCount();
    const sysCount = universeCache.getLoadedSystemCount();
    const finalName = config.name || `Galaxy Seed #${config.seed}`;
    void universeCache
      .saveCurrentUniverseToCloud(
        { ...config, name: finalName },
        finalName,
        `Saved with ${secCount} cached sectors and ${sysCount} star systems.`,
        galaxyData.stats
      )
      .then((saved) => {
        setSaveCatalogVersion((v) => v + 1);
        toast({
          tone: 'ok',
          title: `Saved "${saved.name}"`,
          description: `Seed #${saved.seed} · ${secCount} sectors · ${sysCount} systems`,
        });
      });
  }, [config, galaxyData]);

  const handleRollGalaxy = useCallback(() => {
    setCustomGalaxyData(null);
    setBgImageUrl(null);
    universeCache.clearSectorCache();
    universeCache.clearSystemCache();
    setConfig((prev) => ({ ...prev, seed: Math.floor(Math.random() * 90000) + 1000 }));
  }, []);

  const handleMorphologyChange = useCallback((morph: GalaxyMorphology) => {
    setCustomGalaxyData(null);
    setBgImageUrl(null);
    universeCache.clearSectorCache();
    universeCache.clearSystemCache();
    setConfig((prev) => ({ ...prev, morphology: morph }));
  }, []);

  const handleLiveCommitConfig = useCallback(
    (nextConfig: GalaxyConfig) => {
      if (nextConfig.seed !== config.seed || nextConfig.morphology !== config.morphology) {
        universeCache.clearSectorCache();
        universeCache.clearSystemCache();
      }
      setCustomGalaxyData(null);
      setBgImageUrl(null);
      setConfig(nextConfig);
    },
    [config.seed, config.morphology]
  );

  const handleLoadSavedGalaxy = useCallback((saved: SavedGalaxy) => {
    universeCache.loadGalaxy(saved);
    setConfig(saved.config);
    setCustomGalaxyData(null);
    setBgImageUrl(null);
    const secCount =
      saved.cachedSectorCount ?? (saved.cachedSectors ? Object.keys(saved.cachedSectors).length : 0);
    const sysCount =
      saved.cachedSystemCount ?? (saved.cachedSystems ? Object.keys(saved.cachedSystems).length : 0);
    toast({
      tone: 'ok',
      title: `Loaded "${saved.name}"`,
      description: `Seed #${saved.seed} · ${secCount} sectors · ${sysCount} systems`,
    });
  }, []);

  const handleQuickGenerateSector = useCallback(
    (
      sector: GalaxySectorHex,
      opts: { density: number; meanAge: number; metallicityMean: number; hasNebula: boolean; name?: string }
    ) => {
      const newSeed = Math.floor(Math.random() * 90000) + 1000;
      const finalName = opts.name || sector.name || `Sector ${sector.coord}`;
      universeCache.setSectorDescriptorAtCoord(
        sector.coord,
        {
          columns: 50,
          rows: 50,
          density: opts.density,
          meanAge: opts.meanAge,
          ageRange: sector.ageRange || 4.0,
          ageDistribution: sector.ageDistribution || 'normal',
          ageSigma: +((sector.ageRange || 4.0) / 2.2).toFixed(2),
          metallicityMean: opts.metallicityMean,
          metallicitySigma: 0.22,
          seed: newSeed,
          galaxyColorHex: sector.colorHex,
          galaxyOpacity: sector.opacity,
          coord: sector.coord,
          name: finalName,
          hasNebula: opts.hasNebula,
        },
        sector.seed
      );
      if (opts.name) setCustomSectorNames((prev) => ({ ...prev, [sector.coord]: opts.name! }));
      setSaveCatalogVersion((v) => v + 1);
      toast({
        tone: 'ok',
        title: `Populated ${finalName}`,
        description: `Sector ${sector.coord} (${Math.round(opts.density * 100)}% density)`,
      });
    },
    []
  );

  const handleClearSector = useCallback((sector: GalaxySectorHex) => {
    universeCache.setSectorDescriptorAtCoord(
      sector.coord,
      {
        ...DEFAULT_SECTOR_CONFIG,
        columns: 50,
        rows: 50,
        density: 0,
        seed: sector.seed,
        coord: sector.coord,
        name: `Sector ${sector.coord} (Empty)`,
        hasNebula: false,
      },
      sector.seed
    );
    setCustomSectorNames((prev) => ({ ...prev, [sector.coord]: `Sector ${sector.coord} (Empty)` }));
    setSaveCatalogVersion((v) => v + 1);
    toast({ tone: 'neutral', title: `Cleared Sector ${sector.coord}` });
  }, []);

  return {
    config, setConfig, draftConfig, setDraftConfig, customGalaxyData, setCustomGalaxyData,
    bgImageUrl, setBgImageUrl, saveCatalogVersion, setSaveCatalogVersion,
    isGeneratingGalaxy, setIsGeneratingGalaxy,
    galaxyData, sectorByCoordMap, cachedSectorCoords,
    selectedSector, setSelectedSector, hoveredSector, setHoveredSector,
    customSectorNames, setCustomSectorNames, activeCloudGalaxyId, presence, rtState,
    ...compact,
    handleSaveCurrentGalaxy, handleRollGalaxy, handleMorphologyChange, handleLiveCommitConfig,
    handleLoadSavedGalaxy, handleQuickGenerateSector, handleClearSector,
  };
}
