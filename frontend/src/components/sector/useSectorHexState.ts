import { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import {
  SectorHexConfig,
  SectorHexGridData,
  SectorHexSystem,
  DEFAULT_SECTOR_CONFIG,
} from '../../core/data/sectorData';
import {
  computeSystemFilterTraits,
  checkSystemMatchesFilters,
  type SectorFilterCategory,
  type LifeFilterLogic,
  type MassFilterBracket,
} from '../../core/generation/sectorFilters';
import {
  SectorEmpire,
  buildSystemColonyMap,
  loadEmpiresForSector,
  saveEmpiresForSector,
  loadLastSectorConfig,
  saveLastSectorConfig,
} from '../../core/data/empireSession';
import { empiresApi } from '../../core/api/empiresApi';
import { syncFoundedEmpireToCloud, syncSystemClaimToCloud } from './sectorCloudEmpireSync';
import { galaxiesApi } from '../../core/api/galaxiesApi';
import { appQueryClient, queryKeys } from '../../core/api/queryClient';
import { sectorsApi } from '../../core/api/sectorsApi';
import { stargenApi } from '../../core/api/stargenApi';
import {
  createGalaxyRealtimeClient,
  realtimeApi,
  type PresenceEntry,
  type RealtimeConnectionState,
} from '../../core/api/realtimeClient';
import type { GalaxyGridData, GalaxySectorHex } from '../../core/data/galaxyData';
import { universeCache } from '../../core/storage/universeCache';
import { toast } from '../ui';
import { getBiosphereDisplay } from './panels/SectorSystemInspector';
import { getAdjacentHexCoords, resolveAdjacentSectors } from './generation/adjacentSectorsGen';
import { useSectorEditActions } from './useSectorEditActions';

function doesCachedSectorMatchConfig(cached: SectorHexGridData, cfg: SectorHexConfig): boolean {
  if (Boolean(cached.hasNebula) !== Boolean(cfg.hasNebula)) return false;
  if (cached.config.columns !== cfg.columns || cached.config.rows !== cfg.rows) return false;
  if (Math.abs((cached.config.density ?? 0) - (cfg.density ?? 0)) >= 0.005) return false;
  if (Math.abs((cached.config.meanAge ?? 0) - (cfg.meanAge ?? 0)) >= 0.05) return false;
  if (Math.abs((cached.config.metallicityMean ?? 0) - (cfg.metallicityMean ?? 0)) >= 0.01) return false;
  return true;
}

export function useSectorHexState(
  initialConfig?: Partial<SectorHexConfig> | null,
  initialAdjacentGalaxySectors?: GalaxySectorHex[] | null
) {
  const [config, setConfig] = useState<SectorHexConfig>(() => {
    if (initialConfig && Object.keys(initialConfig).length > 0) {
      return { ...DEFAULT_SECTOR_CONFIG, ...initialConfig };
    }
    const saved = loadLastSectorConfig();
    if (saved && typeof saved === 'object' && saved.seed) {
      return { ...DEFAULT_SECTOR_CONFIG, ...saved };
    }
    return DEFAULT_SECTOR_CONFIG;
  });

  useEffect(() => {
    if (initialConfig) setConfig((prev) => ({ ...prev, ...initialConfig }));
  }, [initialConfig]);

  useEffect(() => {
    saveLastSectorConfig(config);
  }, [config]);

  const sectorCacheKey = useMemo(
    () => universeCache.getSectorCacheKey(config.seed, config.coord),
    [config.seed, config.coord]
  );

  const [isFromCache, setIsFromCache] = useState(() =>
    universeCache.hasCachedSector(universeCache.getSectorCacheKey(config.seed, config.coord))
  );
  const [isGeneratingSector, setIsGeneratingSector] = useState(() =>
    !universeCache.hasCachedSector(universeCache.getSectorCacheKey(config.seed, config.coord))
  );
  const [isEnrichingSector, setIsEnrichingSector] = useState(false);
  const [cachedSystemCount, setCachedSystemCount] = useState(() =>
    universeCache.getLoadedSystemCount()
  );

  const [gridData, setGridData] = useState<SectorHexGridData>(() => {
    const key = universeCache.getSectorCacheKey(config.seed, config.coord);
    const cached = universeCache.getCachedSector(key);
    if (cached && doesCachedSectorMatchConfig(cached, config)) return cached;
    return {
      config,
      cells: [],
      systems: [],
      hyperlanes: [],
      nebula: null,
      sectorWidth: 2400,
      sectorHeight: 2400,
      parsecWidth: 50,
      parsecHeight: 50,
      hexCenterX: 1200,
      hexCenterY: 1200,
      hexRadius: 1120,
      hexPoints: '1200,80 2170,640 2170,1760 1200,2320 230,1760 230,640',
      hexInnerPoints: '1200,115 2139,658 2139,1742 1200,2285 261,1742 261,658',
      hexVertices: [],
      integratedColorHex: '#38bdf8',
      hasNebula: Boolean(config.hasNebula),
      stats: {
        totalHexes: config.columns * config.rows,
        occupiedHexes: 0,
        occupancyPct: 0,
        totalStars: 0,
        hyperlaneCount: 0,
        obCount: 0,
        afCount: 0,
        gCount: 0,
        kmCount: 0,
        remnantCount: 0,
        multipleSystemCount: 0,
        heavyMassCount: 0,
        giantCount: 0,
        habitableCount: 0,
        nonMsCount: 0,
      },
    };
  });

  useEffect(() => {
    const cached = universeCache.getCachedSector(sectorCacheKey);
    if (cached && doesCachedSectorMatchConfig(cached, config) && !cached.isFastSkeleton) {
      setIsFromCache(true);
      setGridData(cached);
      setIsGeneratingSector(false);
      setIsEnrichingSector(false);
      return;
    }
    const queryCached = appQueryClient.getQueryData<SectorHexGridData>(
      queryKeys.sector(JSON.stringify(config))
    );
    if (queryCached && doesCachedSectorMatchConfig(queryCached, config) && !queryCached.isFastSkeleton) {
      universeCache.cacheLoadedSector(sectorCacheKey, queryCached);
      setIsFromCache(true);
      setGridData(queryCached);
      setIsGeneratingSector(false);
      setIsEnrichingSector(false);
      return;
    }
    let cancelled = false;
    setIsGeneratingSector(true);
    setIsEnrichingSector(false);

    const runEnrichment = () => {
      if (cancelled) return;
      setIsEnrichingSector(true);
      sectorsApi
        .fetchSectorCached(config)
        .then((fresh) => {
          if (cancelled) return;
          universeCache.cacheLoadedSector(sectorCacheKey, fresh);
          setIsFromCache(false);
          setGridData(fresh);
          setIsGeneratingSector(false);
          setIsEnrichingSector(false);
          setCachedSystemCount((c) => c + 1);
        })
        .catch(() => {
          if (!cancelled) {
            setIsGeneratingSector(false);
            setIsEnrichingSector(false);
          }
        });
    };

    // Stage 1 FIRST, then Stage 2 sequentially so 1-vCPU Cloud Run never contends with itself.
    sectorsApi
      .fetchSectorFastCached(config)
      .then((fastGrid) => {
        if (cancelled) return;
        if (!universeCache.hasCachedSector(sectorCacheKey)) {
          universeCache.cacheLoadedSector(sectorCacheKey, fastGrid);
        }
        setIsFromCache(false);
        setGridData((prev) =>
          !prev.isFastSkeleton &&
          prev.systems.length > 0 &&
          doesCachedSectorMatchConfig(prev, config) &&
          prev.config.seed === config.seed
            ? prev
            : fastGrid
        );
        setIsGeneratingSector(false);
        runEnrichment();
      })
      .catch(() => {
        runEnrichment();
      });

    return () => {
      cancelled = true;
    };
  }, [config, sectorCacheKey]);

  const [selectedCoord, setSelectedCoord] = useState<string | null>(() => gridData.systems[0]?.coord || null);
  const [selectedSystem, setSelectedSystem] = useState<SectorHexSystem | null>(() => gridData.systems[0] || null);
  const [hoveredSystem, setHoveredSystem] = useState<SectorHexSystem | null>(null);

  useEffect(() => {
    if (gridData.systems.length > 0) {
      if (selectedSystem) {
        const match = gridData.systems.find((s) => s.coord === selectedSystem.coord);
        setSelectedSystem(match || gridData.systems[0]);
        setSelectedCoord(match ? match.coord : gridData.systems[0]?.coord || null);
      } else {
        setSelectedSystem(gridData.systems[0]);
        setSelectedCoord(gridData.systems[0]?.coord || null);
      }
    } else {
      setSelectedSystem(null);
      setSelectedCoord(null);
    }
  }, [gridData]);

  useEffect(() => {
    const target = hoveredSystem || selectedSystem;
    if (!target) return;
    const timer = setTimeout(() => {
      void stargenApi.prefetchSystem({
        sysMass: target.mass,
        age: target.age,
        feh: target.metallicity,
        forcedMult: 'auto',
        id: target.id,
        name: target.name,
      });
    }, 220);
    return () => clearTimeout(timer);
  }, [hoveredSystem, selectedSystem]);

  const [activeFilterCats, setActiveFilterCats] = useState<Set<SectorFilterCategory>>(new Set());
  const [lifeFilterLogic, setLifeFilterLogic] = useState<LifeFilterLogic>('and');
  const [massBracket, setMassBracket] = useState<MassFilterBracket>('all');
  const [customMinMass, setCustomMinMass] = useState('0.1');
  const [customMaxMass, setCustomMaxMass] = useState('50.0');
  const [showMassMenu, setShowMassMenu] = useState(false);

  const hasActiveFilters = activeFilterCats.size > 0 || massBracket !== 'all';

  const toggleFilterCat = useCallback((id: SectorFilterCategory) => {
    if (id === 'all') {
      setActiveFilterCats(new Set());
      setMassBracket('all');
      return;
    }
    setActiveFilterCats((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const systemTraitsMap = useMemo(() => {
    const map = new Map<
      string,
      { hasWater: boolean; hasAmmonia: boolean; hasMulti: boolean; hasTerrestrial: boolean; isNonMs: boolean; biosphereDisplay: string }
    >();
    for (const sys of gridData.systems) {
      map.set(sys.id, { ...computeSystemFilterTraits(sys), biosphereDisplay: getBiosphereDisplay(sys) });
    }
    return map;
  }, [gridData.systems]);

  const cachedSystemIds = useMemo(() => {
    const set = new Set<string>();
    for (const sys of gridData.systems) {
      if (universeCache.hasCachedSystem(sys.id)) set.add(sys.id);
    }
    return set;
  }, [gridData.systems, cachedSystemCount]);

  const matchedSystemIds = useMemo(() => {
    if (!hasActiveFilters) return null;
    const set = new Set<string>();
    for (const system of gridData.systems) {
      if (
        checkSystemMatchesFilters(
          system,
          activeFilterCats,
          massBracket,
          customMinMass,
          customMaxMass,
          systemTraitsMap.get(system.id),
          lifeFilterLogic
        )
      ) {
        set.add(system.id);
      }
    }
    return set;
  }, [hasActiveFilters, gridData.systems, systemTraitsMap, activeFilterCats, massBracket, customMinMass, customMaxMass, lifeFilterLogic]);

  const matchingStarsCount = matchedSystemIds ? matchedSystemIds.size : gridData.systems.length;

  const activeGalCfg = useMemo(() => universeCache.getActiveGalaxyConfig(), [config.coord, config.seed]);
  const [neighborGalaxySectors, setNeighborGalaxySectors] = useState<GalaxySectorHex[]>(() =>
    initialAdjacentGalaxySectors && initialAdjacentGalaxySectors.length > 0 ? initialAdjacentGalaxySectors : []
  );
  useEffect(() => {
    if (initialAdjacentGalaxySectors && initialAdjacentGalaxySectors.length > 0) {
      setNeighborGalaxySectors(initialAdjacentGalaxySectors);
    }
  }, [initialAdjacentGalaxySectors]);

  useEffect(() => {
    const coord = config.coord && /^\d{4}$/.test(config.coord.trim()) ? config.coord.trim() : '2525';
    const col = parseInt(coord.slice(0, 2), 10);
    const row = parseInt(coord.slice(2, 4), 10);
    const expectedCoords = getAdjacentHexCoords(col, row, activeGalCfg.columns, activeGalCfg.rows).map(
      (a) => `${String(a.col).padStart(2, '0')}${String(a.row).padStart(2, '0')}`
    );
    const haveSet = new Set(neighborGalaxySectors.map((s) => s.coord));
    if (expectedCoords.length > 0 && expectedCoords.every((c) => haveSet.has(c))) {
      return;
    }
    let cancelled = false;
    galaxiesApi
      .fetchAdjacentSectorsCached(activeGalCfg, coord)
      .then((sectors) => {
        if (!cancelled && sectors.length > 0) setNeighborGalaxySectors(sectors);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeGalCfg, config.coord]);

  const activeGalaxyData = useMemo<GalaxyGridData>(
    () => ({
      config: activeGalCfg,
      sectors: neighborGalaxySectors,
      stats: {
        totalSectors: activeGalCfg.columns * activeGalCfg.rows,
        activeSectors: neighborGalaxySectors.length,
        avgDensity: 0,
        avgAge: 0,
        avgMetallicity: 0,
        totalEstimatedStars: 0,
        nebulaCount: 0,
      },
    }),
    [activeGalCfg, neighborGalaxySectors]
  );

  const adjacentSectors = useMemo(
    () => resolveAdjacentSectors(config.coord, activeGalaxyData, (c, s) => universeCache.getCachedSectorByCoord(c, s)),
    [config.coord, activeGalaxyData, cachedSystemCount]
  );

  const [empires, setEmpires] = useState<SectorEmpire[]>(() => loadEmpiresForSector(config.seed, config.columns, config.rows).empires);
  const [activeEmpireId, setActiveEmpireId] = useState<string | null>(() => loadEmpiresForSector(config.seed, config.columns, config.rows).activeEmpireId);
  const [isSpawnEmpireMode, setIsSpawnEmpireMode] = useState(false);
  const [isEmpireModalOpen, setIsEmpireModalOpen] = useState(false);
  const [empireTargetSystem, setEmpireTargetSystem] = useState<SectorHexSystem | null>(null);

  const loadedEmpireKeyRef = useRef<string | null>(null);
  const activeEmpireKey = `${config.seed}_${config.columns}x${config.rows}`;

  useEffect(() => {
    if (isGeneratingSector || gridData.isFastSkeleton || gridData.config.seed !== config.seed || gridData.config.columns !== config.columns || gridData.config.rows !== config.rows) {
      return;
    }
    const loaded = loadEmpiresForSector(config.seed, config.columns, config.rows);
    if (!loaded.hasAutoSeeded && gridData.systems.length > 0) {
      if (Array.isArray(gridData.autoEmpires)) {
        const nextId = gridData.autoEmpires[0]?.id ?? null;
        saveEmpiresForSector(config.seed, gridData.autoEmpires, nextId, config.columns, config.rows, true);
        setEmpires(gridData.autoEmpires);
        setActiveEmpireId(nextId);
        loadedEmpireKeyRef.current = activeEmpireKey;
        return;
      }
      let cancelled = false;
      sectorsApi
        .generateEmpires({ sectorConfig: config, sectorSeed: config.seed })
        .then((generated) => {
          if (cancelled) return;
          const nextId = generated[0]?.id ?? null;
          saveEmpiresForSector(config.seed, generated, nextId, config.columns, config.rows, true);
          setEmpires(generated);
          setActiveEmpireId(nextId);
          loadedEmpireKeyRef.current = activeEmpireKey;
        })
        .catch(() => {});
      return () => { cancelled = true; };
    }
    setEmpires(loaded.empires);
    setActiveEmpireId(loaded.activeEmpireId);
    loadedEmpireKeyRef.current = activeEmpireKey;
  }, [isGeneratingSector, gridData, config.seed, config.columns, config.rows, activeEmpireKey]);

  useEffect(() => {
    if (loadedEmpireKeyRef.current !== activeEmpireKey) return;
    saveEmpiresForSector(config.seed, empires, activeEmpireId, config.columns, config.rows, true);
  }, [empires, activeEmpireId, config.seed, config.columns, config.rows, activeEmpireKey]);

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
      view: 'sector',
      coord: config.coord,
      onStateChange: setRtState,
      onConnected: (hs) => setPresence(hs.presence || []),
    });
    const refreshPresence = () => {
      void realtimeApi.getPresence(activeCloudGalaxyId).then((r) => setPresence(r.presence || [])).catch(() => {});
    };
    rt.on('empire.system_claimed', (msg) => {
      const p = msg.payload as { systemName?: string; empireName?: string } | undefined;
      toast({ tone: 'ok', title: `${p?.empireName ?? 'Empire'} claimed ${p?.systemName ?? 'system'}` });
      void empiresApi.listEmpires(activeCloudGalaxyId).catch(() => {});
    });
    rt.on('sector.delta_applied', (msg) => {
      const p = msg.payload as { coord?: string } | undefined;
      toast({ tone: 'ok', title: `Sector ${p?.coord ?? config.coord ?? ''} updated`, description: 'Delta synced from lobby.' });
    });
    rt.on('empire.*', () => {
      void empiresApi.listEmpires(activeCloudGalaxyId).catch(() => {});
    });
    rt.on('presence.*', refreshPresence);
    rt.connect();
    return () => rt.close();
  }, [activeCloudGalaxyId, config.coord]);

  const activeEmpire = useMemo(() => {
    if (empires.length === 0) return null;
    return empires.find((e) => e.id === activeEmpireId) || empires[0];
  }, [empires, activeEmpireId]);

  const colonyMap = useMemo(() => buildSystemColonyMap(empires), [empires]);
  const empireMap = useMemo(() => {
    const map = new Map<string, SectorEmpire>();
    for (const emp of empires) {
      for (const sysId of emp.claimedSystemIds) map.set(sysId, emp);
    }
    for (const [sysId, info] of colonyMap.entries()) {
      if (!map.has(sysId)) map.set(sysId, info.empire);
    }
    return map;
  }, [empires, colonyMap]);

  const handleStartSpawnEmpire = useCallback(() => {
    if (selectedSystem && selectedSystem.candidateHabitable) {
      setEmpireTargetSystem(selectedSystem);
      setIsEmpireModalOpen(true);
      setIsSpawnEmpireMode(false);
    } else {
      setIsSpawnEmpireMode(true);
      toast({ tone: 'neutral', title: 'Select a habitable star system to spawn empire' });
    }
  }, [selectedSystem]);

  const handleFoundEmpire = useCallback((newEmpire: SectorEmpire) => {
    setEmpires((prev) => [
      ...prev.map((emp) => ({ ...emp, claimedSystemIds: emp.claimedSystemIds.filter((id) => id !== newEmpire.homeworldSystemId) })),
      newEmpire,
    ]);
    setActiveEmpireId(newEmpire.id);
    setIsSpawnEmpireMode(false);
    if (activeCloudGalaxyId) {
      void syncFoundedEmpireToCloud(activeCloudGalaxyId, newEmpire, appQueryClient);
    }
    toast({ tone: 'ok', title: `Founded ${newEmpire.name}`, description: 'Shift+Click stars to expand territory.' });
  }, [activeCloudGalaxyId]);

  const handleClaimToggle = useCallback(
    (system: SectorHexSystem) => {
      if (!activeEmpire) {
        toast({ tone: 'warn', title: 'Spawn or select an active empire first' });
        return;
      }
      const owner = empireMap.get(system.id);
      if (owner && owner.id === activeEmpire.id) {
        if (system.id === activeEmpire.homeworldSystemId) {
          toast({ tone: 'warn', title: 'Cannot unclaim capital homeworld' });
          return;
        }
        setEmpires((prev) =>
          prev.map((emp) =>
            emp.id === activeEmpire.id ? { ...emp, claimedSystemIds: emp.claimedSystemIds.filter((id) => id !== system.id) } : emp
          )
        );
        if (activeCloudGalaxyId) {
          void syncSystemClaimToCloud(activeCloudGalaxyId, activeEmpire.name, system.id, config.coord || '', false, appQueryClient);
        }
      } else {
        setEmpires((prev) =>
          prev.map((emp) =>
            emp.id === activeEmpire.id
              ? { ...emp, claimedSystemIds: Array.from(new Set([...emp.claimedSystemIds, system.id])) }
              : { ...emp, claimedSystemIds: emp.claimedSystemIds.filter((id) => id !== system.id) }
          )
        );
        if (activeCloudGalaxyId) {
          void syncSystemClaimToCloud(activeCloudGalaxyId, activeEmpire.name, system.id, config.coord || '', true, appQueryClient);
        }
        toast({ tone: 'ok', title: `Claimed ${system.name} for ${activeEmpire.name}` });
      }
    },
    [activeEmpire, empireMap, activeCloudGalaxyId, config.coord]
  );

  const editActions = useSectorEditActions({
    config, setConfig, gridData, setGridData, sectorCacheKey, setIsFromCache, setIsGeneratingSector,
    setCachedSystemCount, setSelectedSystem, setSelectedCoord, setEmpires, setActiveEmpireId, activeCloudGalaxyId,
  });

  return {
    config, setConfig, gridData, setGridData, sectorCacheKey, isFromCache, setIsFromCache, isGeneratingSector, isEnrichingSector,
    cachedSystemCount, setCachedSystemCount, selectedCoord, setSelectedCoord, selectedSystem, setSelectedSystem,
    hoveredSystem, setHoveredSystem, activeFilterCats, setActiveFilterCats, lifeFilterLogic, setLifeFilterLogic,
    massBracket, setMassBracket, customMinMass, setCustomMinMass, customMaxMass, setCustomMaxMass, showMassMenu, setShowMassMenu,
    hasActiveFilters, toggleFilterCat, systemTraitsMap, cachedSystemIds, matchedSystemIds, matchingStarsCount,
    activeGalaxyData, adjacentSectors, empires, setEmpires, activeEmpireId, setActiveEmpireId, activeEmpire, colonyMap, empireMap,
    isSpawnEmpireMode, setIsSpawnEmpireMode, isEmpireModalOpen, setIsEmpireModalOpen, empireTargetSystem, setEmpireTargetSystem,
    handleStartSpawnEmpire, handleFoundEmpire, handleClaimToggle,
    ...editActions,
    activeCloudGalaxyId, presence, rtState,
  };
}
