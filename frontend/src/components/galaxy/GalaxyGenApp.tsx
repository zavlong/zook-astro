import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import {
  Compass,
  Sparkles,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Check,
  Image as ImageIcon,
  Hexagon,
  Tag,
  Layers,
  RotateCw,
  Cloud,
  Route,
  CircleDot,
  Orbit,
} from 'lucide-react';
import {
  GalaxyConfig,
  GalaxySectorHex,
  GalaxyMorphology,
  GalaxyGridData,
  applyCachedSectorsToGalaxyGrid,
} from '../../core/data/galaxyData';
import { generateBlurredGalaxyBackground } from '../../core/rendering/galaxyBackdropRenderer';
import { getHexGridOverlayUrl } from '../../core/rendering/hexGridOverlayRenderer';
import { getStarAssetPath } from '../../core/rendering/starPortraitRenderer';
import { ImageQuantizerModal } from './ImageQuantizerModal';
import { SavedGalaxiesModal } from './SavedGalaxiesModal';
import { SectorExportImportModal } from '../sector/SectorExportImportModal';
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
} from '../../core/generation/sectorFilters';
import type { StarGenParams } from '../../core/data/starSystemData';
import {
  buildSystemColonyMap,
  importEmpiresFromJSON,
  loadEmpiresForSector,
  saveEmpiresForSector,
  type SectorEmpire,
} from '../../core/data/empireSession';
import { downloadEmpiresBackup } from '../../core/api/exportHelpers';
import { type ParsedSectorImportResult } from '../../core/api/architectApi';
import { empiresApi, type EmpireExportBackup } from '../../core/api/empiresApi';
import { galaxiesApi } from '../../core/api/galaxiesApi';
import { sectorsApi } from '../../core/api/sectorsApi';
import { stargenApi } from '../../core/api/stargenApi';
import { createGalaxyRealtimeClient } from '../../core/api/realtimeClient';
import { universeCache, SavedGalaxy } from '../../core/storage/universeCache';
import { GenerationLoadingOverlay } from '../ui/GenerationLoadingOverlay';
import { GalaxyTopToolbar } from './panels/GalaxyTopToolbar';
import { GalaxySectorInspector } from './panels/GalaxySectorInspector';
import { GalaxyParametersModal } from './modals/GalaxyParametersModal';
import { generateGalaxy3DPointCloud } from './generation/galaxy3DPointCloudGen';
import { GalaxyScene3D, type Galaxy3DCameraPreset } from './rendering/GalaxyScene3D';
import { hexToRgb, rgbToHex } from '../../core/math/colorUtils';

const yieldToMainThread = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function mixSectorHexWithMagenta(hex: string, magentaWeight = 0.58): string {
  const [r, g, b] = hexToRgb(hex);
  const w = Math.max(0, Math.min(1, magentaWeight));
  const inv = 1 - w;
  const mr = (r / 255) * inv + 1.0 * w;
  const mg = (g / 255) * inv + 0.08 * w;
  const mb = (b / 255) * inv + 0.8 * w;
  const peak = Math.max(mr, mg, mb, 1e-4);
  const lift = peak < 0.8 ? 0.9 / peak : 1.0;
  const cr = Math.min(255, Math.round(Math.pow(Math.min(1, mr * lift), 0.92) * 255));
  const cg = Math.max(10, Math.min(224, Math.round(Math.pow(Math.max(0, mg * lift), 1.38) * 0.78 * 255)));
  const cb = Math.min(255, Math.round(Math.pow(Math.min(1, mb * lift), 0.92) * 255));
  return rgbToHex(cr, cg, cb);
}
import { GalaxySectorTooltip } from './ui/GalaxySectorTooltip';
import { SectorScene3D } from '../sector/rendering/SectorScene3D';
import {
  generateSector3DSceneData,
  getWormholeArchSign,
  type Sector3DSceneData,
} from '../sector/generation/sector3DPointCloudGen';

interface CompactGalaxyResult {
  gridData: SectorHexGridData;
  sceneData: Sector3DSceneData;
}
import { SectorSystemTooltip } from '../sector/ui/SectorSystemTooltip';
import { LifeFilterGroup } from '../sector/ui/LifeFilterGroup';
import { SpawnEmpireModal } from '../sector/SpawnEmpireModal';
import { ActiveEmpireBar } from '../sector/ui/ActiveEmpireBar';
import {
  SectorSystemInspector,
  getBiosphereDisplay,
} from '../sector/panels/SectorSystemInspector';

interface GalaxyGenAppProps {
  onSelectSector: (sector: GalaxySectorHex) => void;
  onOpenAsSector?: (sectorConfig: Partial<SectorHexConfig>) => void;
  onLaunchStarGen?: (params: StarGenParams, coord?: string) => void;
  galaxyMode?: 'sectors' | 'compact';
  onChangeGalaxyMode?: (mode: 'sectors' | 'compact') => void;
  onGoHome?: () => void;
  initialConfig?: Partial<GalaxyConfig>;
  initialSelectedCoord?: string | null;
  returnTransition?: boolean;
  showUI?: boolean;
}

