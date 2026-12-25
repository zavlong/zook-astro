import { useState, useCallback, useEffect } from 'react';
import { SectorHexSystem } from '../../core/data/sectorData';
import { toast } from '../ui';
import { type SectorPresetKey, type SectorPreset } from './panels/SectorTopToolbar';
import { type AdjacentSectorDescriptor } from './generation/adjacentSectorsGen';

export function useSectorAppHandlers(options: {
  st: any;
  cam: any;
  showSectorExportModal: boolean;
  showPlaceInGalaxyModal: boolean;
  setShowNebulae: (v: boolean) => void;
  setHoveredAdjacentSector: (n: AdjacentSectorDescriptor | null) => void;
  onBackToGalaxy?: (targetCoord?: string) => void;
}) {
  const {
    st,
    cam,
    showSectorExportModal,
    showPlaceInGalaxyModal,
    setShowNebulae,
    setHoveredAdjacentSector,
    onBackToGalaxy,
  } = options;

  const [activePreset, setActivePreset] = useState<SectorPresetKey>('disk');
  const [searchCoord, setSearchCoord] = useState('');
  const [draftCols, setDraftCols] = useState(st.config.columns);
  const [draftRows, setDraftRows] = useState(st.config.rows);
  const [draftDensity, setDraftDensity] = useState(st.config.density);
  const [draftAge, setDraftAge] = useState(st.config.meanAge);
  const [draftAgeRange, setDraftAgeRange] = useState(st.config.ageRange ?? 3.5);
  const [draftAgeDistribution, setDraftAgeDistribution] = useState<'normal' | 'uniform'>(
    st.config.ageDistribution ?? 'normal'
  );
  const [draftFeh, setDraftFeh] = useState(st.config.metallicityMean);
  const [draftSeed, setDraftSeed] = useState(st.config.seed);
  const [draftHasNebula, setDraftHasNebula] = useState(st.config.hasNebula ?? false);

  useEffect(() => {
    setDraftCols(st.config.columns);
    setDraftRows(st.config.rows);
    setDraftDensity(st.config.density);
    setDraftAge(st.config.meanAge);
    setDraftAgeRange(st.config.ageRange ?? 3.5);
    setDraftAgeDistribution(st.config.ageDistribution ?? 'normal');
    setDraftFeh(st.config.metallicityMean);
    setDraftSeed(st.config.seed);
    setDraftHasNebula(st.config.hasNebula ?? false);
  }, [st.config]);

  const handleSelectAdjacentSector = useCallback(
    (neighbor: AdjacentSectorDescriptor) => {
      setHoveredAdjacentSector(null);
      st.setConfig((prev: any) => ({
        ...prev,
        seed: neighbor.seed,
        name: neighbor.name,
        coord: neighbor.coord,
        density: neighbor.density,
        meanAge: neighbor.meanAge,
        ageRange: neighbor.ageRange,
        ageDistribution: neighbor.ageDistribution,
        ageSigma:
          neighbor.ageDistribution === 'uniform'
            ? +(neighbor.ageRange / Math.sqrt(12)).toFixed(2)
            : +(neighbor.ageRange / 2.2).toFixed(2),
        metallicityMean: neighbor.metallicityMean,
        hasNebula: neighbor.hasNebula,
        galaxyColorHex: neighbor.colorHex,
        galaxyOpacity: neighbor.opacity,
      }));
      toast({ tone: 'ok', title: `Sector ${neighbor.coord} (${neighbor.name})` });
    },
    [st, setHoveredAdjacentSector]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
      if (st.isSystemEditorOpen || st.isEmpireModalOpen || showSectorExportModal || showPlaceInGalaxyModal) return;
      if (e.key === 'PageUp' || e.code === 'PageUp') {
        if (onBackToGalaxy) {
          e.preventDefault();
          cam.handleBackToGalaxyWithTransition();
        }
      } else if (e.key === 'PageDown' || e.code === 'PageDown') {
        const candidate = st.hoveredSystem || st.selectedSystem || st.gridData.systems[0];
        if (candidate) {
          e.preventDefault();
          cam.handleLaunchSystemGenerator(candidate);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [st, cam, showSectorExportModal, showPlaceInGalaxyModal, onBackToGalaxy]);

  const handleSelectPreset = useCallback(
    (preset: SectorPreset) => {
      setActivePreset(preset.id);
      if (preset.hasNebula) setShowNebulae(true);
      st.setConfig((prev: any) => ({
        ...prev,
        density: preset.density,
        meanAge: preset.meanAge,
        ageSigma: preset.ageSigma,
        metallicityMean: preset.metallicityMean,
        metallicitySigma: preset.metallicitySigma,
        hasNebula: Boolean(preset.hasNebula),
        coord: preset.coord,
        columns: preset.coord === '2525' ? Math.max(50, prev.columns) : prev.columns,
        rows: preset.coord === '2525' ? Math.max(50, prev.rows) : prev.rows,
        name: preset.coord === '2525' ? 'Sector 2525 (Galactic Nucleus)' : prev.name,
      }));
    },
    [st, setShowNebulae]
  );

  const handleApplyCustomGrid = useCallback(
    (
      newCols: number,
      newRows: number,
      newDensity: number,
      newAge: number,
      newAgeRange: number,
      newAgeDistribution: 'normal' | 'uniform',
      newFeh: number,
      newSeed: number,
      newHasNebula: boolean
    ) => {
      const clampedCols = Math.max(4, Math.min(100, Math.round(newCols)));
      const clampedRows = Math.max(4, Math.min(100, Math.round(newRows)));
      const clampedDensity = Math.max(0, Math.min(3.5, +newDensity.toFixed(2)));
      const clampedAge = Math.max(0.2, Math.min(12.8, +newAge.toFixed(2)));
      const clampedAgeRange = Math.max(0.5, Math.min(12.5, +newAgeRange.toFixed(2)));
      const clampedFeh = Math.max(-1.7, Math.min(0.5, +newFeh.toFixed(2)));
      const derivedSigma =
        newAgeDistribution === 'uniform'
          ? +(clampedAgeRange / Math.sqrt(12)).toFixed(2)
          : +(clampedAgeRange / 2.2).toFixed(2);
      if (newHasNebula) setShowNebulae(true);
      st.setConfig((prev: any) => ({
        ...prev,
        columns: clampedCols,
        rows: clampedRows,
        density: clampedDensity,
        meanAge: clampedAge,
        ageRange: clampedAgeRange,
        ageDistribution: newAgeDistribution,
        ageSigma: derivedSigma,
        metallicityMean: clampedFeh,
        seed: newSeed,
        hasNebula: newHasNebula,
      }));
    },
    [st, setShowNebulae]
  );

  const handleSearchSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!searchCoord.trim()) return;
      const q = searchCoord.trim().toLowerCase();
      const clean = q.padStart(4, '0');
      const match = st.gridData.systems.find(
        (s: SectorHexSystem) =>
          s.coord.toLowerCase() === q ||
          s.coord === clean ||
          s.name.toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q)
      );
      if (match) {
        st.setSelectedCoord(match.coord);
        st.setSelectedSystem(match);
        if (cam.containerRef.current) {
          const { clientWidth, clientHeight } = cam.containerRef.current;
          cam.setPan({ x: clientWidth / 2 - match.x * cam.zoom, y: clientHeight / 2 - match.y * cam.zoom });
        }
      }
    },
    [searchCoord, st, cam]
  );

  const handleSelectSystemClick = useCallback(
    (system: SectorHexSystem, shiftKey: boolean) => {
      if (st.isSpawnEmpireMode) {
        if (system.candidateHabitable) {
          st.setEmpireTargetSystem(system);
          st.setIsEmpireModalOpen(true);
          st.setIsSpawnEmpireMode(false);
        } else {
          toast({ tone: 'warn', title: 'No habitable worlds in this system' });
        }
        st.setSelectedSystem(system);
        st.setSelectedCoord(system.coord);
        return;
      }
      if (shiftKey) {
        st.handleClaimToggle(system);
        st.setSelectedSystem(system);
        st.setSelectedCoord(system.coord);
        return;
      }
      st.setSelectedSystem(system);
      st.setSelectedCoord(system.coord);
    },
    [st]
  );

  return {
    activePreset,
    searchCoord, setSearchCoord,
    draftCols, setDraftCols, draftRows, setDraftRows,
    draftDensity, setDraftDensity, draftAge, setDraftAge,
    draftAgeRange, setDraftAgeRange, draftAgeDistribution, setDraftAgeDistribution,
    draftFeh, setDraftFeh, draftSeed, setDraftSeed,
    draftHasNebula, setDraftHasNebula,
    handleSelectAdjacentSector, handleSelectPreset, handleApplyCustomGrid,
    handleSearchSubmit, handleSelectSystemClick,
  };
}
