/**
 * Zero-grid surface metadata, ecosystem API hydration, and lazy GPU Goldberg
 * grid hook for `PlanetarySurfaceExplorer`.
 */

import { useEffect, useMemo, useState } from 'react';
import type { RealisticPlanetBody, RealisticPlanetaryZone } from '../../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../../types/astrophysics';
import type { PlanetaryEcosystemSummary, PlanetaryFungiSummary } from '../../../../core/data/botanicalSpecimenData';
import { surfaceApi } from '../../../../core/api/surfaceApi';
import type { PlanetParams, PlanetVisualPalette } from '../../../../core/rendering/webgpu/planetGen';
import { derivePlanetarySurfaceMetadata } from '../surfaceGenMath';
import { buildPlanetaryGoldbergGridFromGpu, type PlanetaryGoldbergGrid } from '../goldbergTileGrid';

export function useSurfaceExplorerData(params: {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  zone: RealisticPlanetaryZone;
  stars: RealisticStarNode[];
  planetParams: PlanetParams;
  visualPalette: PlanetVisualPalette;
  needsGoldbergGrid: boolean;
}) {
  const { planet, moon, zone, stars, planetParams, visualPalette, needsGoldbergGrid } = params;

  // Stage 4: Pure O(1) metadata derivation (<0.1 ms, zero CPU pixel arrays, zero delays)
  const surfaceModel = useMemo(
    () => derivePlanetarySurfaceMetadata(planet, moon, zone, stars),
    [planet, moon, zone, stars]
  );

  const [goldbergGrid, setGoldbergGrid] = useState<PlanetaryGoldbergGrid | null>(null);
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(false);
  const [synthesisStage, setSynthesisStage] = useState<string>('Sampling GPU tile grid...');

  useEffect(() => {
    setGoldbergGrid(null);
  }, [planetParams.planetSeed]);

  useEffect(() => {
    if (!needsGoldbergGrid || goldbergGrid) return;
    let cancelled = false;
    setIsSynthesizing(true);
    setSynthesisStage('Sampling GPU surface elevation & biomes...');
    buildPlanetaryGoldbergGridFromGpu(surfaceModel, planetParams, visualPalette, planet, moon)
      .then((grid) => {
        if (!cancelled) {
          setGoldbergGrid(grid);
          setIsSynthesizing(false);
        }
      })
      .catch((e) => {
        console.error('Failed to build GPU Goldberg tile grid:', e);
        if (!cancelled) setIsSynthesizing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [needsGoldbergGrid, goldbergGrid, surfaceModel, planetParams, visualPalette, planet, moon]);

  const hostStarTeff = surfaceModel.starTeff;

  const [ecosystem, setEcosystem] = useState<PlanetaryEcosystemSummary>({
    hasPlantLife: false,
    isMulticellular: false,
    dominantPigment: 'None',
    dominantPigmentHex: '#64748b',
    photosynthesisType: 'None',
    biochemistrySolvent: 'None',
    structuralBase: 'None',
    canopyHeightRangeM: { min: 0, max: 0 },
    totalSpeciesCount: 0,
    diversityTier: 'Sterile',
    summaryText: 'Loading indigenous flora catalog...',
    speciesList: [],
  });
  const [fungiEcosystem, setFungiEcosystem] = useState<PlanetaryFungiSummary>({
    hasFungi: false,
    isMulticellular: false,
    dominantTrophicType: 'None',
    dominantPolymer: 'None',
    totalSpeciesCount: 0,
    diversityTier: 'Sterile',
    summaryText: 'Loading indigenous mycota catalog...',
    speciesList: [],
  });

  useEffect(() => {
    let cancelled = false;
    const coveragePct =
      (moon ? moon.hydrosphere?.coveragePct : planet.hydrosphere?.coveragePct) ??
      (surfaceModel.hasLiquid ? 70 : 0);
    const hasLand = surfaceModel.hasLiquid ? coveragePct < 100 && !surfaceModel.isNoSurface : true;
    const surfaceTempK = (moon ? moon.surfaceTempK : planet.surfaceTempK) ?? 288;

    surfaceApi
      .fetchXenobiologyCached({
        seed: surfaceModel.seed,
        hasBiosphere: surfaceModel.hasBiosphere,
        biosphereDescription: (moon ? moon.hydrosphere?.biosphere : planet.hydrosphere?.biosphere) || undefined,
        starTeff: hostStarTeff,
        gravityG: moon ? moon.gravityG : planet.gravityG,
        pressureBar: moon ? moon.pressureBar : planet.pressureBar,
        solventKey:
          surfaceModel.seaPalette.solventKey ||
          (moon ? moon.hydrosphere?.solvent : planet.hydrosphere?.solvent) ||
          'H2O',
        hasLiquid: surfaceModel.hasLiquid,
        hasLand,
        coveragePct,
        surfaceTempK,
        planet,
        moon,
        zone,
        stars,
      })
      .then((res) => {
        if (cancelled) return;
        if (res.flora) setEcosystem(res.flora);
        if (res.fungi) setFungiEcosystem(res.fungi);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [surfaceModel, planet, moon, zone, stars, hostStarTeff]);

  return {
    surfaceModel,
    goldbergGrid,
    isSynthesizing,
    synthesisStage,
    hostStarTeff,
    ecosystem,
    fungiEcosystem,
  };
}