export const GalaxyGenApp: React.FC<GalaxyGenAppProps> = ({
  onSelectSector,
  onOpenAsSector,
  onLaunchStarGen,
  galaxyMode: galaxyModeProp,
  onChangeGalaxyMode,
  onGoHome,
  initialConfig,
  initialSelectedCoord,
  returnTransition,
  showUI = false,
}) => {
  // Galaxy configuration state initialized from persistent cache or initialConfig
  const [config, setConfig] = useState<GalaxyConfig>(() => {
    const active = universeCache.getActiveGalaxyConfig();
    return {
      ...active,
      ...(initialConfig || {}),
    };
  });

  // Drawer / Modal for advanced customization sliders
  const [showConfigModal, setShowConfigModal] = useState<boolean>(false);
  const [draftConfig, setDraftConfig] = useState<GalaxyConfig>(config);

  // Saved Galaxies Catalog Modal state
  const [showSavedGalaxiesModal, setShowSavedGalaxiesModal] = useState<boolean>(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const [saveCatalogVersion, setSaveCatalogVersion] = useState<number>(0);

  // Individual Sector Export / Import Modal state
  const [showSectorExportModal, setShowSectorExportModal] = useState<boolean>(false);
  const [exportSectorGridData, setExportSectorGridData] = useState<SectorHexGridData | null>(null);

  // Image Quantizer & Backdrop state
  const [showImageModal, setShowImageModal] = useState<boolean>(false);
  const [customGalaxyData, setCustomGalaxyData] = useState<GalaxyGridData | null>(null);
  const [bgImageUrl, setBgImageUrl] = useState<string | null>(null);
  const [bgImageOpacity, setBgImageOpacity] = useState<number>(0.35); // Opacity of imported photo or procedural blur
  const [sectorOpacity, setSectorOpacity] = useState<number>(0.85); // 0.0 to 1.0 (hex fill opacity multiplier)

  // Search input
  const [searchCoord, setSearchCoord] = useState<string>('');

  // Viewport visibility toggles (default false for maximum performance, true if empty morphology)
  const [showHexBoundaries, setShowHexBoundaries] = useState<boolean>(config.morphology === 'empty');
  const [showLabels, setShowLabels] = useState<boolean>(false);

  // Swappable 2D / 2.5D-3D Galaxy Renderer state
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('3d');
  const [cameraPreset, setCameraPreset] = useState<Galaxy3DCameraPreset>('oblique');
  const [presetNonce, setPresetNonce] = useState<number>(0);
  const [autoRotate3D, setAutoRotate3D] = useState<boolean>(false);
  const [showGasAndDust, setShowGasAndDust] = useState<boolean>(true);

  // Compact / 4X Game Mode state (controlled by App.tsx or local fallback)
  const [localGalaxyMode, setLocalGalaxyMode] = useState<'sectors' | 'compact'>('sectors');
  const galaxyMode = galaxyModeProp ?? localGalaxyMode;
  const setGalaxyMode = useCallback(
    (mode: 'sectors' | 'compact') => {
      if (onChangeGalaxyMode) onChangeGalaxyMode(mode);
      else setLocalGalaxyMode(mode);
    },
    [onChangeGalaxyMode]
  );

  const [compactGalaxy, setCompactGalaxy] = useState<CompactGalaxyResult | null>(null);
  const [isGeneratingCompact, setIsGeneratingCompact] = useState<boolean>(false);
  const [selectedCompactSystem, setSelectedCompactSystem] = useState<SectorHexSystem | null>(null);
  const [hoveredCompactSystem, setHoveredCompactSystem] = useState<SectorHexSystem | null>(null);
  const [showCompactHyperlanes, setShowCompactHyperlanes] = useState<boolean>(true);
  const [showCompactWormholes, setShowCompactWormholes] = useState<boolean>(true);
  const [showCompactHabitableRings, setShowCompactHabitableRings] = useState<boolean>(false);

  // Compact / Game Mode Alien Empire & Territory State (collision-free seed namespace)
  const compactEmpireSeed = useMemo(
    () => ((config.seed ^ 0x47414d45) >>> 0) || 1,
    [config.seed]
  );
  const compactEmpireKey = `${compactEmpireSeed}_${config.columns}x${config.rows}`;
  const loadedCompactEmpireKeyRef = useRef<string>(compactEmpireKey);
  const saveBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [compactEmpires, setCompactEmpires] = useState<SectorEmpire[]>(() => {
    const loaded = loadEmpiresForSector(compactEmpireSeed, config.columns, config.rows);
    return loaded.empires;
  });
  const [activeCompactEmpireId, setActiveCompactEmpireId] = useState<string | null>(() => {
    const loaded = loadEmpiresForSector(compactEmpireSeed, config.columns, config.rows);
    return loaded.activeEmpireId;
  });
  const [isSpawnCompactEmpireMode, setIsSpawnCompactEmpireMode] = useState<boolean>(false);
  const [isCompactEmpireModalOpen, setIsCompactEmpireModalOpen] = useState<boolean>(false);
  const [compactEmpireTargetSystem, setCompactEmpireTargetSystem] =
    useState<SectorHexSystem | null>(null);

  const showTransientNotice = useCallback((message: string, durationMs = 4500) => {
    if (saveBannerTimerRef.current) {
      clearTimeout(saveBannerTimerRef.current);
    }
    setSaveBanner(message);
    saveBannerTimerRef.current = setTimeout(() => {
      setSaveBanner(null);
      saveBannerTimerRef.current = null;
    }, durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (saveBannerTimerRef.current) {
        clearTimeout(saveBannerTimerRef.current);
      }
    };
  }, []);

  // Reload compact empires whenever galaxy seed, grid dimensions, or mode changes.
  // Automatically seeds procedural civilizations via Go `/api/sectors/generate-empires` on first visit.
  useEffect(() => {
    const loaded = loadEmpiresForSector(compactEmpireSeed, config.columns, config.rows);
    if (galaxyMode === 'compact' && !loaded.hasAutoSeeded) {
      if (isGeneratingCompact || !compactGalaxy || compactGalaxy.gridData.systems.length === 0) {
        return;
      }
      let cancelled = false;
      sectorsApi
        .generateEmpires({
          systems: compactGalaxy.gridData.systems,
          hyperlanes: compactGalaxy.gridData.hyperlanes,
          sectorSeed: compactEmpireSeed,
        })
        .then((generated) => {
          if (cancelled) return;
          const nextActiveId = generated[0]?.id ?? null;
          saveEmpiresForSector(
            compactEmpireSeed,
            generated,
            nextActiveId,
            config.columns,
            config.rows,
            true
          );
          setCompactEmpires(generated);
          setActiveCompactEmpireId(nextActiveId);
          setIsSpawnCompactEmpireMode(false);
          loadedCompactEmpireKeyRef.current = compactEmpireKey;
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }

    setCompactEmpires(loaded.empires);
    setActiveCompactEmpireId(loaded.activeEmpireId);
    setIsSpawnCompactEmpireMode(false);
    loadedCompactEmpireKeyRef.current = compactEmpireKey;
  }, [
    compactEmpireSeed,
    config.columns,
    config.rows,
    galaxyMode,
    compactGalaxy,
    isGeneratingCompact,
    compactEmpireKey,
  ]);

  // Persist compact empires only after the active key has finished loading (prevents seed-change clobber)
  useEffect(() => {
    if (loadedCompactEmpireKeyRef.current !== compactEmpireKey) return;
    saveEmpiresForSector(
      compactEmpireSeed,
      compactEmpires,
      activeCompactEmpireId,
      config.columns,
      config.rows
    );
  }, [
    compactEmpireKey,
    compactEmpireSeed,
    compactEmpires,
    activeCompactEmpireId,
    config.columns,
    config.rows,
  ]);

  // Exit Spawn Empire mode on Escape
  useEffect(() => {
    if (!isSpawnCompactEmpireMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSpawnCompactEmpireMode(false);
        setSaveBanner(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSpawnCompactEmpireMode]);

  const activeCompactEmpire = useMemo(() => {
    if (compactEmpires.length === 0) return null;
    return compactEmpires.find((e) => e.id === activeCompactEmpireId) || compactEmpires[0];
  }, [compactEmpires, activeCompactEmpireId]);

  const compactColonyMap = useMemo(
    () => buildSystemColonyMap(compactEmpires),
    [compactEmpires]
  );

  const compactEmpireMap = useMemo(() => {
    const map = new Map<string, SectorEmpire>();
    for (const emp of compactEmpires) {
      for (const sysId of emp.claimedSystemIds) {
        map.set(sysId, emp);
      }
    }
    for (const [sysId, info] of compactColonyMap.entries()) {
      if (!map.has(sysId)) {
        map.set(sysId, info.empire);
      }
    }
    return map;
  }, [compactEmpires, compactColonyMap]);

  const handleStartSpawnCompactEmpire = useCallback(() => {
    if (selectedCompactSystem && selectedCompactSystem.candidateHabitable) {
      setCompactEmpireTargetSystem(selectedCompactSystem);
      setIsCompactEmpireModalOpen(true);
      setIsSpawnCompactEmpireMode(false);
      setSaveBanner(null);
    } else {
      setIsSpawnCompactEmpireMode((prev) => {
        const next = !prev;
        if (next) {
          showTransientNotice(
            '👑 Click any habitable star system (marked with a green ring) to establish an alien empire.',
            6000
          );
        } else {
          setSaveBanner(null);
        }
        return next;
      });
    }
  }, [selectedCompactSystem, showTransientNotice]);

  const handleFoundCompactEmpire = useCallback(
    (newEmpire: SectorEmpire) => {
      setCompactEmpires((prev) => {
        const filtered = prev.map((emp) => ({
          ...emp,
          claimedSystemIds: emp.claimedSystemIds.filter((id) => id !== newEmpire.homeworldSystemId),
        }));
        return [...filtered, newEmpire];
      });
      setActiveCompactEmpireId(newEmpire.id);
      setIsSpawnCompactEmpireMode(false);
      showTransientNotice(
        `👑 Founded the ${newEmpire.name}! Hold Shift + Click other stars to expand territory.`
      );
    },
    [showTransientNotice]
  );

  const handleCompactClaimToggle = useCallback(
    (system: SectorHexSystem) => {
      if (!activeCompactEmpire) {
        showTransientNotice('⚠️ Spawn or select an active empire first to claim star systems.');
        return;
      }

      const currentOwner = compactEmpireMap.get(system.id);
      if (currentOwner && currentOwner.id === activeCompactEmpire.id) {
        if (system.id === activeCompactEmpire.homeworldSystemId) {
          showTransientNotice(
            `👑 Cannot unclaim ${activeCompactEmpire.name}'s capital homeworld!`
          );
          return;
        }
        setCompactEmpires((prev) =>
          prev.map((emp) =>
            emp.id === activeCompactEmpire.id
              ? {
                  ...emp,
                  claimedSystemIds: emp.claimedSystemIds.filter((id) => id !== system.id),
                }
              : emp
          )
        );
        showTransientNotice(`Unclaimed ${system.name} from ${activeCompactEmpire.name}.`);
      } else {
        setCompactEmpires((prev) =>
          prev.map((emp) => {
            if (emp.id === activeCompactEmpire.id) {
              return {
                ...emp,
                claimedSystemIds: Array.from(new Set([...emp.claimedSystemIds, system.id])),
              };
            }
            return {
              ...emp,
              claimedSystemIds: emp.claimedSystemIds.filter((id) => id !== system.id),
            };
          })
        );
        showTransientNotice(`🪐 Claimed ${system.name} for ${activeCompactEmpire.name}!`);
      }
    },
    [activeCompactEmpire, compactEmpireMap, showTransientNotice]
  );

  const handleSelectCompactSystem = useCallback(
    (system: SectorHexSystem, shiftKey: boolean) => {
      if (isSpawnCompactEmpireMode) {
        setSelectedCompactSystem(system);
        if (system.candidateHabitable) {
          setCompactEmpireTargetSystem(system);
          setIsCompactEmpireModalOpen(true);
          setIsSpawnCompactEmpireMode(false);
          setSaveBanner(null);
        } else {
          showTransientNotice(
            '⚠️ Cannot spawn empire here: System has no habitable worlds. Please choose a star with a green habitable ring.'
          );
        }
        return;
      }
      if (shiftKey) {
        handleCompactClaimToggle(system);
        setSelectedCompactSystem(system);
        return;
      }
      setSelectedCompactSystem(system);
    },
    [isSpawnCompactEmpireMode, handleCompactClaimToggle, showTransientNotice]
  );

  const handleDeleteCompactEmpire = useCallback(
    (empId: string) => {
      setCompactEmpires((prev) => prev.filter((e) => e.id !== empId));
      setActiveCompactEmpireId((prev) => (prev === empId ? null : prev));
      showTransientNotice('Empire disbanded.');
    },
    [showTransientNotice]
  );

  const handleClearCompactEmpires = useCallback(() => {
    if (window.confirm(`Disband and remove all ${compactEmpires.length} empires in this galaxy?`)) {
      setCompactEmpires([]);
      setActiveCompactEmpireId(null);
      saveEmpiresForSector(compactEmpireSeed, [], null, config.columns, config.rows, true);
      showTransientNotice('All empires in this galaxy disbanded.');
    }
  }, [compactEmpires.length, compactEmpireSeed, config.columns, config.rows, showTransientNotice]);

  const handleExportCompactEmpires = useCallback(() => {
    void downloadEmpiresBackup(
      compactEmpireSeed,
      universeCache.getActiveCloudGalaxyId()
    ).then((src) => {
      showTransientNotice(
        src === 'cloud'
          ? '💾 Downloaded cloud alien empires backup JSON.'
          : '💾 Downloaded session alien empires backup JSON.'
      );
    });
  }, [compactEmpireSeed, showTransientNotice]);

  const handleImportCompactEmpiresFile = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (event) => {
        const content = event.target?.result as string;
        if (content) {
          const ok = importEmpiresFromJSON(content);
          if (ok) {
            const loaded = loadEmpiresForSector(compactEmpireSeed, config.columns, config.rows);
            setCompactEmpires(loaded.empires);
            setActiveCompactEmpireId(loaded.activeEmpireId);
            try {
              const parsed = JSON.parse(content) as EmpireExportBackup;
              void empiresApi.importEmpires(parsed).catch(() => {});
            } catch {
              // Ignore cloud sync errors in guest mode
            }
            showTransientNotice('✅ Successfully restored empires from backup file!');
          } else {
            showTransientNotice('❌ Invalid empires JSON backup file.');
          }
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    },
    [compactEmpireSeed, config.columns, config.rows, showTransientNotice]
  );

  // Sync draft and persist active galaxy config when config changes
  useEffect(() => {
    setDraftConfig(config);
    universeCache.saveActiveGalaxyConfig(config);
  }, [config]);

  // Generate full 50x50 Galaxy Grid via Go `/api/galaxies/generate` or use custom quantized image data, hydrated with cached/placed sectors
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

  // Pure 2.5D/3D point-cloud buffers computed lazily only when 3D view is active
  const galaxy3DPointCloud = useMemo(
    () => (viewMode === '3d' ? generateGalaxy3DPointCloud(galaxyData) : null),
    [viewMode, galaxyData]
  );

  // Pre-index sectors by coordinate for O(1) lookup during hover, wheel zoom, and search
  const sectorByCoordMap = useMemo(() => {
    const map = new Map<string, GalaxySectorHex>();
    for (const s of galaxyData.sectors) {
      map.set(s.coord, s);
    }
    return map;
  }, [galaxyData.sectors]);

  // Precompute cached sector coordinates Set so we don't query universeCache 2,500 times per render frame
  const cachedSectorCoords = useMemo(() => {
    const set = new Set<string>();
    for (const s of galaxyData.sectors) {
      if (universeCache.isSectorCached(s.seed, s.coord)) {
        set.add(s.coord);
      }
    }
    return set;
  }, [galaxyData.sectors, saveCatalogVersion]);

  // Synthesize Compact / 4X Game Mode galaxy via Go `/api/galaxies/generate-compact` when active
  useEffect(() => {
    if (galaxyMode !== 'compact' || galaxyData.sectors.length === 0) return;
    let cancelled = false;
    setIsGeneratingCompact(true);
    setCompactGalaxy(null);
    galaxiesApi
      .generateCompactGalaxy({ galaxyData })
      .then((res) => {
        if (cancelled) return;
        const result: CompactGalaxyResult = {
          gridData: res.gridData,
          sceneData: generateSector3DSceneData(res.gridData),
        };
        setCompactGalaxy(result);
        setSelectedCompactSystem((prev) => {
          if (prev) {
            const match = result.gridData.systems.find((s) => s.coord === prev.coord);
            if (match) return match;
          }
          const core = result.gridData.systems.find((s) => s.id === 'COMPACT-2525-SMBH');
          return core || result.gridData.systems[0] || null;
        });
        setIsGeneratingCompact(false);
      })
      .catch(() => {
        if (!cancelled) setIsGeneratingCompact(false);
      });
    return () => {
      cancelled = true;
    };
  }, [galaxyMode, galaxyData]);

  const compactCachedSystemIds = useMemo(() => {
    const set = new Set<string>();
    if (!compactGalaxy) return set;
    for (const sys of compactGalaxy.gridData.systems) {
      if (universeCache.hasCachedSystem(sys.id)) set.add(sys.id);
    }
    return set;
  }, [compactGalaxy, saveCatalogVersion]);

  const compactTraitsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        hasWater: boolean;
        hasAmmonia: boolean;
        hasMulti: boolean;
        hasTerrestrial: boolean;
        isNonMs: boolean;
        biosphereDisplay: string;
      }
    >();
    if (!compactGalaxy) return map;
    for (const sys of compactGalaxy.gridData.systems) {
      const f = computeSystemFilterTraits(sys);
      map.set(sys.id, {
        ...f,
        biosphereDisplay: getBiosphereDisplay(sys),
      });
    }
    return map;
  }, [compactGalaxy]);

  const [compactLifeFilters, setCompactLifeFilters] = useState<Set<SectorFilterCategory>>(
    () => new Set()
  );
  const [compactLifeLogic, setCompactLifeLogic] = useState<LifeFilterLogic>('and');

  const toggleCompactLifeFilter = useCallback((id: SectorFilterCategory) => {
    if (id === 'all') {
      setCompactLifeFilters(new Set());
      return;
    }
    setCompactLifeFilters((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const compactMatchedSystemIds = useMemo(() => {
    if (!compactGalaxy || compactLifeFilters.size === 0) return null;
    const set = new Set<string>();
    for (const sys of compactGalaxy.gridData.systems) {
      if (
        checkSystemMatchesFilters(
          sys,
          compactLifeFilters,
          'all',
          '',
          '',
          compactTraitsMap.get(sys.id),
          compactLifeLogic
        )
      ) {
        set.add(sys.id);
      }
    }
    return set;
  }, [compactGalaxy, compactLifeFilters, compactLifeLogic, compactTraitsMap]);

  const compactMatchingCount = compactMatchedSystemIds
    ? compactMatchedSystemIds.size
    : (compactGalaxy?.gridData.systems.length ?? 0);

  const { wormholeTargetBySystemId, compactWormholeCount, compactStandardLaneCount } = useMemo(() => {
    const map = new Map<string, string>();
    if (!compactGalaxy) {
      return {
        wormholeTargetBySystemId: map,
        compactWormholeCount: 0,
        compactStandardLaneCount: 0,
      };
    }
    const byId = new Map<string, SectorHexSystem>();
    for (const s of compactGalaxy.gridData.systems) byId.set(s.id, s);
    const lists = new Map<string, string[]>();
    let whCount = 0;
    let laneCount = 0;
    const pushTarget = (fromId: string, toId: string) => {
      const tgt = byId.get(toId);
      if (!tgt) return;
      const label = `${tgt.name} (${tgt.coord})`;
      const arr = lists.get(fromId);
      if (arr) {
        if (!arr.includes(label)) arr.push(label);
      } else {
        lists.set(fromId, [label]);
      }
    };
    for (const lane of compactGalaxy.gridData.hyperlanes) {
      if (lane.isWormhole) {
        whCount++;
        pushTarget(lane.sourceId, lane.targetId);
        pushTarget(lane.targetId, lane.sourceId);
      } else {
        laneCount++;
      }
    }
    for (const [id, labels] of lists) {
      map.set(id, labels.join(', '));
    }
    return {
      wormholeTargetBySystemId: map,
      compactWormholeCount: whCount,
      compactStandardLaneCount: laneCount,
    };
  }, [compactGalaxy]);

  const buildCompactSectorPayload = useCallback((): SectorHexGridData | null => {
    if (!compactGalaxy) return null;
    const baseName = config.name || `Galaxy #${config.seed}`;
    const sectorConfig: SectorHexConfig = {
      ...compactGalaxy.gridData.config,
      seed: compactEmpireSeed,
      name: `${baseName} (Game Sector)`,
      coord: undefined,
    };
    return {
      ...compactGalaxy.gridData,
      config: sectorConfig,
    };
  }, [compactGalaxy, config.name, config.seed, compactEmpireSeed]);

  const cacheCompactAsSector = useCallback(
    (sectorGrid: SectorHexGridData) => {
      const secKey = universeCache.getSectorCacheKey(
        sectorGrid.config.seed,
        sectorGrid.config.coord
      );
      universeCache.cacheLoadedSector(secKey, sectorGrid);
      for (const sys of sectorGrid.systems) {
        if (sys.sysResult) universeCache.cacheLoadedSystem(sys.id, sys.sysResult);
      }
      saveEmpiresForSector(
        sectorGrid.config.seed,
        compactEmpires,
        activeCompactEmpireId,
        sectorGrid.config.columns,
        sectorGrid.config.rows
      );
      setSaveCatalogVersion((v) => v + 1);
    },
    [compactEmpires, activeCompactEmpireId]
  );

  const handleSaveCompactAsSector = useCallback(() => {
    const sectorGrid = buildCompactSectorPayload();
    if (!sectorGrid) return;
    cacheCompactAsSector(sectorGrid);
    setExportSectorGridData(sectorGrid);
    setShowSectorExportModal(true);
    showTransientNotice(
      `Cached Game Mode galaxy as Sector "${sectorGrid.config.name}" (${sectorGrid.systems.length} systems).`,
      4000
    );
  }, [buildCompactSectorPayload, cacheCompactAsSector, showTransientNotice]);

  const handleOpenCompactInSectorView = useCallback(() => {
    const sectorGrid = exportSectorGridData || buildCompactSectorPayload();
    if (!sectorGrid) return;
    cacheCompactAsSector(sectorGrid);
    setShowSectorExportModal(false);
    onOpenAsSector?.(sectorGrid.config);
  }, [exportSectorGridData, buildCompactSectorPayload, cacheCompactAsSector, onOpenAsSector]);

  const handleLaunchCompactStarGen = useCallback(
    (system: SectorHexSystem) => {
      if (!onLaunchStarGen) return;
      const cached = universeCache.getCachedSystem(system.id);
      const ownerEmpire = compactEmpireMap.get(system.id);
      const baseParams: StarGenParams = cached?.params || {
        sysMass: system.mass,
        age: system.age,
        feh: system.metallicity,
        id: system.id,
        name: system.name,
        forcedMult: 'auto',
      };
      const params: StarGenParams = {
        ...baseParams,
        sectorSeed: compactEmpireSeed,
        sectorColumns: config.columns,
        sectorRows: config.rows,
        empireId: ownerEmpire?.id,
      };
      onLaunchStarGen(params, system.coord);
    },
    [onLaunchStarGen, compactEmpireMap, compactEmpireSeed, config.columns, config.rows]
  );

  // Transition and Interaction state
  const [hoveredSector, setHoveredSector] = useState<GalaxySectorHex | null>(null);
  const [isEnteringSector, setIsEnteringSector] = useState<boolean>(false);
  const [transitionSector, setTransitionSector] = useState<GalaxySectorHex | null>(null);
  const [isReturningFromSector, setIsReturningFromSector] = useState<boolean>(false);
  const transitionTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Cleanup any pending transition timers on unmount
  useEffect(() => {
    return () => {
      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current);
      }
    };
  }, []);

  // Selected Sector
  const [selectedSector, setSelectedSector] = useState<GalaxySectorHex | null>(() => {
    if (initialSelectedCoord) {
      const match = sectorByCoordMap.get(initialSelectedCoord);
      if (match) return match;
    }
    // Default to central core or first active sector
    const coreSector = sectorByCoordMap.get('2525');
    return coreSector || galaxyData.sectors[0] || null;
  });

  // Keep selected sector valid on regeneration & prefetch sector drill-down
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
    const core = sectorByCoordMap.get('2525');
    setSelectedSector(core || galaxyData.sectors[0] || null);
  }, [galaxyData, sectorByCoordMap, initialSelectedCoord]);

  useEffect(() => {
    const target = hoveredSector || selectedSector;
    if (!target || galaxyMode !== 'sectors') return;
    void sectorsApi.prefetchSector({
      seed: target.seed,
      name: target.name,
      coord: target.coord,
      columns: 50,
      rows: 50,
      density: target.density,
      meanAge: target.meanAge,
      ageRange: target.ageRange,
      ageDistribution: target.ageDistribution,
      metallicityMean: target.metallicityMean,
      hasNebula: target.hasNebula,
      galaxyColorHex: target.colorHex,
      galaxyOpacity: target.opacity,
    });
  }, [hoveredSector, selectedSector, galaxyMode]);

  useEffect(() => {
    const target = hoveredCompactSystem || selectedCompactSystem;
    if (!target || galaxyMode !== 'compact') return;
    void stargenApi.prefetchSystem({
      sysMass: target.mass,
      age: target.age,
      feh: target.metallicity,
      forcedMult: 'auto',
      id: target.id,
      name: target.name,
    });
  }, [hoveredCompactSystem, selectedCompactSystem, galaxyMode]);

  // Custom Sector Names map (in-memory + cloud sector rename sync)
  const [customSectorNames, setCustomSectorNames] = useState<Record<string, string>>(() =>
    universeCache.getSectorNamesForSeed(config.seed)
  );

  useEffect(() => {
    setCustomSectorNames(universeCache.getSectorNamesForSeed(config.seed));
  }, [config.seed]);

  // Realtime SSE subscription & presence heartbeat when a cloud galaxy is active
  const activeCloudGalaxyId = universeCache.getActiveCloudGalaxyId();
  useEffect(() => {
    if (!activeCloudGalaxyId) return;
    const rt = createGalaxyRealtimeClient(activeCloudGalaxyId, {
      view: galaxyMode === 'compact' ? 'galaxy-compact' : 'galaxy',
      coord: selectedSector?.coord,
    });
    rt.on('sector.renamed', (msg) => {
      const p = msg.payload as { coord?: string; customName?: string } | undefined;
      if (p?.coord && p?.customName) {
        universeCache.setSectorNameForSeed(config.seed, p.coord, p.customName);
        setCustomSectorNames(universeCache.getSectorNamesForSeed(config.seed));
      }
    });
    rt.on('galaxy.updated', () => {
      void universeCache.syncGalaxiesFromCloud();
    });
    rt.connect();
    return () => {
      rt.close();
    };
  }, [activeCloudGalaxyId, config.seed, galaxyMode]);

  const [isEditingSectorName, setIsEditingSectorName] = useState<boolean>(false);
  const [sectorNameDraft, setSectorNameDraft] = useState<string>('');

  useEffect(() => {
    if (selectedSector) {
      setSectorNameDraft(customSectorNames[selectedSector.coord] || selectedSector.name);
      setIsEditingSectorName(false);
    }
  }, [selectedSector?.coord, customSectorNames]);

  const handleSaveSectorName = () => {
    if (!selectedSector) return;
    const trimmed = sectorNameDraft.trim();
    const finalName = trimmed || selectedSector.name;
    universeCache.setSectorNameForSeed(config.seed, selectedSector.coord, finalName);
    setCustomSectorNames(universeCache.getSectorNamesForSeed(config.seed));
    if (activeCloudGalaxyId) {
      void sectorsApi
        .getGalaxySectorByCoord(activeCloudGalaxyId, selectedSector.coord)
        .then((bundle) => sectorsApi.renameSector(bundle.sector.id, finalName))
        .catch(() => {});
    }
    setIsEditingSectorName(false);
  };

  // ============================================================================
  // HEX GEOMETRY (Pointy-topped)
  // ============================================================================
  const hexRadius = 26; // Radius in px for galaxy overview
  const hexWidth = Math.sqrt(3) * hexRadius; // ~45.03 px
  const hexHeight = 2 * hexRadius; // 52 px
  const colSpacing = hexWidth;
  const rowSpacing = 1.5 * hexRadius; // 39 px

  // Calculate pixel center for (col, row)
  const getHexCenter = useCallback(
    (col: number, row: number) => {
      const xOffset = row % 2 === 1 ? hexWidth * 0.5 : 0;
      const cx = (col - 1) * colSpacing + hexRadius + xOffset + 40;
      const cy = (row - 1) * rowSpacing + hexRadius + 40;
      return { cx, cy };
    },
    [colSpacing, rowSpacing, hexRadius, hexWidth]
  );

  // Polygon points string for pointy-topped hexagon
  const hexPoints = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 180) * (60 * i - 30);
      const x = hexRadius * Math.cos(angle);
      const y = hexRadius * Math.sin(angle);
      pts.push(`${x.toFixed(2)},${y.toFixed(2)}`);
    }
    return pts.join(' ');
  }, [hexRadius]);

  // Pregenerated 50x50 hex grid overlay image URL (high-performance GPU texture overlay)
  const hexGridOverlayUrl = useMemo(() => {
    return getHexGridOverlayUrl({
      columns: config.columns,
      rows: config.rows,
      hexRadius,
      padding: 40,
    });
  }, [config.columns, config.rows, hexRadius]);

  // Procedural blurred galaxy background generated from hexes when no custom photo is imported
  const [proceduralBgUrl, setProceduralBgUrl] = useState<string | null>(null);

  useEffect(() => {
    if (bgImageUrl) {
      setProceduralBgUrl(null);
      return;
    }
    const url = generateBlurredGalaxyBackground(
      galaxyData.sectors,
      config.columns,
      config.rows,
      colSpacing,
      rowSpacing,
      hexRadius,
      hexWidth,
      30
    );
    setProceduralBgUrl(url);
  }, [galaxyData, bgImageUrl, config.columns, config.rows, colSpacing, rowSpacing, hexRadius, hexWidth]);

  // Active background URL: imported photo takes precedence, otherwise procedural blur is used
  const activeBgUrl = bgImageUrl || proceduralBgUrl;

  // Total grid dimensions
  const gridBoundingSize = useMemo(() => {
    const totalW = config.columns * colSpacing + hexWidth + 80;
    const totalH = config.rows * rowSpacing + hexHeight + 80;
    return { width: Math.max(900, totalW), height: Math.max(700, totalH) };
  }, [config.columns, config.rows, colSpacing, rowSpacing, hexWidth, hexHeight]);

  // Viewport container size
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 1200,
    height: 800,
  });

  useEffect(() => {
    if (!containerRef.current) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerSize({
          width: Math.max(300, entry.contentRect.width),
          height: Math.max(300, entry.contentRect.height),
        });
      }
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  // Pan & Zoom state combined atomically
  const [{ zoom, pan }, setCamera] = useState<{ zoom: number; pan: { x: number; y: number } }>({
    zoom: 0.48,
    pan: { x: 0, y: 0 },
  });

  const setZoom = useCallback((updater: number | ((prevZoom: number) => number)) => {
    setCamera((prev) => ({
      ...prev,
      zoom: typeof updater === 'function' ? updater(prev.zoom) : updater,
    }));
  }, []);

  const setPan = useCallback(
    (updater: { x: number; y: number } | ((prevPan: { x: number; y: number }) => { x: number; y: number })) => {
      setCamera((prev) => ({
        ...prev,
        pan: typeof updater === 'function' ? updater(prev.pan) : updater,
      }));
    },
    []
  );

  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const panStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Auto-fit galaxy to screen
  const handleFitGalaxy = useCallback(() => {
    if (!containerRef.current) return;
    const { clientWidth, clientHeight } = containerRef.current;
    const scaleX = (clientWidth - 80) / gridBoundingSize.width;
    const scaleY = (clientHeight - 80) / gridBoundingSize.height;
    const fitScale = Math.max(0.12, Math.min(1.2, Math.min(scaleX, scaleY)));
    setZoom(fitScale);
    setPan({
      x: (clientWidth - gridBoundingSize.width * fitScale) / 2,
      y: (clientHeight - gridBoundingSize.height * fitScale) / 2,
    });
  }, [gridBoundingSize]);

  // Initial fit or sector return animation on mount
  useEffect(() => {
    if (returnTransition && initialSelectedCoord) {
      const match = sectorByCoordMap.get(initialSelectedCoord);
      if (match && containerRef.current) {
        setSelectedSector(match);
        const { clientWidth, clientHeight } = containerRef.current;
        const { cx, cy } = getHexCenter(match.col, match.row);
        setIsReturningFromSector(true);
        const startZoom = 1.35;
        setZoom(startZoom);
        setPan({
          x: clientWidth / 2 - cx * startZoom,
          y: clientHeight / 2 - cy * startZoom,
        });

        const timer1 = setTimeout(() => {
          const finalZoom = 0.58;
          setZoom(finalZoom);
          setPan({
            x: clientWidth / 2 - cx * finalZoom,
            y: clientHeight / 2 - cy * finalZoom,
          });
        }, 40);

        const timer2 = setTimeout(() => {
          setIsReturningFromSector(false);
        }, 500);

        return () => {
          clearTimeout(timer1);
          clearTimeout(timer2);
        };
      }
    } else {
      handleFitGalaxy();
    }
  }, [returnTransition, initialSelectedCoord, sectorByCoordMap, getHexCenter, handleFitGalaxy]);

  // Find sector near SVG world coordinates (for wheel zoom trigger)
  const findSectorNearWorldPos = useCallback(
    (worldX: number, worldY: number): GalaxySectorHex | null => {
      const approxRow = Math.round((worldY - 40 - hexRadius) / rowSpacing) + 1;
      let closest: GalaxySectorHex | null = null;
      let minDistSq = Infinity;
      for (let r = Math.max(1, approxRow - 2); r <= Math.min(config.rows, approxRow + 2); r++) {
        const xOffset = r % 2 === 1 ? hexWidth * 0.5 : 0;
        const approxCol = Math.round((worldX - 40 - hexRadius - xOffset) / colSpacing) + 1;
        for (let c = Math.max(1, approxCol - 2); c <= Math.min(config.columns, approxCol + 2); c++) {
          const { cx, cy } = getHexCenter(c, r);
          const dSq = (worldX - cx) ** 2 + (worldY - cy) ** 2;
          if (dSq < minDistSq) {
            minDistSq = dSq;
            const coordKey = `${String(c).padStart(2, '0')}${String(r).padStart(2, '0')}`;
            const match = sectorByCoordMap.get(coordKey);
            if (match) closest = match;
          }
        }
      }
      return closest;
    },
    [config.rows, config.columns, hexRadius, rowSpacing, hexWidth, colSpacing, getHexCenter, sectorByCoordMap]
  );

  // Cinematic transition into 50x50 Sector Map
  const handleTriggerEnterSector = useCallback(
    (sector: GalaxySectorHex) => {
      if (isEnteringSector) return;

      const customName = customSectorNames[sector.coord] || sector.name;
      const sectorPayload = { ...sector, name: customName };

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (prefersReducedMotion) {
        onSelectSector(sectorPayload);
        return;
      }

      setIsEnteringSector(true);
      setTransitionSector(sectorPayload);
      setSelectedSector(sectorPayload);

      if (containerRef.current) {
        const { clientWidth, clientHeight } = containerRef.current;
        const { cx, cy } = getHexCenter(sector.col, sector.row);
        const targetZoom = 3.6;
        setZoom(targetZoom);
        setPan({
          x: clientWidth / 2 - cx * targetZoom,
          y: clientHeight / 2 - cy * targetZoom,
        });
      }

      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current);
      }

      transitionTimerRef.current = setTimeout(() => {
        onSelectSector(sectorPayload);
      }, 450);
    },
    [isEnteringSector, getHexCenter, onSelectSector, customSectorNames]
  );

  // Save current galaxy with all seeds, explored sectors, and generated star systems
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
        setSaveBanner(
          `💾 Saved "${saved.name}" (Seed #${saved.seed}) with ${secCount} cached sectors & ${sysCount} systems!`
        );
        setTimeout(() => setSaveBanner(null), 4500);
      });
  }, [config, galaxyData]);

  // Keyboard navigation & Shortcuts: Page Down (Sector), Page Up, Ctrl+S / Cmd+S (Save Galaxy)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isSave = (e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S');
      const isNav = e.key === 'PageDown' || e.code === 'PageDown' || e.key === 'PageUp' || e.code === 'PageUp';

      if (!isSave && !isNav) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (isSave) {
        e.preventDefault();
        e.stopPropagation();
        handleSaveCurrentGalaxy();
        return;
      }

      if (showConfigModal || showSavedGalaxiesModal || showImageModal) return;

      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'PageDown' || e.code === 'PageDown') {
        const candidate =
          hoveredSector ||
          selectedSector ||
          galaxyData.sectors.find((s) => s.col === 25 && s.row === 25) ||
          galaxyData.sectors[0];

        if (candidate) {
          handleTriggerEnterSector(candidate);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    showConfigModal,
    showSavedGalaxiesModal,
    showImageModal,
    hoveredSector,
    selectedSector,
    galaxyData.sectors,
    handleTriggerEnterSector,
    handleSaveCurrentGalaxy,
  ]);

  // Pan handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || isEnteringSector) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    panStartRef.current = { ...pan };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || isEnteringSector) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPan({
      x: panStartRef.current.x + dx,
      y: panStartRef.current.y + dy,
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  // Zoom towards a specific screen coordinate (cursor or center)
  const zoomAtScreenPoint = useCallback(
    (screenX: number, screenY: number, factor: number) => {
      setCamera((prev) => {
        const newZoom = Math.max(0.08, Math.min(2.5, prev.zoom * factor));
        if (newZoom === prev.zoom) return prev;

        const worldX = (screenX - prev.pan.x) / prev.zoom;
        const worldY = (screenY - prev.pan.y) / prev.zoom;
        return {
          zoom: newZoom,
          pan: {
            x: screenX - worldX * newZoom,
            y: screenY - worldY * newZoom,
          },
        };
      });
    },
    []
  );

  // Zoom handlers with automatic sector entry beyond zoom threshold
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    if (isEnteringSector) return;

    // Zooming in past threshold triggers transition into sector
    if (e.deltaY < 0 && zoom >= 2.05) {
      let candidate = hoveredSector;
      if (!candidate && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;
        const worldX = (mouseX - pan.x) / zoom;
        const worldY = (mouseY - pan.y) / zoom;
        candidate = findSectorNearWorldPos(worldX, worldY);
      }
      if (!candidate) {
        candidate =
          selectedSector ||
          galaxyData.sectors.find((s) => s.col === 25 && s.row === 25) ||
          galaxyData.sectors[0];
      }
      if (candidate) {
        handleTriggerEnterSector(candidate);
        return;
      }
    }

    const zoomFactor = e.deltaY < 0 ? 1.15 : 0.87;
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      zoomAtScreenPoint(mouseX, mouseY, zoomFactor);
    } else {
      setZoom((prev) => Math.max(0.08, Math.min(2.5, prev * zoomFactor)));
    }
  };

  // Frustum Culling: Only render visible sectors within viewport + 2 buffer sectors
  const visibleSectors = useMemo(() => {
    if (isEnteringSector && transitionSector) {
      const minCol = Math.max(1, transitionSector.col - 4);
      const maxCol = Math.min(config.columns, transitionSector.col + 4);
      const minRow = Math.max(1, transitionSector.row - 4);
      const maxRow = Math.min(config.rows, transitionSector.row + 4);
      return galaxyData.sectors.filter(
        (s) =>
          s.col >= minCol &&
          s.col <= maxCol &&
          s.row >= minRow &&
          s.row <= maxRow
      );
    }

    const minX = -pan.x / zoom;
    const maxX = (containerSize.width - pan.x) / zoom;
    const minY = -pan.y / zoom;
    const maxY = (containerSize.height - pan.y) / zoom;

    const minCol = Math.max(1, Math.floor((minX - 40) / colSpacing) - 2);
    const maxCol = Math.min(config.columns, Math.ceil((maxX - 40) / colSpacing) + 2);
    const minRow = Math.max(1, Math.floor((minY - 40) / rowSpacing) - 2);
    const maxRow = Math.min(config.rows, Math.ceil((maxY - 40) / rowSpacing) + 2);

    const culled: GalaxySectorHex[] = [];
    for (const sector of galaxyData.sectors) {
      if (
        sector.col >= minCol &&
        sector.col <= maxCol &&
        sector.row >= minRow &&
        sector.row <= maxRow
      ) {
        culled.push(sector);
      }
    }
    return culled;
  }, [
    isEnteringSector,
    transitionSector,
    galaxyData.sectors,
    config.columns,
    config.rows,
    pan.x,
    pan.y,
    zoom,
    containerSize,
    colSpacing,
    rowSpacing,
  ]);

  // Jump to coordinate (or star name in Compact / Game Mode)
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = searchCoord.trim();
    if (!raw) return;

    if (galaxyMode === 'compact' && compactGalaxy) {
      const lower = raw.toLowerCase();
      const padded = /^\d+$/.test(raw) ? raw.padStart(4, '0') : '';
      const sysMatch = compactGalaxy.gridData.systems.find(
        (s) => (padded && s.coord === padded) || s.name.toLowerCase().includes(lower)
      );
      if (sysMatch) {
        setSelectedCompactSystem(sysMatch);
        if (containerRef.current) {
          const { clientWidth, clientHeight } = containerRef.current;
          setPan({
            x: clientWidth / 2 - sysMatch.x * zoom,
            y: clientHeight / 2 - sysMatch.y * zoom,
          });
        }
      }
      return;
    }

    const clean = raw.padStart(4, '0');
    const match = galaxyData.sectors.find((s) => s.coord === clean);
    if (match) {
      setSelectedSector(match);
      const { cx, cy } = getHexCenter(match.col, match.row);
      if (containerRef.current) {
        const { clientWidth, clientHeight } = containerRef.current;
        setPan({
          x: clientWidth / 2 - cx * zoom,
          y: clientHeight / 2 - cy * zoom,
        });
      }
    }
  };

  // Loading overlay state when generating/rerolling galaxy
  const [isGeneratingGalaxy, setIsGeneratingGalaxy] = useState<boolean>(false);

  // Roll new galaxy
  const handleRollGalaxy = async () => {
    setIsGeneratingGalaxy(true);
    await yieldToMainThread();
    setCustomGalaxyData(null);
    setBgImageUrl(null);
    universeCache.clearSectorCache();
    universeCache.clearSystemCache();
    const newSeed = Math.floor(Math.random() * 90000) + 1000;
    setConfig((prev) => ({
      ...prev,
      seed: newSeed,
    }));
    await yieldToMainThread();
    setIsGeneratingGalaxy(false);
  };

  // Switch morphology
  const handleMorphologyChange = async (morph: GalaxyMorphology) => {
    setIsGeneratingGalaxy(true);
    await yieldToMainThread();
    setCustomGalaxyData(null);
    setBgImageUrl(null);
    universeCache.clearSectorCache();
    universeCache.clearSystemCache();
    if (morph === 'empty') {
      setShowHexBoundaries(true);
    }
    setConfig((prev) => ({
      ...prev,
      morphology: morph,
    }));
    await yieldToMainThread();
    setIsGeneratingGalaxy(false);
  };

  // Apply custom quantized galaxy from uploaded / procedural image
  const handleApplyQuantizedGalaxy = (data: GalaxyGridData, imageUrl?: string) => {
    setCustomGalaxyData(data);
    if (imageUrl) {
      setBgImageUrl(imageUrl);
    }
    const core = data.sectors.find((s) => s.col === 25 && s.row === 25);
    if (core) {
      setSelectedSector(core);
    }
  };

  // Reset from quantized image back to procedural generation
  const handleResetToProcedural = () => {
    setCustomGalaxyData(null);
    setBgImageUrl(null);
  };

  // Load saved galaxy from catalog and rehydrate cached sectors & systems
  const handleLoadSavedGalaxy = (saved: SavedGalaxy) => {
    universeCache.loadGalaxy(saved);
    setConfig(saved.config);
    setCustomGalaxyData(null);
    setBgImageUrl(null);
    setShowSavedGalaxiesModal(false);
    const secCount =
      saved.cachedSectorCount ??
      (saved.cachedSectors ? Object.keys(saved.cachedSectors).length : 0);
    const sysCount =
      saved.cachedSystemCount ??
      (saved.cachedSystems ? Object.keys(saved.cachedSystems).length : 0);
    setSaveBanner(
      `Loaded "${saved.name}" (Seed #${saved.seed}) with ${secCount} cached sectors & ${sysCount} systems.`
    );
    setTimeout(() => setSaveBanner(null), 4000);
  };

  // Apply custom sliders
  const handleApplySliders = async () => {
    setShowConfigModal(false);
    setIsGeneratingGalaxy(true);
    await yieldToMainThread();
    if (draftConfig.seed !== config.seed || draftConfig.morphology !== config.morphology) {
      universeCache.clearSectorCache();
      universeCache.clearSystemCache();
    }
    if (draftConfig.morphology === 'empty') {
      setShowHexBoundaries(true);
    }
    setConfig({ ...draftConfig });
    await yieldToMainThread();
    setIsGeneratingGalaxy(false);
  };

  // Quick generate & place sector in galaxy from Inspector (uses 0ms lightweight descriptor instead of synthesizing all 50x50 star systems upfront)
  const handleQuickGenerateSector = useCallback(
    (
      sector: GalaxySectorHex,
      opts: {
        density: number;
        meanAge: number;
        metallicityMean: number;
        hasNebula: boolean;
        name?: string;
      }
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
      if (opts.name) {
        setCustomSectorNames((prev) => ({ ...prev, [sector.coord]: opts.name! }));
      }
      setSaveCatalogVersion((v) => v + 1);
      const estStars =
        opts.density <= 1.0
          ? Math.round(2500 * opts.density)
          : Math.round(2500 * (1.0 + (opts.density - 1.0) * 1.4));
      setSaveBanner(
        `✨ Populated "${finalName}" (~${estStars} systems, ${Math.round(opts.density * 100)}% density) in Sector ${sector.coord}!`
      );
      setTimeout(() => setSaveBanner(null), 4500);
    },
    []
  );

  // Clear sector to an empty sector (0 systems, 0ms instant descriptor)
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
    setCustomSectorNames((prev) => ({
      ...prev,
      [sector.coord]: `Sector ${sector.coord} (Empty)`,
    }));
    setSaveCatalogVersion((v) => v + 1);
    setSaveBanner(`🧹 Cleared Sector ${sector.coord} to an empty sector (0 systems).`);
    setTimeout(() => setSaveBanner(null), 4500);
  }, []);

  return (
    <div className="w-full h-full flex flex-col bg-[#030611] text-slate-100 overflow-hidden font-sans select-none relative">
      {isGeneratingGalaxy && (
        <GenerationLoadingOverlay
          title={`Synthesizing ${config.name || `Galaxy Seed #${config.seed}`}`}
          subtitle={`${config.columns}×${config.rows} Sector Grid (2,500 Sectors) • ${config.morphology.toUpperCase()} Morphology`}
          detail="Computing galactic spiral density waves, radial metallicity gradients, and H-II star-forming nebulae..."
          accentColor="#818cf8"
        />
      )}
      {isGeneratingCompact && (
        <GenerationLoadingOverlay
          title={`Populating Compact Galaxy (${config.name || `Seed #${config.seed}`})`}
          subtitle="Game Mode • Spawning individual star systems where density = spawn probability"
          detail="Generating stellar hierarchies, planetary systems, and galactic hyperlane network..."
          accentColor="#f59e0b"
        />
      )}
      {/* Toast Save Confirmation Notification */}
      {saveBanner && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-slate-950/95 border border-emerald-500/80 text-emerald-200 text-xs font-mono font-bold shadow-2xl flex items-center gap-2 animate-in fade-in slide-in-from-top-3 duration-200 backdrop-blur-md">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>{saveBanner}</span>
        </div>
      )}

      {/* ============================================================================ */}
      {/* TOP COMMAND BAR                                                              */}
      {/* ============================================================================ */}
      <GalaxyTopToolbar
        showUI={showUI}
        onGoHome={onGoHome}
        config={config}
        galaxyData={galaxyData}
        customGalaxyData={customGalaxyData}
        searchCoord={searchCoord}
        setSearchCoord={setSearchCoord}
        handleSearchSubmit={handleSearchSubmit}
        handleMorphologyChange={handleMorphologyChange}
        handleSaveCurrentGalaxy={handleSaveCurrentGalaxy}
        setShowSavedGalaxiesModal={setShowSavedGalaxiesModal}
        setShowImageModal={setShowImageModal}
        handleResetToProcedural={handleResetToProcedural}
        setShowConfigModal={setShowConfigModal}
        handleRollGalaxy={handleRollGalaxy}
        viewMode={viewMode}
        setViewMode={setViewMode}
        galaxyMode={galaxyMode}
        setGalaxyMode={setGalaxyMode}
        isSpawnEmpireMode={isSpawnCompactEmpireMode}
        onStartSpawnEmpire={handleStartSpawnCompactEmpire}
        onSaveCompactAsSector={compactGalaxy ? handleSaveCompactAsSector : undefined}
        compactStats={
          compactGalaxy
            ? {
                systemCount: compactGalaxy.gridData.systems.length,
                hyperlaneCount: compactGalaxy.gridData.hyperlanes.length,
                habitableCount: compactGalaxy.gridData.stats.habitableCount,
              }
            : null
        }
      />

      {/* ============================================================================ */}
      {/* MAIN VIEWPORT: 50x50 HEX GALAXY MAP + SECTOR INSPECTOR                       */}
      {/* ============================================================================ */}
      <div className="flex-1 flex flex-row min-h-0 relative overflow-hidden">
        {/* Viewport Canvas Container */}
        <div
          ref={containerRef}
          onMouseDown={viewMode === '2d' ? handleMouseDown : undefined}
          onMouseMove={viewMode === '2d' ? handleMouseMove : undefined}
          onMouseUp={viewMode === '2d' ? handleMouseUp : undefined}
          onMouseLeave={viewMode === '2d' ? handleMouseUp : undefined}
          onWheel={viewMode === '2d' ? handleWheel : undefined}
          className={`flex-1 h-full relative overflow-hidden ${
            viewMode === '2d' ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'
          } bg-[#02040b]`}
        >
          {galaxyMode === 'compact' && viewMode === '3d' && compactGalaxy ? (
            <SectorScene3D
              gridData={compactGalaxy.gridData}
              sceneData={compactGalaxy.sceneData}
              selectedSystem={selectedCompactSystem}
              hoveredSystem={hoveredCompactSystem}
              empireMap={compactEmpireMap}
              colonyMap={compactColonyMap}
              matchedSystemIds={compactMatchedSystemIds}
              cachedSystemIds={compactCachedSystemIds}
              showHyperlanes={showCompactHyperlanes}
              showWormholes={showCompactWormholes}
              showHexBoundaries={showHexBoundaries}
              showNebulae={showGasAndDust}
              showHabitableRings={showCompactHabitableRings || isSpawnCompactEmpireMode}
              showOuterHexBorder={false}
              gasOpacity={Math.max(0, Math.min(0.22, bgImageOpacity * 0.14))}
              dustOpacity={Math.max(0.04, Math.min(0.28, bgImageOpacity * 0.24))}
              autoRotate={autoRotate3D}
              cameraPreset={cameraPreset}
              presetNonce={presetNonce}
              onHoverSystem={setHoveredCompactSystem}
              onSelectSystem={handleSelectCompactSystem}
              onEnterSystem={handleLaunchCompactStarGen}
            />
          ) : viewMode === '3d' && galaxy3DPointCloud ? (
            <GalaxyScene3D
              galaxyData={galaxyData}
              pointCloud={galaxy3DPointCloud}
              sectorByCoordMap={sectorByCoordMap}
              selectedSector={selectedSector}
              hoveredSector={hoveredSector}
              showHexBoundaries={showHexBoundaries}
              showGasAndDust={showGasAndDust}
              sectorOpacity={sectorOpacity}
              glowOpacity={bgImageOpacity}
              autoRotate={autoRotate3D}
              cameraPreset={cameraPreset}
              presetNonce={presetNonce}
              onHoverSector={setHoveredSector}
              onSelectSector={(sector) => setSelectedSector(sector)}
              onEnterSector={(sector) => handleTriggerEnterSector(sector)}
            />
          ) : (
            <>
          {/* Subtle Deep Space Star Dust Background */}
          <div
            className="absolute inset-0 pointer-events-none opacity-40"
            style={{
              backgroundImage:
                'radial-gradient(1px 1px at 20px 30px, #ffffff, rgba(0,0,0,0)), radial-gradient(1px 1px at 40px 70px, rgba(255,255,255,0.7), rgba(0,0,0,0)), radial-gradient(1.5px 1.5px at 150px 180px, #38bdf8, rgba(0,0,0,0)), radial-gradient(2px 2px at 240px 320px, #f43f5e, rgba(0,0,0,0))',
              backgroundSize: '350px 350px',
            }}
          />

          {/* Central Galactic Core Glow */}
          <div
            className="absolute pointer-events-none rounded-full blur-3xl opacity-30"
            style={{
              left: `${pan.x + (gridBoundingSize.width / 2) * zoom - 200}px`,
              top: `${pan.y + (gridBoundingSize.height / 2) * zoom - 200}px`,
              width: '400px',
              height: '400px',
              background: 'radial-gradient(circle, rgba(245, 158, 11, 0.45) 0%, rgba(239, 68, 68, 0.25) 45%, rgba(59, 130, 246, 0.15) 75%, transparent 100%)',
              transform: `scale(${zoom})`,
              transformOrigin: 'center center',
            }}
          />

          {/* Main SVG Hex Grid Viewport */}
          <svg
            className="w-full h-full absolute inset-0"
            style={{ touchAction: 'none' }}
            onMouseLeave={() => setHoveredSector(null)}
          >
            <defs>
              <filter id="galaxyGlow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="3.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <filter id="fuzzyBorder" x="-35%" y="-35%" width="170%" height="170%">
                <feGaussianBlur in="SourceGraphic" stdDeviation="1.8" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" opacity="0.30" />
                </feMerge>
              </filter>
              <filter id="giantStarGlow" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="1.2" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>

              {/* Hardware-Accelerated Radial Gradients for Purple-Red Emission Nebula Gas Clouds (Zero SVG Filter Overhead) */}
              <radialGradient id="galaxyNebulaGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.88" />
                <stop offset="35%" stopColor="#e11d48" stopOpacity="0.70" />
                <stop offset="70%" stopColor="#c026d3" stopOpacity="0.40" />
                <stop offset="100%" stopColor="#9333ea" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="galaxyNebulaLobeA" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#fb7185" stopOpacity="0.80" />
                <stop offset="55%" stopColor="#e11d48" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#e11d48" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="galaxyNebulaLobeB" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#e879f9" stopOpacity="0.75" />
                <stop offset="55%" stopColor="#c026d3" stopOpacity="0.42" />
                <stop offset="100%" stopColor="#9333ea" stopOpacity="0" />
              </radialGradient>
            </defs>

            <g
              transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}
              style={{
                transformOrigin: '0 0',
                transition:
                  isEnteringSector || isReturningFromSector
                    ? 'transform 450ms cubic-bezier(0.2, 0.8, 0.2, 1)'
                    : 'none',
              }}
            >
              {/* Quantized Photo or Procedurally Blurred Galaxy Backdrop */}
              {activeBgUrl && (
                <image
                  href={activeBgUrl}
                  x={40}
                  y={40}
                  width={config.columns * colSpacing + hexWidth}
                  height={config.rows * rowSpacing + hexHeight}
                  opacity={bgImageOpacity}
                  preserveAspectRatio="none"
                  style={{ pointerEvents: 'none' }}
                />
              )}

              {/* Compact / 4X Game Mode 2D Star & Hyperlane Layer */}
              {galaxyMode === 'compact' && compactGalaxy ? (
                <>
                  {showCompactHyperlanes &&
                    compactGalaxy.gridData.hyperlanes
                      .filter((lane) => !lane.isWormhole)
                      .map((lane) => {
                        const isSel =
                          selectedCompactSystem &&
                          (lane.sourceId === selectedCompactSystem.id ||
                            lane.targetId === selectedCompactSystem.id);
                        const isHov =
                          hoveredCompactSystem &&
                          (lane.sourceId === hoveredCompactSystem.id ||
                            lane.targetId === hoveredCompactSystem.id);
                        const laneMatches =
                          !compactMatchedSystemIds ||
                          compactMatchedSystemIds.has(lane.sourceId) ||
                          compactMatchedSystemIds.has(lane.targetId);
                        return (
                          <line
                            key={lane.id}
                            x1={lane.x1}
                            y1={lane.y1}
                            x2={lane.x2}
                            y2={lane.y2}
                            stroke={isSel ? '#22d3ee' : isHov ? '#fbbf24' : '#38bdf8'}
                            strokeWidth={isSel || isHov ? 2.6 : 1.1}
                            strokeOpacity={isSel || isHov ? 0.92 : laneMatches ? 0.32 : 0.1}
                            className="pointer-events-none"
                          />
                        );
                      })}
                  {showCompactWormholes &&
                    compactGalaxy.gridData.hyperlanes
                      .filter((lane) => lane.isWormhole)
                      .map((lane) => {
                        const isSel =
                          selectedCompactSystem &&
                          (lane.sourceId === selectedCompactSystem.id ||
                            lane.targetId === selectedCompactSystem.id);
                        const isHov =
                          hoveredCompactSystem &&
                          (lane.sourceId === hoveredCompactSystem.id ||
                            lane.targetId === hoveredCompactSystem.id);
                        const dx = lane.x2 - lane.x1;
                        const dy = lane.y2 - lane.y1;
                        const len = Math.max(1, Math.hypot(dx, dy));
                        const nx = -dy / len;
                        const ny = dx / len;
                        const bend =
                          getWormholeArchSign(lane.id) * Math.min(180, Math.max(40, len * 0.22));
                        const cx = (lane.x1 + lane.x2) * 0.5 + nx * bend;
                        const cy = (lane.y1 + lane.y2) * 0.5 + ny * bend;
                        return (
                          <path
                            key={lane.id}
                            d={`M ${lane.x1} ${lane.y1} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${lane.x2} ${lane.y2}`}
                            fill="none"
                            stroke={isSel || isHov ? '#f5d0fe' : '#e879f9'}
                            strokeWidth={isSel || isHov ? 3.2 : 1.8}
                            strokeDasharray="10,6"
                            strokeOpacity={isSel || isHov ? 0.98 : 0.72}
                            className="pointer-events-none"
                          />
                        );
                      })}
                  {compactGalaxy.gridData.systems.map((sys) => {
                    const isSMBH = sys.mass > 999999;
                    const isSel = selectedCompactSystem?.id === sys.id;
                    const isHov = hoveredCompactSystem?.id === sys.id;
                    const sysEmpire = compactEmpireMap.get(sys.id);
                    const sysColonyInfo = compactColonyMap.get(sys.id);
                    const isCapital =
                      (sysEmpire != null && sysEmpire.homeworldSystemId === sys.id) ||
                      Boolean(sysColonyInfo?.isCapital);
                    const r = isSMBH
                      ? 12
                      : Math.max(3.5, Math.min(9.5, 3.8 + Math.log10(Math.max(0.1, sys.lumLsun || 1) + 1) * 1.4));
                    const matchesFilter =
                      !compactMatchedSystemIds || compactMatchedSystemIds.has(sys.id);
                    return (
                      <g
                        key={sys.id}
                        transform={`translate(${sys.x}, ${sys.y})`}
                        opacity={matchesFilter ? 1 : 0.16}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredCompactSystem(sys)}
                        onMouseLeave={() => setHoveredCompactSystem(null)}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectCompactSystem(sys, e.shiftKey);
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          handleLaunchCompactStarGen(sys);
                        }}
                      >
                        <circle r={r + 8} fill="transparent" />
                        {sysEmpire && (
                          <g className="pointer-events-none">
                            <circle
                              r={r + 12}
                              fill={sysEmpire.color}
                              fillOpacity={0.16}
                            />
                            <circle
                              r={r + 9}
                              fill="none"
                              stroke={sysEmpire.color}
                              strokeWidth={isCapital ? 2.4 : 1.5}
                              strokeOpacity={0.92}
                            />
                            {isCapital && (
                              <circle
                                r={r + 13}
                                fill="none"
                                stroke={sysEmpire.color}
                                strokeWidth={1.6}
                                strokeDasharray="4,3"
                                strokeOpacity={0.9}
                              />
                            )}
                          </g>
                        )}
                        {(showCompactHabitableRings || isSpawnCompactEmpireMode) &&
                          sys.candidateHabitable && (
                            <circle
                              r={r + 5}
                              fill="none"
                              stroke="#34d399"
                              strokeWidth={1.2}
                              strokeOpacity={0.75}
                            />
                          )}
                        {(isSel || isHov) && (
                          <circle
                            r={r + 7}
                            fill="none"
                            stroke={isSel ? '#22d3ee' : '#fbbf24'}
                            strokeWidth={2.0}
                          />
                        )}
                        <circle
                          r={r * 1.65}
                          fill={isSMBH ? '#a855f7' : sys.colorHex}
                          fillOpacity={isSMBH ? 0.45 : 0.25}
                        />
                        <circle
                          r={r}
                          fill={isSMBH ? '#000000' : sys.colorHex}
                          stroke={isSMBH ? '#f59e0b' : '#ffffff'}
                          strokeWidth={isSMBH ? 2.0 : 0.6}
                        />
                        {isCapital && (
                          <text
                            x={sysColonyInfo && sysColonyInfo.colonyCount > 1 ? -5 : 0}
                            y={-(r + 12)}
                            textAnchor="middle"
                            fontSize={10}
                            className="pointer-events-none"
                          >
                            👑
                          </text>
                        )}
                        {sysColonyInfo && sysColonyInfo.colonyCount > 0 && !isCapital && (
                          <g
                            transform={`translate(0, ${(-(r + 13)).toFixed(1)})`}
                            className="pointer-events-none"
                          >
                            <circle
                              r={5.5}
                              fill="#081021"
                              stroke={sysColonyInfo.empire.color}
                              strokeWidth={1.2}
                            />
                            <ellipse
                              rx={3.4}
                              ry={1.4}
                              fill="none"
                              stroke={sysColonyInfo.empire.color}
                              strokeWidth={0.9}
                              transform="rotate(-22)"
                            />
                            <circle r={1.2} fill="#e2e8f0" />
                            <circle cx={-2.8} cy={0} r={0.8} fill="#38bdf8" />
                            <circle cx={2.8} cy={0} r={0.8} fill="#38bdf8" />
                          </g>
                        )}
                        {sysColonyInfo && sysColonyInfo.colonyCount > 1 && (
                          <g
                            transform={`translate(6, ${(-(r + 16)).toFixed(1)})`}
                            className="pointer-events-none"
                          >
                            <circle r={4.2} fill="#064e3b" stroke="#34d399" strokeWidth={0.8} />
                            <text
                              y={2.2}
                              textAnchor="middle"
                              fontSize={6}
                              fontWeight="bold"
                              fill="#ecfdf5"
                              fontFamily="monospace"
                            >
                              {sysColonyInfo.colonyCount}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}
                </>
              ) : (
                <>
              {/* Render visible sector hexes */}
              {visibleSectors.map((sector) => {
                const { cx, cy } = getHexCenter(sector.col, sector.row);
                const isSelected = selectedSector?.coord === sector.coord;
                const isCore = sector.col === 25 && sector.row === 25;

                return (
                  <g
                    key={sector.coord}
                    transform={`translate(${cx}, ${cy})`}
                    onMouseEnter={() => setHoveredSector(sector)}
                    onMouseLeave={() =>
                      setHoveredSector((prev) => (prev?.coord === sector.coord ? null : prev))
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedSector(sector);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      handleTriggerEnterSector(sector);
                    }}
                    className="cursor-pointer group"
                  >
                    {/* Hexagon polygon with age-based color and density-based opacity scaled by sectorOpacity */}
                    <polygon
                      points={hexPoints}
                      fill={
                        sector.density === 0 && (config.morphology === 'empty' || showHexBoundaries)
                          ? '#1e293b'
                          : sector.hasNebula
                          ? mixSectorHexWithMagenta(sector.colorHex, 0.52)
                          : sector.colorHex
                      }
                      fillOpacity={
                        sector.density === 0 && (config.morphology === 'empty' || showHexBoundaries)
                          ? Math.max(sector.opacity * sectorOpacity, 0.4)
                          : sector.hasNebula
                          ? Math.min(1, sector.opacity * sectorOpacity * 1.25 + 0.18)
                          : sector.opacity * sectorOpacity
                      }
                      stroke={
                        sector.density === 0 && (config.morphology === 'empty' || showHexBoundaries)
                          ? 'rgba(71, 85, 105, 0.45)'
                          : 'none'
                      }
                      strokeWidth={
                        sector.density === 0 && (config.morphology === 'empty' || showHexBoundaries)
                          ? 0.75
                          : 0
                      }
                      pointerEvents="all"
                    />

                    {/* Explored / Cached Sector Highlight Indicator */}
                    {cachedSectorCoords.has(sector.coord) && (
                      <g className="pointer-events-none">
                        <polygon
                          points={hexPoints}
                          fill="rgba(16, 185, 129, 0.12)"
                          stroke="#10b981"
                          strokeWidth={isSelected ? 1.8 : 1.2}
                          strokeOpacity={0.9}
                          strokeDasharray={isSelected ? undefined : "3,2"}
                        />
                        <circle
                          cx={0}
                          cy={-hexRadius * 0.70}
                          r={Math.max(2.0, hexRadius * 0.14)}
                          fill="#10b981"
                          stroke="#022c22"
                          strokeWidth={0.6}
                          className="animate-pulse"
                        />
                      </g>
                    )}

                    {/* Active Emission Nebula (High-Contrast Sector-Color + Magenta Mix) */}
                    {sector.hasNebula && (() => {
                      const nebulaHex = mixSectorHexWithMagenta(sector.colorHex, 0.64);
                      const coreHex = mixSectorHexWithMagenta(sector.colorHex, 0.72);
                      return (
                        <g className="pointer-events-none" style={{ mixBlendMode: 'screen' }}>
                          <circle
                            r={hexRadius * 1.28}
                            fill={nebulaHex}
                            opacity={0.34}
                          />
                          <ellipse
                            rx={hexRadius * 1.02}
                            ry={hexRadius * 0.62}
                            fill={nebulaHex}
                            opacity={0.56}
                            transform={`rotate(${sector.seed % 180}, 0, 0)`}
                          />
                          <ellipse
                            rx={hexRadius * 0.86}
                            ry={hexRadius * 0.5}
                            fill={coreHex}
                            opacity={0.62}
                            transform={`rotate(${(sector.seed * 3) % 180}, 0, 0)`}
                          />
                          <circle
                            r={hexRadius * 0.34}
                            fill="#ffd6f6"
                            opacity={0.78}
                          />
                        </g>
                      );
                    })()}



                    {/* Giant Star Systems (Mass 10-50 M☉) with scaled star assets */}
                    {sector.giantStars && sector.giantStars.length > 0 && sector.giantStars.map((star) => {
                      const assetSize = Math.max(5.5, star.size * 3.2);
                      const assetPath = getStarAssetPath({ spectralType: star.spectralType, colorHex: star.colorHex });
                      return (
                        <image
                          key={star.id}
                          href={assetPath}
                          x={+(star.relX - assetSize / 2).toFixed(2)}
                          y={+(star.relY - assetSize / 2).toFixed(2)}
                          width={+assetSize.toFixed(2)}
                          height={+assetSize.toFixed(2)}
                          preserveAspectRatio="xMidYMid meet"
                          className="pointer-events-none"
                        />
                      );
                    })}

                    {/* Selection Pulse Ring */}
                    {isSelected && (
                      <polygon
                        points={hexPoints}
                        fill="none"
                        stroke="#38bdf8"
                        strokeWidth={1.2}
                        strokeDasharray="4,2"
                        className="animate-pulse"
                      />
                    )}

                    {/* Overdensity Hot Core Glow Marker */}
                    {sector.density > 1.4 && !isCore && (
                      <circle
                        r={2.2}
                        fill="#ffffff"
                        opacity={0.8}
                        filter="url(#galaxyGlow)"
                      />
                    )}

                    {/* Center Core Marker */}
                    {isCore && (
                      <circle
                        r={4.5}
                        fill="#fbbf24"
                        stroke="#ffffff"
                        strokeWidth={1}
                        filter="url(#galaxyGlow)"
                      />
                    )}

                    {/* LOD Text: Coordinates visible when zoomed in */}
                    {showLabels && zoom >= 0.38 && (
                      <text
                        y={zoom >= 0.8 ? -4 : 3}
                        textAnchor="middle"
                        fontSize={zoom >= 0.8 ? 8 : 7}
                        fontFamily="monospace"
                        fontWeight={isSelected ? 'bold' : 'normal'}
                        fill={
                          isSelected
                            ? '#ffffff'
                            : sector.opacity > 0.3
                            ? '#ffffff'
                            : 'rgba(226, 232, 240, 0.55)'
                        }
                        pointerEvents="none"
                      >
                        {sector.coord}
                      </text>
                    )}

                    {/* Detailed Density / System Badge when zoomed in close */}
                    {showLabels && zoom >= 0.85 && (
                      <text
                        y={8}
                        textAnchor="middle"
                        fontSize={6.5}
                        fontFamily="monospace"
                        fill="rgba(148, 163, 184, 0.85)"
                        pointerEvents="none"
                      >
                        {Math.round(sector.density * 100)}%
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Pregenerated 50x50 Hex Grid Boundary Image Overlay */}
              {showHexBoundaries && hexGridOverlayUrl && (
                <image
                  href={hexGridOverlayUrl}
                  x={0}
                  y={0}
                  width={gridBoundingSize.width}
                  height={gridBoundingSize.height}
                  preserveAspectRatio="none"
                  className="pointer-events-none"
                  opacity={0.80}
                  style={{ pointerEvents: 'none' }}
                />
              )}

              {/* Active Selection Glow Ring & Foreground Highlight (drawn crisp on top of grid lines) */}
              {selectedSector && (
                <g
                  transform={`translate(${getHexCenter(selectedSector.col, selectedSector.row).cx}, ${getHexCenter(selectedSector.col, selectedSector.row).cy})`}
                  className="pointer-events-none"
                >
                  <polygon
                    points={hexPoints}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth={3.0}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    filter="url(#fuzzyBorder)"
                  />
                  <polygon
                    points={hexPoints}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth={1.2}
                    strokeDasharray="4,2"
                    className="animate-pulse"
                  />
                </g>
              )}

              {/* Central Galactic Nucleus SMBH (Sector 2525) Outline when not selected */}
              {selectedSector?.coord !== '2525' && (
                <g
                  transform={`translate(${getHexCenter(25, 25).cx}, ${getHexCenter(25, 25).cy})`}
                  className="pointer-events-none"
                >
                  <polygon
                    points={hexPoints}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth={2.4}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </g>
              )}

              {/* Hovered Sector Feedback Outline */}
              {hoveredSector && hoveredSector.coord !== selectedSector?.coord && (
                <g
                  transform={`translate(${getHexCenter(hoveredSector.col, hoveredSector.row).cx}, ${getHexCenter(hoveredSector.col, hoveredSector.row).cy})`}
                  className="pointer-events-none"
                >
                  <polygon
                    points={hexPoints}
                    fill="none"
                    stroke="#7dd3fc"
                    strokeWidth={2.0}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    opacity={0.85}
                  />
                </g>
              )}
                </>
              )}
            </g>
          </svg>
            </>
          )}

          {/* Compact / Game Mode Active Empire Realm Bar & Spawn Mode Banner */}
          {galaxyMode === 'compact' && (
            <ActiveEmpireBar
              showUI={showUI}
              empires={compactEmpires}
              activeEmpire={activeCompactEmpire}
              isSpawnEmpireMode={isSpawnCompactEmpireMode}
              onSelectActiveEmpire={setActiveCompactEmpireId}
              onStartSpawnEmpire={handleStartSpawnCompactEmpire}
              onCancelSpawnMode={() => {
                setIsSpawnCompactEmpireMode(false);
                setSaveBanner(null);
              }}
              onExportEmpires={handleExportCompactEmpires}
              onImportEmpiresFile={handleImportCompactEmpiresFile}
              onDeleteEmpire={handleDeleteCompactEmpire}
              onClearAllEmpires={handleClearCompactEmpires}
              scopeLabel="galaxy"
            />
          )}

          {/* Floating Cursor-Following Tooltip (Sector or Compact Star System, Both 3D & 2D) */}
          {galaxyMode === 'compact' ? (
            <SectorSystemTooltip
              system={hoveredCompactSystem}
              containerRef={containerRef}
              empire={hoveredCompactSystem ? compactEmpireMap.get(hoveredCompactSystem.id) ?? null : null}
              colonyInfo={hoveredCompactSystem ? compactColonyMap.get(hoveredCompactSystem.id) ?? null : null}
              isCached={hoveredCompactSystem ? compactCachedSystemIds.has(hoveredCompactSystem.id) : false}
              wormholeTargetLabel={
                hoveredCompactSystem
                  ? wormholeTargetBySystemId.get(hoveredCompactSystem.id) ?? null
                  : null
              }
            />
          ) : (
            <GalaxySectorTooltip
              sector={hoveredSector}
              containerRef={containerRef}
              customName={hoveredSector ? customSectorNames[hoveredSector.coord] : undefined}
              isCached={hoveredSector ? cachedSectorCoords.has(hoveredSector.coord) : false}
            />
          )}

          {/* Viewport Floating Zoom & Fit / 3D Camera Controls */}
          {showUI && (
            <div className="absolute bottom-5 left-5 flex flex-col gap-2 z-10 pointer-events-none">
              {galaxyMode === 'compact' && compactGalaxy && (
                <LifeFilterGroup
                  standalone
                  activeFilterCats={compactLifeFilters}
                  lifeFilterLogic={compactLifeLogic}
                  onToggleFilterCat={toggleCompactLifeFilter}
                  onChangeLifeFilterLogic={setCompactLifeLogic}
                  matchingCount={compactMatchingCount}
                  totalCount={compactGalaxy.gridData.systems.length}
                  onClear={() => setCompactLifeFilters(new Set())}
                />
              )}
              <div className="flex items-center gap-1.5 bg-slate-950/85 backdrop-blur-md p-1.5 rounded-xl border border-slate-800 text-xs font-mono shadow-xl pointer-events-auto w-fit">
            {viewMode === '3d' ? (
              <>
                {([
                  { id: 'oblique', label: 'Oblique' },
                  { id: 'top', label: 'Top-Down' },
                  { id: 'edge', label: 'Edge-On' },
                ] as const).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setCameraPreset(preset.id);
                      setPresetNonce((n) => n + 1);
                    }}
                    className={`px-2 py-1 rounded-lg transition cursor-pointer text-[10px] ${
                      cameraPreset === preset.id
                        ? 'text-cyan-200 bg-cyan-950/80 border border-cyan-600/80 font-bold'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800 border border-transparent'
                    }`}
                    title={`Move 3D camera to ${preset.label} view`}
                  >
                    {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setAutoRotate3D((v) => !v)}
                  className={`px-2 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 text-[10px] ${
                    autoRotate3D
                      ? 'text-amber-200 bg-amber-950/80 border border-amber-600/80 font-bold'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800 border border-transparent'
                  }`}
                  title="Toggle 3D Galaxy Auto-Rotation"
                >
                  <RotateCw className={`w-3 h-3 ${autoRotate3D ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Spin</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowGasAndDust((v) => !v)}
                  className={`px-2 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 text-[10px] ${
                    showGasAndDust
                      ? 'text-fuchsia-200 bg-fuchsia-950/80 border border-fuchsia-600/80 font-bold'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800 border border-transparent'
                  }`}
                  title="Toggle 3D Gas & Dark Interstellar Dust Clouds"
                >
                  <Cloud className="w-3 h-3" />
                  <span className="hidden sm:inline">Clouds/Dust</span>
                </button>
                {galaxyMode === 'compact' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowCompactHyperlanes((v) => !v)}
                      className={`px-2 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 text-[10px] ${
                        showCompactHyperlanes
                          ? 'text-cyan-200 bg-cyan-950/80 border border-cyan-600/80 font-bold'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800 border border-transparent'
                      }`}
                      title="Toggle galactic hyperlanes"
                    >
                      <Route className="w-3 h-3" />
                      <span className="hidden sm:inline">Lanes</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCompactWormholes((v) => !v)}
                      className={`px-2 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 text-[10px] ${
                        showCompactWormholes
                          ? 'text-fuchsia-200 bg-fuchsia-950/80 border border-fuchsia-500/80 font-bold'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800 border border-transparent'
                      }`}
                      title="Toggle Black Hole wormhole arches"
                    >
                      <Orbit className="w-3 h-3" />
                      <span className="hidden sm:inline">Wormholes</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCompactHabitableRings((v) => !v)}
                      className={`px-2 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 text-[10px] ${
                        showCompactHabitableRings
                          ? 'text-emerald-200 bg-emerald-950/80 border border-emerald-600/80 font-bold'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800 border border-transparent'
                      }`}
                      title="Toggle green habitable & explored rings"
                    >
                      <CircleDot className="w-3 h-3" />
                      <span className="hidden sm:inline">Habitable Rings</span>
                    </button>
                  </>
                )}
                <div className="h-4 w-px bg-slate-800 mx-1" />
                <span className="px-1.5 text-[10px] text-slate-400 font-mono hidden md:inline">
                  {galaxyMode === 'compact' && compactGalaxy
                    ? `${compactGalaxy.gridData.systems.length.toLocaleString()} stars • ${compactStandardLaneCount.toLocaleString()} lanes${
                        compactWormholeCount > 0
                          ? ` • ${compactWormholeCount.toLocaleString()} wormholes`
                          : ''
                      }`
                    : `${(galaxy3DPointCloud?.starCount ?? 0).toLocaleString()} stars`}
                </span>
                <div className="h-4 w-px bg-slate-800 mx-0.5 hidden lg:block" />
                <span
                  className="px-1.5 text-[9.5px] text-slate-500 font-mono hidden lg:inline"
                  title="Hold Shift for 2.4× boost • Arrow keys also pan"
                >
                  WASD &bull; Q/E &bull; R/F
                </span>
              </>
            ) : (
              <>
                <button
                  onClick={() => {
                    if (zoom >= 2.05 && selectedSector) {
                      handleTriggerEnterSector(selectedSector);
                    } else if (containerRef.current) {
                      const rect = containerRef.current.getBoundingClientRect();
                      zoomAtScreenPoint(rect.width / 2, rect.height / 2, 1.25);
                    } else {
                      setZoom((z) => Math.min(2.5, z * 1.25));
                    }
                  }}
                  className="p-1.5 hover:bg-slate-800 text-slate-300 hover:text-white rounded-lg transition cursor-pointer"
                  title={zoom >= 2.05 ? 'Zoom beyond threshold to enter sector' : 'Zoom In'}
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  onClick={() => {
                    if (containerRef.current) {
                      const rect = containerRef.current.getBoundingClientRect();
                      zoomAtScreenPoint(rect.width / 2, rect.height / 2, 0.8);
                    } else {
                      setZoom((z) => Math.max(0.08, z * 0.8));
                    }
                  }}
                  className="p-1.5 hover:bg-slate-800 text-slate-300 hover:text-white rounded-lg transition cursor-pointer"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <button
                  onClick={handleFitGalaxy}
                  className="p-1.5 hover:bg-slate-800 text-slate-300 hover:text-white rounded-lg transition cursor-pointer flex items-center gap-1"
                  title="Fit Entire Galaxy in Viewport"
                >
                  <Maximize2 className="w-4 h-4" />
                  <span className="text-[10px] hidden sm:inline">Fit Galaxy</span>
                </button>
                <div className="h-4 w-px bg-slate-800 mx-1" />
                <span className="px-2 text-[10px] text-slate-400 font-mono">
                  {Math.round(zoom * 100)}%
                </span>
              </>
            )}

            <div className="h-4 w-px bg-slate-800 mx-1" />

            {/* Toggle Hex Boundaries */}
            <button
              onClick={() => setShowHexBoundaries((v) => !v)}
              className={`px-2 py-1 rounded-lg transition cursor-pointer flex items-center gap-1.5 text-[10px] ${
                showHexBoundaries
                  ? 'text-cyan-300 bg-cyan-950/70 border border-cyan-800/80 shadow-sm'
                  : 'text-slate-500 hover:text-slate-300 hover:bg-slate-900 border border-transparent'
              }`}
              title="Toggle Hex Grid Boundaries (Fuzzy borders)"
            >
              <Hexagon className="w-3.5 h-3.5" />
              <span>Boundaries</span>
            </button>

            {/* Toggle Labels */}
            <button
              onClick={() => setShowLabels((v) => !v)}
              className={`px-2 py-1 rounded-lg transition cursor-pointer flex items-center gap-1.5 text-[10px] ${
                showLabels
                  ? 'text-cyan-300 bg-cyan-950/70 border border-cyan-800/80 shadow-sm'
                  : 'text-slate-500 hover:text-slate-300 hover:bg-slate-900 border border-transparent'
              }`}
              title="Toggle Sector Coordinates & Density Labels"
            >
              <Tag className="w-3.5 h-3.5" />
              <span>Labels</span>
            </button>

            {/* Cached Sectors Indicator */}
            {universeCache.getLoadedSectorCount() > 0 && (
              <>
                <div className="h-4 w-px bg-slate-800 mx-1" />
                <div className="flex items-center gap-1 px-1.5 py-0.5 text-emerald-300 text-[10px] font-mono bg-emerald-950/50 rounded border border-emerald-800/60" title={`${universeCache.getLoadedSectorCount()} sectors explored and persisted in universe cache`}>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>{universeCache.getLoadedSectorCount()} Cached</span>
                </div>
              </>
            )}

            {/* Sector Fill Opacity Slider */}
            <div className="h-4 w-px bg-slate-800 mx-1" />
            <div className="flex items-center gap-1.5 px-2 py-0.5 text-blue-300">
              <Layers className="w-3.5 h-3.5 text-blue-400" />
              <span className="text-[10px] hidden sm:inline">Sector Fill:</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={sectorOpacity}
                onChange={(e) => setSectorOpacity(parseFloat(e.target.value))}
                className="w-16 h-1 accent-blue-500 cursor-pointer"
                title="Sector hex fill opacity (0% = transparent hexes to reveal background)"
              />
              <span className="text-[10px] font-mono text-blue-300 w-7 text-right">
                {Math.round(sectorOpacity * 100)}%
              </span>
            </div>

            {/* Backdrop Opacity Slider (Imported photo or procedurally blurred galaxy) */}
            {activeBgUrl && (
              <>
                <div className="h-4 w-px bg-slate-800 mx-1" />
                <div className="flex items-center gap-1.5 px-2 py-0.5 text-purple-300">
                  <ImageIcon className="w-3.5 h-3.5 text-purple-400" />
                  <span className="text-[10px] hidden sm:inline">
                    {bgImageUrl ? 'Photo:' : 'Glow:'}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={bgImageOpacity}
                    onChange={(e) => setBgImageOpacity(parseFloat(e.target.value))}
                    className="w-16 h-1 accent-purple-500 cursor-pointer"
                    title={bgImageUrl ? 'Imported astrophotograph overlay opacity' : 'Procedural blurred galaxy glow backdrop opacity'}
                  />
                  <span className="text-[10px] font-mono text-purple-300 w-7 text-right">
                    {Math.round(bgImageOpacity * 100)}%
                  </span>
                </div>
              </>
            )}
              </div>
            </div>
          )}

          {/* High Zoom Threshold Indicator Pill */}
          {zoom >= 1.6 && selectedSector && !isEnteringSector && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-blue-950/90 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-cyan-500/50 text-[11px] font-mono text-cyan-200 shadow-xl flex items-center gap-2 pointer-events-none animate-pulse z-10">
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              <span>Zoom further or double-click to enter Sector <strong>{selectedSector.coord}</strong></span>
            </div>
          )}

          {/* Cinematic Warp / Zoom Transition Overlay */}
          {isEnteringSector && transitionSector && (
            <div
              className="absolute inset-0 z-30 pointer-events-none flex flex-col items-center justify-center transition-all duration-500 ease-out"
              style={{
                backgroundColor: 'rgba(3, 6, 17, 0.70)',
                backdropFilter: 'blur(4px)',
              }}
            >
              <div
                className="w-40 h-40 rounded-full border-2 animate-ping opacity-60 absolute"
                style={{ borderColor: transitionSector.colorHex }}
              />
              <div
                className="w-24 h-24 rounded-full border border-cyan-400/80 animate-pulse flex items-center justify-center shadow-2xl relative"
                style={{
                  boxShadow: `0 0 50px ${transitionSector.colorHex}`,
                  backgroundColor: 'rgba(5, 8, 20, 0.85)',
                }}
              >
                <Compass className="w-9 h-9 text-cyan-300 animate-spin" style={{ animationDuration: '3s' }} />
              </div>

              <div className="mt-6 text-center space-y-1 font-mono">
                <div className="text-[11px] uppercase tracking-widest text-cyan-400 font-bold flex items-center justify-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 animate-bounce" />
                  <span>WARP TRANSITION &bull; ENTERING SECTOR {transitionSector.coord}</span>
                </div>
                <h3 className="text-xl font-extrabold text-white tracking-wide">
                  {transitionSector.name}
                </h3>
                <p className="text-[11px] text-slate-400">
                  Generating 50&times;50 Sector Hex Grid &bull; {Math.round(transitionSector.density * 100)}% Stellar Density
                </p>
              </div>
            </div>
          )}

        </div>

        {/* ============================================================================ */}
        {/* RIGHT INSPECTOR PANEL (Sector Inspector or Compact Star System Inspector) */}
        {/* ============================================================================ */}
        {galaxyMode === 'compact' && compactGalaxy ? (
          <SectorSystemInspector
            showUI={showUI}
            selectedSystem={selectedCompactSystem}
            selectedCoord={selectedCompactSystem?.coord ?? null}
            gridData={compactGalaxy.gridData}
            empires={compactEmpires}
            activeEmpire={activeCompactEmpire}
            systemTraitsMap={compactTraitsMap}
            onLaunchSystemGenerator={handleLaunchCompactStarGen}
            onSelectSystem={setSelectedCompactSystem}
            onOpenSystemEditor={() => {}}
            onDeleteSystem={() => {}}
            onOpenSpawnEmpireModal={(sys) => {
              setCompactEmpireTargetSystem(sys);
              setIsCompactEmpireModalOpen(true);
              setIsSpawnCompactEmpireMode(false);
            }}
            onClaimToggle={handleCompactClaimToggle}
            onOpenSectorExportModal={() => {
              setExportSectorGridData(compactGalaxy.gridData);
              setShowSectorExportModal(true);
            }}
            onPlaceNewSystem={() => {}}
          />
        ) : (
          <GalaxySectorInspector
            showUI={showUI}
            selectedSector={selectedSector}
            customSectorNames={customSectorNames}
            isEditingSectorName={isEditingSectorName}
            setIsEditingSectorName={setIsEditingSectorName}
            sectorNameDraft={sectorNameDraft}
            setSectorNameDraft={setSectorNameDraft}
            handleSaveSectorName={handleSaveSectorName}
            handleTriggerEnterSector={handleTriggerEnterSector}
            setExportSectorGridData={setExportSectorGridData}
            setShowSectorExportModal={setShowSectorExportModal}
            onQuickGenerateSector={handleQuickGenerateSector}
            onClearSector={handleClearSector}
          />
        )}
      </div>

      {/* ============================================================================ */}
      {/* ADVANCED GALAXY CUSTOMIZATION MODAL                                          */}
      {/* ============================================================================ */}
      <GalaxyParametersModal
        showConfigModal={showConfigModal}
        setShowConfigModal={setShowConfigModal}
        draftConfig={draftConfig}
        setDraftConfig={setDraftConfig}
        handleApplySliders={handleApplySliders}
      />

      {/* Galaxy Astrophotography Image Quantizer Modal */}
      {showImageModal && (
        <ImageQuantizerModal
          isOpen={showImageModal}
          onClose={() => setShowImageModal(false)}
          onApplyQuantizedGalaxy={handleApplyQuantizedGalaxy}
          currentRadiusKpc={config.radiusKpc}
        />
      )}

      {/* Saved Galaxies Catalog Modal */}
      {showSavedGalaxiesModal && (
        <SavedGalaxiesModal
          key={saveCatalogVersion}
          isOpen={showSavedGalaxiesModal}
          onClose={() => setShowSavedGalaxiesModal(false)}
          currentConfig={config}
          currentStats={{
            activeSectors: galaxyData.stats.activeSectors,
            totalEstimatedStars: galaxyData.stats.totalEstimatedStars,
            avgDensity: galaxyData.stats.avgDensity,
            avgAge: galaxyData.stats.avgAge,
            nebulaCount: galaxyData.stats.nebulaCount,
          }}
          onLoadGalaxy={handleLoadSavedGalaxy}
        />
      )}

      {/* Spawn Alien Empire Dialog Modal (Compact / Game Mode) */}
      <SpawnEmpireModal
        isOpen={isCompactEmpireModalOpen}
        onClose={() => {
          setIsCompactEmpireModalOpen(false);
          setCompactEmpireTargetSystem(null);
        }}
        homeworldSystem={compactEmpireTargetSystem}
        existingEmpires={compactEmpires}
        onFoundEmpire={handleFoundCompactEmpire}
      />

      {/* Individual Sector Export / Import Modal */}
      {showSectorExportModal && exportSectorGridData && (() => {
        const isCompactExport =
          galaxyMode === 'compact' &&
          Boolean(compactGalaxy) &&
          (exportSectorGridData === compactGalaxy?.gridData ||
            exportSectorGridData.config.seed === compactEmpireSeed);
        const loadedEmp = isCompactExport
          ? { empires: compactEmpires, activeEmpireId: activeCompactEmpireId }
          : loadEmpiresForSector(
              exportSectorGridData.config.seed,
              exportSectorGridData.config.columns,
              exportSectorGridData.config.rows
            );
        return (
          <SectorExportImportModal
            isOpen={showSectorExportModal}
            onClose={() => setShowSectorExportModal(false)}
            gridData={exportSectorGridData}
            empires={loadedEmp.empires}
            activeEmpireId={loadedEmp.activeEmpireId}
            defaultFormat={isCompactExport ? 'stargen-sector' : undefined}
            title={isCompactExport ? 'Save Game Galaxy as Sector' : undefined}
            onOpenInSectorView={
              isCompactExport && onOpenAsSector ? handleOpenCompactInSectorView : undefined
            }
            onImportSector={(imported: ParsedSectorImportResult) => {
              if (isCompactExport && imported.empires) {
                const nextActiveId = imported.activeEmpireId ?? (imported.empires[0]?.id || null);
                setCompactEmpires(imported.empires);
                setActiveCompactEmpireId(nextActiveId);
                saveEmpiresForSector(
                  compactEmpireSeed,
                  imported.empires,
                  nextActiveId,
                  config.columns,
                  config.rows
                );
              }
              const targetCoord = isCompactExport
                ? undefined
                : selectedSector?.coord || imported.config.coord;
              const targetSeed = isCompactExport
                ? compactEmpireSeed
                : selectedSector?.seed || imported.config.seed;
              const finalConfig = {
                ...imported.config,
                coord: targetCoord,
                seed: targetSeed,
              };
              const finalGrid: SectorHexGridData = {
                ...imported.gridData,
                config: finalConfig,
              };
              const secKey = universeCache.getSectorCacheKey(targetSeed, targetCoord);
              universeCache.cacheLoadedSector(secKey, finalGrid);
              finalGrid.systems.forEach((s) => {
                if (s.sysResult) universeCache.cacheLoadedSystem(s.id, s.sysResult);
              });
              if (isCompactExport) {
                const rebuilt = generateSector3DSceneData(finalGrid);
                setCompactGalaxy({
                  gridData: finalGrid,
                  sceneData: galaxy3DPointCloud
                    ? {
                        ...rebuilt,
                        gasPositions: galaxy3DPointCloud.gasPositions,
                        gasColors: galaxy3DPointCloud.gasColors,
                        gasSizes: galaxy3DPointCloud.gasSizes,
                        gasSeeds: galaxy3DPointCloud.gasSeeds,
                        gasCount: galaxy3DPointCloud.gasCount,
                        dustPositions: galaxy3DPointCloud.dustPositions,
                        dustColors: galaxy3DPointCloud.dustColors,
                        dustSizes: galaxy3DPointCloud.dustSizes,
                        dustSeeds: galaxy3DPointCloud.dustSeeds,
                        dustCount: galaxy3DPointCloud.dustCount,
                      }
                    : rebuilt,
                });
              } else if (imported.empires) {
                saveEmpiresForSector(
                  targetSeed,
                  imported.empires,
                  imported.activeEmpireId ?? null,
                  finalConfig.columns,
                  finalConfig.rows
                );
              }
              setExportSectorGridData(finalGrid);
              setSaveBanner(
                isCompactExport
                  ? `Loaded Sector "${finalConfig.name}" (${finalGrid.systems.length} systems, ${finalGrid.hyperlanes.length} hyperlanes) into Game Mode!`
                  : `Imported Sector "${finalConfig.name}" (${finalGrid.systems.length} systems, ${finalGrid.hyperlanes.length} hyperlanes) into Sector ${targetCoord || targetSeed}!`
              );
              setTimeout(() => setSaveBanner(null), 4000);
            }}
          />
        );
      })()}
    </div>
  );
};
