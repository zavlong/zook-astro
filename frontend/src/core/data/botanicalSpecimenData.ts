/**
 * Zook Astro — Botanical Specimen Data Contracts (Pure Types Only)
 *
 * Pure data layer: zero DOM, zero Canvas, zero Three.js, zero SVG, zero React.
 */

import type { XenofloraSpecies, PlantFormCategory } from '../xenobiology/floraGen';
import type { XenofungiSpecies, FungiFormCategory } from '../xenobiology/fungiGen';

export type SpecimenSpecies = XenofloraSpecies | XenofungiSpecies;
export type SpecimenFormCategory = PlantFormCategory | FungiFormCategory;

export interface BotanicalArtOptions {
  width?: number;
  height?: number;
  showScaleBar?: boolean;
  showGrid?: boolean;
  showLabels?: boolean;
  starTeff?: number;
}
