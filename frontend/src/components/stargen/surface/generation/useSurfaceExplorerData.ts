/**
 * Zero-grid surface metadata & ecosystem API hydration hook for `PlanetarySurfaceExplorer`.
 *
 * Stage 5: Close-up Overview & First-Person terrain run directly on GPU via
 * `samplePlanet(dir3D, p)` — no Goldberg tile grid synthesis is required.
 */

import { useEffect, useMemo, useState } from 'react';
import type { RealisticPlanetBody, RealisticPlanetaryZone } from '../../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../../types/astrophysics';
import type { PlanetaryEcosystemSummary, PlanetaryFungiSummary } from '../../../../core/data/botanicalSpecimenData';
import { surfaceApi } from '../../../../core/api/surfaceApi';
import { derivePlanetarySurfaceMetadata } from '../surfaceGenMath';

export function useSurfaceExplorerData(params: {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  zone: RealisticPlanetaryZone;
  stars: RealisticStarNode[];
}) {
  const { planet, moon, zone, stars } = params;

  const surfaceModel = useMemo(
    () => derivePlanetarySurfaceMetadata(planet, moon, zone, stars),
    [planet, moon, zone, stars]
  );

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
    hostStarTeff,
    ecosystem,
    fungiEcosystem,
  };
}
