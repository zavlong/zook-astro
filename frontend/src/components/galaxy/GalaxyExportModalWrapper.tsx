import React from 'react';
import type { GalaxyConfig, GalaxySectorHex } from '../../core/data/galaxyData';
import type { SectorHexGridData } from '../../core/data/sectorData';
import {
  loadEmpiresForSector,
  saveEmpiresForSector,
  type SectorEmpire,
} from '../../core/data/empireSession';
import type { ParsedSectorImportResult } from '../../core/api/architectApi';
import { universeCache } from '../../core/storage/universeCache';
import { toast } from '../ui';
import { SectorExportImportModal } from '../sector/SectorExportImportModal';
import { generateSector3DSceneData } from '../sector/generation/sector3DPointCloudGen';
import type { CompactGalaxyResult } from './useGalaxyCompactState';

interface GalaxyExportModalWrapperProps {
  isOpen: boolean;
  onClose: () => void;
  exportSectorGridData: SectorHexGridData | null;
  setExportSectorGridData: (g: SectorHexGridData) => void;
  galaxyMode: 'sectors' | 'compact';
  config: GalaxyConfig;
  selectedSector: GalaxySectorHex | null;
  compactGalaxy: CompactGalaxyResult | null;
  compactEmpireSeed: number;
  compactEmpires: SectorEmpire[];
  activeCompactEmpireId: string | null;
  setCompactEmpires: (e: SectorEmpire[]) => void;
  setActiveCompactEmpireId: (id: string | null) => void;
  setCompactGalaxy: (c: CompactGalaxyResult) => void;
  buildCompactSectorPayload: () => SectorHexGridData | null;
  onOpenAsSector?: (cfg: Partial<SectorHexGridData['config']>) => void;
}

export const GalaxyExportModalWrapper: React.FC<GalaxyExportModalWrapperProps> = ({
  isOpen,
  onClose,
  exportSectorGridData,
  setExportSectorGridData,
  galaxyMode,
  config,
  selectedSector,
  compactGalaxy,
  compactEmpireSeed,
  compactEmpires,
  activeCompactEmpireId,
  setCompactEmpires,
  setActiveCompactEmpireId,
  setCompactGalaxy,
  buildCompactSectorPayload,
  onOpenAsSector,
}) => {
  if (!isOpen || !exportSectorGridData) return null;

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
      isOpen={isOpen}
      onClose={onClose}
      gridData={exportSectorGridData}
      empires={loadedEmp.empires}
      activeEmpireId={loadedEmp.activeEmpireId}
      defaultFormat={isCompactExport ? 'stargen-sector' : undefined}
      title={isCompactExport ? 'Save Game Galaxy as Sector' : undefined}
      onOpenInSectorView={
        isCompactExport && onOpenAsSector
          ? () => {
              const sectorGrid = exportSectorGridData || buildCompactSectorPayload();
              if (!sectorGrid) return;
              onClose();
              onOpenAsSector(sectorGrid.config);
            }
          : undefined
      }
      onImportSector={(imported: ParsedSectorImportResult) => {
        if (isCompactExport && imported.empires) {
          const nextId = imported.activeEmpireId ?? (imported.empires[0]?.id || null);
          setCompactEmpires(imported.empires);
          setActiveCompactEmpireId(nextId);
          saveEmpiresForSector(
            compactEmpireSeed,
            imported.empires,
            nextId,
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
        const finalGrid: SectorHexGridData = {
          ...imported.gridData,
          config: { ...imported.config, coord: targetCoord, seed: targetSeed },
        };
        const secKey = universeCache.getSectorCacheKey(targetSeed, targetCoord);
        universeCache.cacheLoadedSector(secKey, finalGrid);
        finalGrid.systems.forEach((s) => {
          if (s.sysResult) universeCache.cacheLoadedSystem(s.id, s.sysResult);
        });
        if (isCompactExport) {
          setCompactGalaxy({ gridData: finalGrid, sceneData: generateSector3DSceneData(finalGrid) });
        }
        setExportSectorGridData(finalGrid);
        toast({ tone: 'ok', title: `Imported Sector "${finalGrid.config.name}"` });
      }}
    />
  );
};
