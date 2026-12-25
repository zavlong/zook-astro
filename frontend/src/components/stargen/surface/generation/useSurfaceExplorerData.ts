/**
 * Data synthesis & backend API hydration hook for PlanetarySurfaceExplorer.
 */

import { useEffect, useMemo, useState } from 'react';
import type { RealisticPlanetBody, RealisticPlanetaryZone } from '../../../../core/data/starSystemData';
import { resolveHostStarForBody } from '../../../../core/data/starSystemHelpers';
import type { RealisticMoon, RealisticStarNode } from '../../../../types/astrophysics';
import type { PlanetaryEcosystemSummary, PlanetaryFungiSummary } from '../../../../core/data/botanicalSpecimenData';
import { surfaceApi } from '../../../../core/api/surfaceApi';
import {
  generatePlanetarySurfaceModel,
  getCachedPlanetarySurfaceModel,
  type PlanetarySurfaceModel,
  type SurfacePointTelemetry,
} from '../surfaceGenMath';
import { getPlanetaryGoldbergGrid, type PlanetaryGoldbergGrid } from '../goldbergTileGrid';
import {
  buildPixelEncodedSurfaceBuffer,
  extractPixelBiomePlanetContext,
  type PixelBiomePlanetContext,
} from '../pixelBiomeBackup';

export function useSurfaceExplorerData(params: {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  zone: RealisticPlanetaryZone;
  stars: RealisticStarNode[];
  selectedCoords: { lat: number; lon: number };
  needsGoldbergGrid: boolean;
}) {
  const { planet, moon, zone, stars, selectedCoords, needsGoldbergGrid } = params;

  const [surfaceModel, setSurfaceModel] = useState<PlanetarySurfaceModel | null>(() =>
    getCachedPlanetarySurfaceModel(planet, moon, zone, stars)
  );
  const [goldbergGrid, setGoldbergGrid] = useState<PlanetaryGoldbergGrid | null>(null);
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(
    () => !getCachedPlanetarySurfaceModel(planet, moon, zone, stars)
  );
  const [synthesisStage, setSynthesisStage] = useState<string>(
    'Synthesizing spherical topography & pixel biomes...'
  );

  useEffect(() => {
    const currentCached = getCachedPlanetarySurfaceModel(planet, moon, zone, stars);
    if (currentCached && surfaceModel === currentCached) {
      setIsSynthesizing(false);
      return;
    }

    let isCancelled = false;
    setIsSynthesizing(true);
    setGoldbergGrid(null);
    setSynthesisStage('Synthesizing spherical topography & pixel biomes...');

    const timer = setTimeout(() => {
      requestAnimationFrame(() => {
        if (isCancelled) return;
        setSynthesisStage('Encoding planetary biomes into surface pixels...');
        requestAnimationFrame(() => {
          if (isCancelled) return;
          try {
            const model = currentCached || generatePlanetarySurfaceModel(planet, moon, zone, stars);
            if (!isCancelled) {
              setSurfaceModel(model);
              setIsSynthesizing(false);
            }
          } catch (e) {
            console.error('Failed to synthesize planetary surface:', e);
            if (!isCancelled) setIsSynthesizing(false);
          }
        });
      });
    }, 25);

    surfaceApi
      .fetchSurfaceModelCached({ planet, moon, zone, stars })
      .then((res) => {
        if (isCancelled || !res?.telemetry) return;
        setSurfaceModel((prev) => (prev ? { ...prev, ...res.telemetry } : prev));
      })
      .catch(() => {});

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [planet, moon, zone, stars, surfaceModel]);

  useEffect(() => {
    if (!needsGoldbergGrid || !surfaceModel || goldbergGrid) return;
    const rafId = requestAnimationFrame(() => {
      try {
        setGoldbergGrid(getPlanetaryGoldbergGrid(surfaceModel, planet, moon));
      } catch (e) {
        console.error('Failed to build optional Goldberg tile grid:', e);
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [needsGoldbergGrid, surfaceModel, goldbergGrid, planet, moon]);

  const pixelBiomeContext = useMemo<PixelBiomePlanetContext | null>(
    () => (surfaceModel ? extractPixelBiomePlanetContext(planet, surfaceModel, moon, zone, stars) : null),
    [planet, surfaceModel, moon, zone, stars]
  );

  const pixelBiomeBuffer = useMemo(
    () => (surfaceModel ? buildPixelEncodedSurfaceBuffer(surfaceModel, { embedLsbTag: true }) : null),
    [surfaceModel]
  );

  const hostStarTeff = useMemo(
    () => surfaceModel?.starTeff || resolveHostStarForBody(planet, zone, stars).starTeff,
    [surfaceModel, planet, zone, stars]
  );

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
    if (!surfaceModel) return;
    let cancelled = false;
    const coveragePct =
      (moon ? moon.hydrosphere?.coveragePct : planet.hydrosphere?.coveragePct) ??
      (surfaceModel.hasLiquid ? 70 : 0);
    const hasLand = surfaceModel.hasLiquid ? coveragePct < 100 && !surfaceModel.isNoSurface : true;
    const surfaceTempK =
      (moon ? moon.surfaceTempK : planet.surfaceTempK) ??
      (surfaceModel.temperatureGrid ? surfaceModel.temperatureGrid[180 * 180 + 90] : undefined);

    surfaceApi
      .fetchXenobiologyCached({
        seed: surfaceModel.seed,
        hasBiosphere: surfaceModel.hasBiosphere,
        biosphereDescription: (moon ? moon.hydrosphere?.biosphere : planet.hydrosphere?.biosphere) || undefined,
        starTeff: hostStarTeff,
        gravityG: moon ? moon.gravityG : planet.gravityG,
        pressureBar: moon ? moon.pressureBar : planet.pressureBar,
        solventKey:
          surfaceModel.seaPalette?.solventKey ||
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

  const [serverSelectedPoint, setServerSelectedPoint] = useState<SurfacePointTelemetry | null>(null);
  useEffect(() => {
    let cancelled = false;
    surfaceApi
      .sampleSurfacePoints({ planet, moon, zone, stars, lat: selectedCoords.lat, lon: selectedCoords.lon })
      .then((res) => {
        if (!cancelled && res.samples?.[0]) setServerSelectedPoint(res.samples[0]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [planet, moon, zone, stars, selectedCoords.lat, selectedCoords.lon]);

  return {
    surfaceModel,
    goldbergGrid,
    isSynthesizing,
    synthesisStage,
    pixelBiomeContext,
    pixelBiomeBuffer,
    hostStarTeff,
    ecosystem,
    fungiEcosystem,
    serverSelectedPoint,
  };
}
