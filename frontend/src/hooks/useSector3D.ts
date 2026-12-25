import { useCallback, useEffect, useState } from 'react';
import type { FilterCategory, SectorConfiguration, StarSystem, ActiveAppMode } from '../types/astrophysics';
import { generateSectorStars } from '../core/generation/sector';
import { calculateStellarEvolution } from '../core/astrophysics/evolution';
import { getStarColorRGB } from '../core/astrophysics/colors';
import { yieldToMainThread } from '../components/ui/GenerationLoadingOverlay';

export const MORPHOLOGY_LABELS: Record<string, string> = {
  disk: 'Thin Disk',
  core: 'Globular Core',
  cluster: 'Open Cluster',
  halo: 'Galactic Halo',
};

/** State + handlers for the 3D Sector Sim sandbox (extracted verbatim from App.tsx). */
export function useSector3D(activeApp: ActiveAppMode) {
  const [config, setConfig] = useState<SectorConfiguration>({
    starCount: 1000,
    morphology: 'disk',
    meanAgeGyr: 4.5,
    ageSigmaGyr: 1.5,
    metallicityDex: 0.0,
    radiusLy: 120,
    seed: 4289,
  });
  const [stars, setStars] = useState<StarSystem[]>([]);
  const [selectedStar, setSelectedStar] = useState<StarSystem | null>(null);
  const [selectedPlanetIndex, setSelectedPlanetIndex] = useState<number>(0);
  const [activeFilter, setActiveFilter] = useState<FilterCategory>('all');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);

  const handleRegenerate = useCallback(
    async (currentConfig: SectorConfiguration = config) => {
      setIsGenerating(true);
      await yieldToMainThread();
      const generated = generateSectorStars(currentConfig);
      setStars(generated);
      // Default to a 1.0 M_sun Solar analog if present
      const solAnalog = generated.find(
        (s) => s.progenitorMass >= 0.98 && s.progenitorMass <= 1.05 && !s.starState.isRemnant
      );
      setSelectedStar(solAnalog || generated[0] || null);
      setSelectedPlanetIndex(0);
      setIsGenerating(false);
    },
    [config]
  );

  // Synthesize the 1,000-star 3D sector on demand when entering the 3D Sector view
  useEffect(() => {
    if (activeApp === 'sector-3d' && stars.length === 0) {
      void handleRegenerate(config);
    }
  }, [activeApp, stars.length, config, handleRegenerate]);

  const handleChangeConfig = (newCfg: SectorConfiguration) => {
    setConfig(newCfg);
    void handleRegenerate(newCfg);
  };

  const handleNewSeed = () => {
    const newSeed = Math.floor(Math.random() * 90000) + 1000;
    handleChangeConfig({ ...config, seed: newSeed });
  };

  // Live timeline scrubbing
  const handleScrubProgress = (progressPct: number) => {
    if (!selectedStar) return;
    const newStarState = calculateStellarEvolution(selectedStar.progenitorMass, progressPct);
    const updatedStar: StarSystem = {
      ...selectedStar,
      progressPct,
      starState: newStarState,
      colorData: getStarColorRGB(newStarState.Teff, newStarState.phase),
    };
    setSelectedStar(updatedStar);
    setStars((prev) => prev.map((s) => (s.id === updatedStar.id ? updatedStar : s)));
  };

  // Find random interesting target
  const handleRandomTarget = () => {
    if (stars.length === 0) return;
    const interesting = stars.filter(
      (s) => s.hasHZPlanet || s.colorData.cat === 'ob' || s.starState.isRemnant
    );
    const pool = interesting.length > 0 ? interesting : stars;
    setSelectedStar(pool[Math.floor(Math.random() * pool.length)]);
    setSelectedPlanetIndex(0);
  };

  const selectStar = (s: StarSystem | null) => {
    setSelectedStar(s);
    setSelectedPlanetIndex(0);
  };

  /** Push an externally generated system (StarGen → "Inspect in 3D") to the front. */
  const injectStar = (starSys: StarSystem) => {
    setStars((prev) => [starSys, ...prev.filter((s) => s.id !== starSys.id)]);
    selectStar(starSys);
  };

  return {
    config,
    stars,
    selectedStar,
    selectedPlanetIndex,
    setSelectedPlanetIndex,
    activeFilter,
    setActiveFilter,
    isGenerating,
    morphologyLabel: MORPHOLOGY_LABELS[config.morphology] || 'Sector',
    handleRegenerate,
    handleChangeConfig,
    handleNewSeed,
    handleScrubProgress,
    handleRandomTarget,
    selectStar,
    injectStar,
  };
}

export type Sector3DState = ReturnType<typeof useSector3D>;
