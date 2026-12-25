/**
 * Shared types and prompt request builders for AiImageGenModal.
 */

import type {
  AiAspectRatio,
  PromptPreviewRequest,
  SpeciesImageStyle,
  SurfaceImageStyle,
} from '../../../core/api/aiMediaApi';
import type { SpecimenSpecies } from '../../../core/data/botanicalSpecimenData';

export type AiImageTarget =
  | {
      type: 'species';
      species: SpecimenSpecies;
      planetName?: string;
      starTeff?: number;
      gravityG?: number;
      pressureBar?: number | null;
      solventKey?: string;
    }
  | {
      type: 'surface';
      planetName: string;
      planetClass: string;
      biomeName?: string;
      secondaryBiomeName?: string;
      elevationMeters?: number;
      temperatureK?: number;
      pressureBar?: number | null;
      solventKey?: string;
      liquidCoveragePct?: number;
      cloudCoveragePct?: number;
      hasBiosphere?: boolean;
      biosphereSummary?: string;
      hostStarTeff?: number;
      starColorHex?: string;
      timeOfDay?: string;
      isTidallyLocked?: boolean;
    };

export function buildFallbackPrompt(
  target: AiImageTarget,
  speciesStyle: SpeciesImageStyle,
  surfaceStyle: SurfaceImageStyle
): string {
  if (target.type === 'species') {
    const s = target.species;
    return speciesStyle === 'botanical-plate'
      ? `Archival botanical monograph plate of ${s.commonName} (${s.scientificName}) from ${target.planetName || 'an exoplanet'}, ${s.growthForm}, ${s.pigmentName} (${s.pigmentColorHex}).`
      : `Macro field photograph of ${s.commonName} (${s.scientificName}) on ${target.planetName || 'an exoplanet'}, ${s.growthForm}, ${s.pigmentName}.`;
  }
  return `${surfaceStyle === 'first-person-4-3' ? 'First-person rover view' : 'Wide landscape vista'} on ${target.planetName} (${target.planetClass}), ${target.biomeName || 'alien terrain'}.`;
}

export function getFallbackAspectRatio(
  target: AiImageTarget,
  speciesStyle: SpeciesImageStyle,
  surfaceStyle: SurfaceImageStyle
): AiAspectRatio {
  if (target.type === 'species') {
    return speciesStyle === 'botanical-plate' ? '1:1' : '3:4';
  }
  return surfaceStyle === 'landscape-16-9' ? '16:9' : '4:3';
}

export function buildPromptPreviewRequest(
  target: AiImageTarget,
  speciesStyle: SpeciesImageStyle,
  surfaceStyle: SurfaceImageStyle
): PromptPreviewRequest {
  if (target.type === 'species') {
    return {
      kind: 'species',
      species: {
        species: target.species,
        planetName: target.planetName,
        starTeff: target.starTeff,
        gravityG: target.gravityG,
        pressureBar: target.pressureBar,
        solventKey: target.solventKey,
        style: speciesStyle,
      },
    };
  }
  return {
    kind: 'surface',
    surface: {
      planetName: target.planetName,
      planetClass: target.planetClass,
      biomeName: target.biomeName,
      secondaryBiomeName: target.secondaryBiomeName,
      elevationMeters: target.elevationMeters,
      temperatureK: target.temperatureK,
      pressureBar: target.pressureBar,
      solventKey: target.solventKey,
      liquidCoveragePct: target.liquidCoveragePct,
      cloudCoveragePct: target.cloudCoveragePct,
      hasBiosphere: target.hasBiosphere,
      biosphereSummary: target.biosphereSummary,
      hostStarTeff: target.hostStarTeff,
      starColorHex: target.starColorHex,
      timeOfDay: target.timeOfDay,
      isTidallyLocked: target.isTidallyLocked,
      style: surfaceStyle,
    },
  };
}
