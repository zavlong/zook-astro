import { useState, useCallback, useEffect } from 'react';
import type { GalaxySectorHex } from '../../core/data/galaxyData';
import type { SectorHexGridData, SectorHexSystem } from '../../core/data/sectorData';
import { saveEmpiresForSector, type SectorEmpire } from '../../core/data/empireSession';
import { sectorsApi } from '../../core/api/sectorsApi';
import { universeCache } from '../../core/storage/universeCache';
import { toast } from '../ui';

export function useGalaxyActions(options: {
  state: any;
  cam2D: any;
  galaxyMode: 'sectors' | 'compact';
  showSavedGalaxiesModal: boolean;
  showImageModal: boolean;
  setExportSectorGridData: (g: SectorHexGridData | null) => void;
  setShowSectorExportModal: (v: boolean) => void;
}) {
  const {
    state,
    cam2D,
    galaxyMode,
    showSavedGalaxiesModal,
    showImageModal,
    setExportSectorGridData,
    setShowSectorExportModal,
  } = options;

  const [searchCoord, setSearchCoord] = useState('');
  const [isEditingSectorName, setIsEditingSectorName] = useState(false);
  const [sectorNameDraft, setSectorNameDraft] = useState('');

  useEffect(() => {
    if (state.selectedSector) {
      setSectorNameDraft(
        state.customSectorNames[state.selectedSector.coord] || state.selectedSector.name
      );
      setIsEditingSectorName(false);
    }
  }, [state.selectedSector?.coord, state.customSectorNames]);

  const handleSaveSectorName = useCallback(() => {
    if (!state.selectedSector) return;
    const finalName = sectorNameDraft.trim() || state.selectedSector.name;
    universeCache.setSectorNameForSeed(state.config.seed, state.selectedSector.coord, finalName);
    state.setCustomSectorNames(universeCache.getSectorNamesForSeed(state.config.seed));
    if (state.activeCloudGalaxyId) {
      void sectorsApi
        .getGalaxySectorByCoord(state.activeCloudGalaxyId, state.selectedSector.coord)
        .then((bundle) => sectorsApi.renameSector(bundle.sector.id, finalName))
        .catch(() => {});
    }
    setIsEditingSectorName(false);
  }, [state, sectorNameDraft]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isSave = (e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S');
      const isNav = e.key === 'PageDown' || e.code === 'PageDown';
      if (!isSave && !isNav) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (isSave) {
        e.preventDefault();
        state.handleSaveCurrentGalaxy();
        return;
      }
      if (showSavedGalaxiesModal || showImageModal) return;
      e.preventDefault();
      const candidate =
        state.hoveredSector ||
        state.selectedSector ||
        state.galaxyData.sectors.find((s: GalaxySectorHex) => s.col === 25 && s.row === 25) ||
        state.galaxyData.sectors[0];
      if (candidate) cam2D.handleTriggerEnterSector(candidate);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showSavedGalaxiesModal, showImageModal, state, cam2D]);

  const handleSearchSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const raw = searchCoord.trim();
      if (!raw) return;
      if (galaxyMode === 'compact' && state.compactGalaxy) {
        const lower = raw.toLowerCase();
        const padded = /^\d+$/.test(raw) ? raw.padStart(4, '0') : '';
        const sysMatch = state.compactGalaxy.gridData.systems.find(
          (s: SectorHexSystem) =>
            (padded && s.coord === padded) || s.name.toLowerCase().includes(lower)
        );
        if (sysMatch) {
          state.setSelectedCompactSystem(sysMatch);
          if (cam2D.containerRef.current) {
            const { clientWidth, clientHeight } = cam2D.containerRef.current;
            cam2D.setPan({
              x: clientWidth / 2 - sysMatch.x * cam2D.zoom,
              y: clientHeight / 2 - sysMatch.y * cam2D.zoom,
            });
          }
        }
        return;
      }
      const clean = raw.padStart(4, '0');
      const match = state.galaxyData.sectors.find((s: GalaxySectorHex) => s.coord === clean);
      if (match) {
        state.setSelectedSector(match);
        const { cx, cy } = cam2D.getHexCenter(match.col, match.row);
        if (cam2D.containerRef.current) {
          const { clientWidth, clientHeight } = cam2D.containerRef.current;
          cam2D.setPan({
            x: clientWidth / 2 - cx * cam2D.zoom,
            y: clientHeight / 2 - cy * cam2D.zoom,
          });
        }
      }
    },
    [searchCoord, galaxyMode, state, cam2D]
  );

  const handleStartSpawnCompactEmpire = useCallback(() => {
    if (state.selectedCompactSystem && state.selectedCompactSystem.candidateHabitable) {
      state.setCompactEmpireTargetSystem(state.selectedCompactSystem);
      state.setIsCompactEmpireModalOpen(true);
      state.setIsSpawnCompactEmpireMode(false);
    } else {
      state.setIsSpawnCompactEmpireMode((prev: boolean) => {
        const next = !prev;
        if (next) toast({ tone: 'neutral', title: 'Select a habitable star system to spawn empire' });
        return next;
      });
    }
  }, [state]);

  const handleFoundCompactEmpire = useCallback(
    (newEmpire: SectorEmpire) => {
      state.setCompactEmpires((prev: SectorEmpire[]) => [
        ...prev.map((emp) => ({
          ...emp,
          claimedSystemIds: emp.claimedSystemIds.filter((id) => id !== newEmpire.homeworldSystemId),
        })),
        newEmpire,
      ]);
      state.setActiveCompactEmpireId(newEmpire.id);
      state.setIsSpawnCompactEmpireMode(false);
      toast({
        tone: 'ok',
        title: `Founded ${newEmpire.name}`,
        description: 'Shift+Click stars to expand territory.',
      });
    },
    [state]
  );

  const handleCompactClaimToggle = useCallback(
    (system: SectorHexSystem) => {
      if (!state.activeCompactEmpire) {
        toast({ tone: 'warn', title: 'Spawn or select an active empire first' });
        return;
      }
      const owner = state.compactEmpireMap.get(system.id);
      if (owner && owner.id === state.activeCompactEmpire.id) {
        if (system.id === state.activeCompactEmpire.homeworldSystemId) {
          toast({ tone: 'warn', title: 'Cannot unclaim capital homeworld' });
          return;
        }
        state.setCompactEmpires((prev: SectorEmpire[]) =>
          prev.map((emp) =>
            emp.id === state.activeCompactEmpire.id
              ? { ...emp, claimedSystemIds: emp.claimedSystemIds.filter((id) => id !== system.id) }
              : emp
          )
        );
      } else {
        state.setCompactEmpires((prev: SectorEmpire[]) =>
          prev.map((emp) =>
            emp.id === state.activeCompactEmpire.id
              ? { ...emp, claimedSystemIds: Array.from(new Set([...emp.claimedSystemIds, system.id])) }
              : { ...emp, claimedSystemIds: emp.claimedSystemIds.filter((id) => id !== system.id) }
          )
        );
        toast({ tone: 'ok', title: `Claimed ${system.name} for ${state.activeCompactEmpire.name}` });
      }
    },
    [state]
  );

  const handleSelectCompactSystem = useCallback(
    (system: SectorHexSystem, shiftKey: boolean) => {
      if (state.isSpawnCompactEmpireMode) {
        state.setSelectedCompactSystem(system);
        if (system.candidateHabitable) {
          state.setCompactEmpireTargetSystem(system);
          state.setIsCompactEmpireModalOpen(true);
          state.setIsSpawnCompactEmpireMode(false);
        } else {
          toast({ tone: 'warn', title: 'No habitable worlds in this system' });
        }
        return;
      }
      if (shiftKey) {
        handleCompactClaimToggle(system);
        state.setSelectedCompactSystem(system);
        return;
      }
      state.setSelectedCompactSystem(system);
    },
    [state, handleCompactClaimToggle]
  );

  const buildCompactSectorPayload = useCallback((): SectorHexGridData | null => {
    if (!state.compactGalaxy) return null;
    const baseName = state.config.name || `Galaxy #${state.config.seed}`;
    return {
      ...state.compactGalaxy.gridData,
      config: {
        ...state.compactGalaxy.gridData.config,
        seed: state.compactEmpireSeed,
        name: `${baseName} (Game Sector)`,
        coord: undefined,
      },
    };
  }, [state.compactGalaxy, state.config.name, state.config.seed, state.compactEmpireSeed]);

  const handleSaveCompactAsSector = useCallback(() => {
    const sectorGrid = buildCompactSectorPayload();
    if (!sectorGrid) return;
    const secKey = universeCache.getSectorCacheKey(sectorGrid.config.seed, sectorGrid.config.coord);
    universeCache.cacheLoadedSector(secKey, sectorGrid);
    for (const sys of sectorGrid.systems) {
      if (sys.sysResult) universeCache.cacheLoadedSystem(sys.id, sys.sysResult);
    }
    saveEmpiresForSector(
      sectorGrid.config.seed,
      state.compactEmpires,
      state.activeCompactEmpireId,
      sectorGrid.config.columns,
      sectorGrid.config.rows
    );
    state.setSaveCatalogVersion((v: number) => v + 1);
    setExportSectorGridData(sectorGrid);
    setShowSectorExportModal(true);
  }, [buildCompactSectorPayload, state, setExportSectorGridData, setShowSectorExportModal]);

  return {
    searchCoord, setSearchCoord,
    isEditingSectorName, setIsEditingSectorName,
    sectorNameDraft, setSectorNameDraft,
    handleSaveSectorName, handleSearchSubmit,
    handleStartSpawnCompactEmpire, handleFoundCompactEmpire,
    handleCompactClaimToggle, handleSelectCompactSystem,
    buildCompactSectorPayload, handleSaveCompactAsSector,
  };
}
