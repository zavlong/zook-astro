import { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import type { GalaxyConfig, GalaxyGridData } from '../../core/data/galaxyData';
import type { SectorHexGridData, SectorHexSystem } from '../../core/data/sectorData';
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
import { empiresApi, type EmpireExportBackup } from '../../core/api/empiresApi';
import { galaxiesApi } from '../../core/api/galaxiesApi';
import { sectorsApi } from '../../core/api/sectorsApi';
import { stargenApi } from '../../core/api/stargenApi';
import { universeCache } from '../../core/storage/universeCache';
import { toast } from '../ui';
import {
  generateSector3DSceneData,
  type Sector3DSceneData,
} from '../sector/generation/sector3DPointCloudGen';
import { getBiosphereDisplay } from '../sector/panels/SectorSystemInspector';

export interface CompactGalaxyResult {
  gridData: SectorHexGridData;
  sceneData: Sector3DSceneData;
}

export function useGalaxyCompactState(options: {
  config: GalaxyConfig;
  galaxyMode: 'sectors' | 'compact';
  galaxyData: GalaxyGridData;
  saveCatalogVersion: number;
  activeCloudGalaxyId: string | null;
  onLaunchStarGen?: (params: StarGenParams, coord?: string) => void;
}) {
  const { config, galaxyMode, galaxyData, saveCatalogVersion, activeCloudGalaxyId, onLaunchStarGen } = options;

  const [compactGalaxy, setCompactGalaxy] = useState<CompactGalaxyResult | null>(null);
  const [isGeneratingCompact, setIsGeneratingCompact] = useState(false);
  const [selectedCompactSystem, setSelectedCompactSystem] = useState<SectorHexSystem | null>(null);
  const [hoveredCompactSystem, setHoveredCompactSystem] = useState<SectorHexSystem | null>(null);

  const compactEmpireSeed = useMemo(() => ((config.seed ^ 0x47414d45) >>> 0) || 1, [config.seed]);
  const compactEmpireKey = `${compactEmpireSeed}_${config.columns}x${config.rows}`;
  const loadedCompactEmpireKeyRef = useRef<string>(compactEmpireKey);

  const [compactEmpires, setCompactEmpires] = useState<SectorEmpire[]>(
    () => loadEmpiresForSector(compactEmpireSeed, config.columns, config.rows).empires
  );
  const [activeCompactEmpireId, setActiveCompactEmpireId] = useState<string | null>(
    () => loadEmpiresForSector(compactEmpireSeed, config.columns, config.rows).activeEmpireId
  );
  const [isSpawnCompactEmpireMode, setIsSpawnCompactEmpireMode] = useState(false);
  const [isCompactEmpireModalOpen, setIsCompactEmpireModalOpen] = useState(false);
  const [compactEmpireTargetSystem, setCompactEmpireTargetSystem] = useState<SectorHexSystem | null>(null);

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
          return (
            result.gridData.systems.find((s) => s.id === 'COMPACT-2525-SMBH') ||
            result.gridData.systems[0] ||
            null
          );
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

  useEffect(() => {
    const loaded = loadEmpiresForSector(compactEmpireSeed, config.columns, config.rows);
    if (galaxyMode === 'compact' && !loaded.hasAutoSeeded) {
      if (isGeneratingCompact || !compactGalaxy || compactGalaxy.gridData.systems.length === 0) return;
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
          saveEmpiresForSector(compactEmpireSeed, generated, nextActiveId, config.columns, config.rows, true);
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
  }, [compactEmpireSeed, config.columns, config.rows, galaxyMode, compactGalaxy, isGeneratingCompact, compactEmpireKey]);

  useEffect(() => {
    if (loadedCompactEmpireKeyRef.current !== compactEmpireKey) return;
    saveEmpiresForSector(compactEmpireSeed, compactEmpires, activeCompactEmpireId, config.columns, config.rows);
  }, [compactEmpireKey, compactEmpireSeed, compactEmpires, activeCompactEmpireId, config.columns, config.rows]);

  const activeCompactEmpire = useMemo(() => {
    if (compactEmpires.length === 0) return null;
    return compactEmpires.find((e) => e.id === activeCompactEmpireId) || compactEmpires[0];
  }, [compactEmpires, activeCompactEmpireId]);

  const compactColonyMap = useMemo(() => buildSystemColonyMap(compactEmpires), [compactEmpires]);

  const compactEmpireMap = useMemo(() => {
    const map = new Map<string, SectorEmpire>();
    for (const emp of compactEmpires) {
      for (const sysId of emp.claimedSystemIds) map.set(sysId, emp);
    }
    for (const [sysId, info] of compactColonyMap.entries()) {
      if (!map.has(sysId)) map.set(sysId, info.empire);
    }
    return map;
  }, [compactEmpires, compactColonyMap]);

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
      { hasWater: boolean; hasAmmonia: boolean; hasMulti: boolean; hasTerrestrial: boolean; isNonMs: boolean; biosphereDisplay: string }
    >();
    if (!compactGalaxy) return map;
    for (const sys of compactGalaxy.gridData.systems) {
      map.set(sys.id, { ...computeSystemFilterTraits(sys), biosphereDisplay: getBiosphereDisplay(sys) });
    }
    return map;
  }, [compactGalaxy]);

  const [compactLifeFilters, setCompactLifeFilters] = useState<Set<SectorFilterCategory>>(() => new Set());
  const [compactLifeLogic, setCompactLifeLogic] = useState<LifeFilterLogic>('and');

  const toggleCompactLifeFilter = useCallback((id: SectorFilterCategory) => {
    if (id === 'all') return setCompactLifeFilters(new Set());
    setCompactLifeFilters((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const compactMatchedSystemIds = useMemo(() => {
    if (!compactGalaxy || compactLifeFilters.size === 0) return null;
    const set = new Set<string>();
    for (const sys of compactGalaxy.gridData.systems) {
      if (checkSystemMatchesFilters(sys, compactLifeFilters, 'all', '', '', compactTraitsMap.get(sys.id), compactLifeLogic)) {
        set.add(sys.id);
      }
    }
    return set;
  }, [compactGalaxy, compactLifeFilters, compactLifeLogic, compactTraitsMap]);

  const { wormholeTargetBySystemId, compactWormholeCount, compactStandardLaneCount } = useMemo(() => {
    const map = new Map<string, string>();
    if (!compactGalaxy) return { wormholeTargetBySystemId: map, compactWormholeCount: 0, compactStandardLaneCount: 0 };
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
      if (arr) { if (!arr.includes(label)) arr.push(label); }
      else lists.set(fromId, [label]);
    };
    for (const lane of compactGalaxy.gridData.hyperlanes) {
      if (lane.isWormhole) { whCount++; pushTarget(lane.sourceId, lane.targetId); pushTarget(lane.targetId, lane.sourceId); }
      else laneCount++;
    }
    for (const [id, labels] of lists) map.set(id, labels.join(', '));
    return { wormholeTargetBySystemId: map, compactWormholeCount: whCount, compactStandardLaneCount: laneCount };
  }, [compactGalaxy]);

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
      onLaunchStarGen({ ...baseParams, sectorSeed: compactEmpireSeed, sectorColumns: config.columns, sectorRows: config.rows, empireId: ownerEmpire?.id }, system.coord);
    },
    [onLaunchStarGen, compactEmpireMap, compactEmpireSeed, config.columns, config.rows]
  );

  const handleExportCompactEmpires = useCallback(() => {
    void downloadEmpiresBackup(compactEmpireSeed, activeCloudGalaxyId).then((src) => {
      toast({ tone: 'ok', title: src === 'cloud' ? 'Downloaded cloud empires backup' : 'Downloaded session empires backup' });
    });
  }, [compactEmpireSeed, activeCloudGalaxyId]);

  const handleImportCompactEmpiresFile = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (event) => {
        const content = event.target?.result as string;
        if (content && importEmpiresFromJSON(content)) {
          const loaded = loadEmpiresForSector(compactEmpireSeed, config.columns, config.rows);
          setCompactEmpires(loaded.empires);
          setActiveCompactEmpireId(loaded.activeEmpireId);
          try {
            void empiresApi.importEmpires(JSON.parse(content) as EmpireExportBackup).catch(() => {});
          } catch {}
          toast({ tone: 'ok', title: 'Restored empires from backup' });
        } else {
          toast({ tone: 'danger', title: 'Invalid empires JSON backup' });
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    },
    [compactEmpireSeed, config.columns, config.rows]
  );

  return {
    compactGalaxy, setCompactGalaxy, isGeneratingCompact,
    selectedCompactSystem, setSelectedCompactSystem, hoveredCompactSystem, setHoveredCompactSystem,
    compactEmpireSeed, compactEmpires, setCompactEmpires, activeCompactEmpireId, setActiveCompactEmpireId,
    activeCompactEmpire, compactColonyMap, compactEmpireMap, compactCachedSystemIds, compactTraitsMap,
    compactLifeFilters, setCompactLifeFilters, compactLifeLogic, setCompactLifeLogic, toggleCompactLifeFilter,
    compactMatchedSystemIds, wormholeTargetBySystemId, compactWormholeCount, compactStandardLaneCount,
    isSpawnCompactEmpireMode, setIsSpawnCompactEmpireMode, isCompactEmpireModalOpen, setIsCompactEmpireModalOpen,
    compactEmpireTargetSystem, setCompactEmpireTargetSystem,
    handleLaunchCompactStarGen, handleExportCompactEmpires, handleImportCompactEmpiresFile,
  };
}
