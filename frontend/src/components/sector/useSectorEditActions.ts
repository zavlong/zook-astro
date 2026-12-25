import React, { useState, useCallback } from 'react';
import { SectorHexConfig, SectorHexGridData, SectorHexSystem } from '../../core/data/sectorData';
import {
  formatHexCoord,
  recomputeSectorStats,
  recomputeSectorIntegratedColor,
  deriveSectorSystemPropsFromSysResult,
} from '../../core/data/sectorHelpers';
import type { RealisticStarSystemResult } from '../../core/data/starSystemData';
import {
  SectorEmpire,
  loadEmpiresForSector,
  saveEmpiresForSector,
  importEmpiresFromJSON,
} from '../../core/data/empireSession';
import { downloadEmpiresBackup } from '../../core/api/exportHelpers';
import type { ParsedSectorImportResult } from '../../core/api/architectApi';
import { empiresApi, type EmpireExportBackup } from '../../core/api/empiresApi';
import { sectorsApi } from '../../core/api/sectorsApi';
import { stargenApi } from '../../core/api/stargenApi';
import { universeCache } from '../../core/storage/universeCache';
import { toast } from '../ui';

export function useSectorEditActions(options: {
  config: SectorHexConfig;
  setConfig: React.Dispatch<React.SetStateAction<SectorHexConfig>>;
  gridData: SectorHexGridData;
  setGridData: React.Dispatch<React.SetStateAction<SectorHexGridData>>;
  sectorCacheKey: string;
  setIsFromCache: (v: boolean) => void;
  setIsGeneratingSector: (v: boolean) => void;
  setCachedSystemCount: React.Dispatch<React.SetStateAction<number>>;
  setSelectedSystem: (s: SectorHexSystem | null) => void;
  setSelectedCoord: (c: string | null) => void;
  setEmpires: React.Dispatch<React.SetStateAction<SectorEmpire[]>>;
  setActiveEmpireId: React.Dispatch<React.SetStateAction<string | null>>;
  activeCloudGalaxyId: string | null;
}) {
  const {
    config,
    setConfig,
    gridData,
    setGridData,
    sectorCacheKey,
    setIsFromCache,
    setIsGeneratingSector,
    setCachedSystemCount,
    setSelectedSystem,
    setSelectedCoord,
    setEmpires,
    setActiveEmpireId,
    activeCloudGalaxyId,
  } = options;

  const [isSectorEditMode, setIsSectorEditMode] = useState(false);
  const [isSystemEditorOpen, setIsSystemEditorOpen] = useState(false);
  const [systemToEdit, setSystemToEdit] = useState<SectorHexSystem | null>(null);
  const [isMovingSystem, setIsMovingSystem] = useState(false);

  const commitEditedGrid = useCallback(
    async (
      newSystems: SectorHexSystem[],
      updatedSysResult?: { id: string; result: RealisticStarSystemResult }
    ) => {
      const laneRes = await sectorsApi
        .recomputeSystem({ mode: 'hyperlanes', systems: newSystems, hexVertices: gridData.hexVertices })
        .catch(() => null);
      const newHyperlanes = laneRes?.hyperlanes ?? gridData.hyperlanes;
      const updatedGrid: SectorHexGridData = {
        ...gridData,
        systems: newSystems,
        hyperlanes: newHyperlanes,
        stats: recomputeSectorStats(newSystems, config, newHyperlanes.length),
        integratedColorHex: recomputeSectorIntegratedColor(newSystems, config.density),
      };
      setGridData(updatedGrid);
      if (updatedSysResult) universeCache.cacheLoadedSystem(updatedSysResult.id, updatedSysResult.result);
      universeCache.cacheLoadedSector(sectorCacheKey, updatedGrid);
      if (config.coord) universeCache.placeSectorAtCoord(config.coord, updatedGrid);
    },
    [gridData, config, sectorCacheKey, setGridData]
  );

  const handlePlaceNewSystem = useCallback(
    async (col: number, row: number, mass?: number, name?: string) => {
      const padding = 60;
      const cellW = (gridData.sectorWidth - padding * 2) / config.columns;
      const cellH = (gridData.sectorHeight - padding * 2) / config.rows;
      const x = Math.round(padding + (col - 0.5) * cellW);
      const y = Math.round(padding + (row - 0.5) * cellH);
      const coord = formatHexCoord(col, row);
      const systemId = `SYS-${coord}-${(Math.floor(Math.random() * 8999) + 1000).toString(16).toUpperCase()}`;
      const sysResult = await stargenApi.generateSystem({
        sysMass: mass || (config.density > 1.2 ? 1.5 : 1.0),
        age: config.meanAge,
        feh: config.metallicityMean,
        id: systemId,
        name: name || `System ${coord}`,
        forcedMult: 'auto',
      });
      const newSystem = deriveSectorSystemPropsFromSysResult(
        sysResult,
        col,
        row,
        x,
        y,
        config,
        gridData.sectorWidth,
        gridData.sectorHeight,
        gridData.parsecWidth,
        gridData.parsecHeight,
        systemId,
        name || `System ${coord}`
      );
      await commitEditedGrid([...gridData.systems.filter((s) => s.coord !== coord), newSystem], {
        id: newSystem.id,
        result: sysResult,
      });
      setSelectedSystem(newSystem);
      setSelectedCoord(newSystem.coord);
      toast({ tone: 'ok', title: `Placed ${newSystem.name} (${newSystem.coord})` });
    },
    [gridData, config, commitEditedGrid, setSelectedSystem, setSelectedCoord]
  );

  const handleDeleteSystem = useCallback(
    async (sysToDelete: SectorHexSystem) => {
      const newSystems = gridData.systems.filter((s) => s.id !== sysToDelete.id);
      await commitEditedGrid(newSystems);
      setSelectedSystem(newSystems[0] || null);
      setSelectedCoord(newSystems[0]?.coord || null);
      setIsMovingSystem(false);
      toast({ tone: 'neutral', title: `Deleted ${sysToDelete.name}` });
    },
    [gridData.systems, commitEditedGrid, setSelectedSystem, setSelectedCoord]
  );

  const handleMoveSystem = useCallback(
    async (sysToMove: SectorHexSystem, targetCol: number, targetRow: number) => {
      const padding = 60;
      const usableW = gridData.sectorWidth - padding * 2;
      const usableH = gridData.sectorHeight - padding * 2;
      const newX = Math.round(padding + (targetCol - 0.5) * (usableW / config.columns));
      const newY = Math.round(padding + (targetRow - 0.5) * (usableH / config.rows));
      const newCoord = formatHexCoord(targetCol, targetRow);
      const moved: SectorHexSystem = {
        ...sysToMove,
        col: targetCol,
        row: targetRow,
        coord: newCoord,
        x: newX,
        y: newY,
        parsecX: +(((newX - padding) / usableW) * gridData.parsecWidth - gridData.parsecWidth / 2).toFixed(1),
        parsecY: +(((newY - padding) / usableH) * gridData.parsecHeight - gridData.parsecHeight / 2).toFixed(1),
      };
      await commitEditedGrid(gridData.systems.map((s) => (s.id === sysToMove.id ? moved : s)));
      setSelectedSystem(moved);
      setSelectedCoord(moved.coord);
      setIsMovingSystem(false);
      toast({ tone: 'ok', title: `Moved ${moved.name} to ${newCoord}` });
    },
    [gridData, config, commitEditedGrid, setSelectedSystem, setSelectedCoord]
  );

  const handleSaveEditedSystem = useCallback(
    async (updatedSysResult: RealisticStarSystemResult, sectorUpdates?: { name?: string; coord?: string }) => {
      if (!systemToEdit) return;
      let targetCol = systemToEdit.col;
      let targetRow = systemToEdit.row;
      let targetX = systemToEdit.x;
      let targetY = systemToEdit.y;
      if (sectorUpdates?.coord && sectorUpdates.coord !== systemToEdit.coord && sectorUpdates.coord.length === 4) {
        const c = parseInt(sectorUpdates.coord.slice(0, 2), 10);
        const r = parseInt(sectorUpdates.coord.slice(2, 4), 10);
        if (!isNaN(c) && !isNaN(r) && c >= 1 && c <= config.columns && r >= 1 && r <= config.rows) {
          targetCol = c;
          targetRow = r;
          const padding = 60;
          targetX = Math.round(padding + (c - 0.5) * ((gridData.sectorWidth - padding * 2) / config.columns));
          targetY = Math.round(padding + (r - 0.5) * ((gridData.sectorHeight - padding * 2) / config.rows));
        }
      }
      const updatedSystem = deriveSectorSystemPropsFromSysResult(
        updatedSysResult,
        targetCol,
        targetRow,
        targetX,
        targetY,
        config,
        gridData.sectorWidth,
        gridData.sectorHeight,
        gridData.parsecWidth,
        gridData.parsecHeight,
        systemToEdit.id,
        sectorUpdates?.name || systemToEdit.name
      );
      await commitEditedGrid(
        gridData.systems.map((s) => (s.id === systemToEdit.id ? updatedSystem : s)),
        { id: updatedSystem.id, result: updatedSysResult }
      );
      setSelectedSystem(updatedSystem);
      setSelectedCoord(updatedSystem.coord);
      setSystemToEdit(null);
      setIsSystemEditorOpen(false);
      toast({ tone: 'ok', title: `Saved ${updatedSystem.name}` });
    },
    [systemToEdit, gridData, config, commitEditedGrid, setSelectedSystem, setSelectedCoord]
  );

  const handleImportSector = useCallback(
    (imported: ParsedSectorImportResult) => {
      const newKey = universeCache.getSectorCacheKey(imported.config.seed, imported.config.coord);
      universeCache.cacheLoadedSector(newKey, imported.gridData);
      imported.gridData.systems.forEach((s) => {
        if (s.sysResult) universeCache.cacheLoadedSystem(s.id, s.sysResult);
      });
      setConfig(imported.config);
      setGridData(imported.gridData);
      setIsFromCache(true);
      setIsGeneratingSector(false);
      if (imported.empires) {
        const nextId = imported.activeEmpireId ?? (imported.empires[0]?.id || null);
        setEmpires(imported.empires);
        setActiveEmpireId(nextId);
        saveEmpiresForSector(imported.config.seed, imported.empires, nextId, imported.config.columns, imported.config.rows);
      }
      const firstSys = imported.gridData.systems[0] || null;
      setSelectedSystem(firstSys);
      setSelectedCoord(firstSys?.coord || null);
      setCachedSystemCount(universeCache.getLoadedSystemCount());
      toast({ tone: 'ok', title: `Imported "${imported.config.name}"` });
    },
    [setConfig, setGridData, setIsFromCache, setIsGeneratingSector, setEmpires, setActiveEmpireId, setSelectedSystem, setSelectedCoord, setCachedSystemCount]
  );

  const handleExportEmpires = useCallback(() => {
    void downloadEmpiresBackup(config.seed, activeCloudGalaxyId).then((src) => {
      toast({ tone: 'ok', title: src === 'cloud' ? 'Downloaded cloud empires backup' : 'Downloaded session empires backup' });
    });
  }, [config.seed, activeCloudGalaxyId]);

  const handleImportEmpiresFile = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (event) => {
        const content = event.target?.result as string;
        if (content && importEmpiresFromJSON(content)) {
          const loaded = loadEmpiresForSector(config.seed, config.columns, config.rows);
          setEmpires(loaded.empires);
          setActiveEmpireId(loaded.activeEmpireId);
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
    [config.seed, config.columns, config.rows, setEmpires, setActiveEmpireId]
  );

  return {
    isSectorEditMode, setIsSectorEditMode, isSystemEditorOpen, setIsSystemEditorOpen,
    systemToEdit, setSystemToEdit, isMovingSystem, setIsMovingSystem,
    handlePlaceNewSystem, handleDeleteSystem, handleMoveSystem, handleSaveEditedSystem,
    handleImportSector, handleExportEmpires, handleImportEmpiresFile,
  };
}
