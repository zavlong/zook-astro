/**
 * Top-level cached planetary surface model generator orchestrating context initialization,
 * topography/storms Pass 1, climate/biomes Pass 2, smoothing/feathering, and sky synthesis.
 */

import type { RealisticPlanetBody, RealisticPlanetaryZone } from '../../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../../types/astrophysics';
import {
  computeSurfaceModelCacheKey,
  iconSurfaceModelCache,
  surfaceModelCache,
  type PlanetarySurfaceModel,
} from '../data/surfaceModelData';
import { deriveAtmosphericSkyColors } from './surfaceAtmospherePalette';
import { initSurfaceModelContext } from './surfaceModelContext';
import { runSurfaceModelTerrainPass } from './surfaceModelPass1';
import { runSurfaceModelBiomesAndCloudsPass } from './surfaceModelBiomesPass';
import {
  buildMoonsInSky,
  runBiomeSmoothingAndColorFeathering,
} from './surfaceModelPostProcess';

/**
 * Builds (or retrieves from cache) the complete planetary surface model including topography,
 * biomes, climate grid, volcanoes, cloud/atmosphere layer, and sky horizon parameters.
 */
export function generatePlanetarySurfaceModel(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  zone?: RealisticPlanetaryZone | null,
  stars?: RealisticStarNode[] | null,
  iconFastMode = false
): PlanetarySurfaceModel {
  const cacheKey = computeSurfaceModelCacheKey(planet, moon, zone, stars);
  const cached = surfaceModelCache.get(cacheKey);
  if (cached) return cached;
  if (iconFastMode) {
    const cachedIcon = iconSurfaceModelCache.get(cacheKey);
    if (cachedIcon) return cachedIcon;
  }

  const ctx = initSurfaceModelContext(planet, moon, zone, stars, iconFastMode);
  const allElevations = runSurfaceModelTerrainPass(ctx);
  const { weatherRegime, effectiveHasLiquid, meltwaterPatchCount } =
    runSurfaceModelBiomesAndCloudsPass(ctx, allElevations);
  runBiomeSmoothingAndColorFeathering(ctx);

  const skyColors = deriveAtmosphericSkyColors(
    ctx.activeBody.pressureBar,
    ctx.activeBody.gases || {},
    ctx.isGasGiant,
    ctx.isSupercritical,
    ctx.isMoltenWorld,
    ctx.starTeff
  );
  const moonsInSky = buildMoonsInSky(ctx);
  const ringSys = planet.ringSystem;
  const hasRings = Boolean(!ctx.isMoon && ringSys);

  const model: PlanetarySurfaceModel = {
    seed: ctx.seed,
    isGasGiant: ctx.isGasGiant,
    isIceGiant: ctx.isIceGiant,
    isSupercritical: ctx.isSupercritical,
    isNoSurface: ctx.isNoSurface,
    isIcyWorld: ctx.isIcyWorld,
    isMoltenWorld: ctx.isMoltenWorld,
    hasActiveGeology: ctx.hasActiveGeology,
    hasBiosphere: ctx.hasBiosphere,
    isMulticellularLife: ctx.isMulticellularLife,
    isUnicellularOnly: ctx.isUnicellularOnly,
    hasWaterLife: ctx.hasWaterLife,
    floraPalette: ctx.floraPalette,
    compositionPalette: ctx.compositionPalette,
    hasLiquid: effectiveHasLiquid,
    seaLevelNormalized: ctx.seaLevelNormalized,
    minElevationKm: ctx.minElevKm,
    maxElevationKm: ctx.maxElevKm,
    hypsometry: ctx.hypsometry,
    temperatureGrid: ctx.temperatureGrid,
    moistureGrid: ctx.moistureGrid,
    biomeGrid: ctx.biomeGrid,
    blendedLandRgb: ctx.blendedLandRgb,
    craterGrid: ctx.craterGrid,
    craterProminence: ctx.craterProminence,
    fractureGrid: ctx.fractureGrid,
    volcanoGrid: ctx.volcanoGrid,
    volcanoCount: ctx.volcanoes.length,
    cloudGrid: ctx.cloudGrid,
    cloudOpacity: ctx.cloudOpacity,
    weatherRegime,
    axialTiltDeg: ctx.rawAxialTiltDeg,
    effectiveObliquityDeg: ctx.obliquityProfile.effectiveObliquityDeg,
    climateRegime: ctx.obliquityProfile.climateRegime,
    isInvertedInsolation: ctx.obliquityProfile.isInvertedInsolation,
    atmospherePalette: ctx.atmospherePalette,
    tectonicPlateGrid: ctx.tectonicPlateGrid,
    platesCount: ctx.platesCount,
    solvent:
      ctx.isMoltenWorld && effectiveHasLiquid
        ? 'Silicate Magma'
        : meltwaterPatchCount > 0 && (!ctx.hydro?.solvent || ctx.hydro.solvent === 'None')
        ? 'H2O'
        : ctx.hydro?.solvent || 'None',
    solventColorHex: ctx.seaPalette.horizonTopHex,
    seaPalette: ctx.seaPalette,
    skyColorHex: skyColors.zenith,
    skyHorizonHex: skyColors.horizon,
    starAngularDiameterDeg: ctx.starAngularDiameterDeg,
    starColorHex: ctx.star.colorHex || '#fff4e6',
    starTeff: ctx.starTeff,
    ambientIllumination: Math.min(1.0, Math.max(0.1, (zone?.a_in || 1) / (planet.a || 1))),
    hasRings,
    ringInnerRp: ringSys?.innerRadiusRp || 1.25,
    ringOuterRp: ringSys?.outerRadiusRp || 2.1,
    ringColorHex: ringSys?.compositionLabel?.includes('Ice') ? '#dbeafe' : '#ca8a04',
    ringTau: ringSys?.opticalDepth || 0.45,
    moonsInSky,
  };

  if (iconFastMode) {
    if (iconSurfaceModelCache.size > 240) {
      iconSurfaceModelCache.clear();
    }
    iconSurfaceModelCache.set(cacheKey, model);
  } else {
    if (surfaceModelCache.size > 120) {
      surfaceModelCache.clear();
    }
    surfaceModelCache.set(cacheKey, model);
  }
  return model;
}
