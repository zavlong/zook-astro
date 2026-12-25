/**
 * Zook Astro — Botanical & Xenobiology Specimen Data Contracts (Pure Types & Tile Filters)
 *
 * Pure data layer: zero DOM, zero Canvas, zero Three.js, zero SVG, zero React.
 * Procedural flora/fungi synthesis runs on Go (`POST /api/surface/xenobiology`).
 */

export type PlantFormCategory = 'Tree' | 'Frond' | 'Cushion' | 'Spire' | 'Mat' | 'Kelp';

export interface XenofloraSpecies {
  id: string;
  formCategory: PlantFormCategory;
  commonName: string;
  scientificName: string;
  growthForm: string;
  trophicType: string;
  pigmentName: string;
  pigmentColorHex: string;
  averageHeightM: number;
  averageSpreadM: number;
  structuralPolymer: string;
  reproductionMethod: string;
  nativeBiomeIds: number[];
  nativeBiomeNames: string[];
  canopyCoveragePct: number;
  adaptations: string[];
  description: string;
}

export interface PlanetaryEcosystemSummary {
  hasPlantLife: boolean;
  isMulticellular: boolean;
  dominantPigment: string;
  dominantPigmentHex: string;
  photosynthesisType: string;
  biochemistrySolvent: string;
  structuralBase: string;
  canopyHeightRangeM: { min: number; max: number };
  totalSpeciesCount: number;
  diversityTier:
    | 'Sterile'
    | 'Microbial Biofilms'
    | 'Pioneer Bryophytes'
    | 'Developing Flora'
    | 'Hyper-Diverse Megabiome';
  summaryText: string;
  speciesList: XenofloraSpecies[];
}

export type FungiFormCategory =
  | 'Cap'
  | 'Bracket'
  | 'Puffball'
  | 'Cup'
  | 'Coral'
  | 'MycelialNet'
  | 'Yeast'
  | 'MicroMold';

export interface XenofungiSpecies {
  id: string;
  kingdom: 'Fungi';
  formCategory: FungiFormCategory;
  commonName: string;
  scientificName: string;
  growthForm: string;
  trophicType: string;
  pigmentName: string;
  pigmentColorHex: string;
  averageHeightM: number;
  averageSpreadM: number;
  structuralPolymer: string;
  reproductionMethod: string;
  nativeBiomeIds: number[];
  nativeBiomeNames: string[];
  canopyCoveragePct: number;
  adaptations: string[];
  description: string;
}

export interface PlanetaryFungiSummary {
  hasFungi: boolean;
  isMulticellular: boolean;
  dominantTrophicType: string;
  dominantPolymer: string;
  totalSpeciesCount: number;
  diversityTier:
    | 'Sterile'
    | 'Microbial Yeasts'
    | 'Pioneer Mold'
    | 'Developed Mycota'
    | 'Hyper-Diverse Mycelial Web';
  summaryText: string;
  speciesList: XenofungiSpecies[];
}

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

export function getSpeciesForBiome(speciesList: XenofloraSpecies[], biomeId: number): XenofloraSpecies[] {
  return speciesList.filter((s) => s.nativeBiomeIds.includes(biomeId));
}

export function getSpeciesForTileBiomes(
  speciesList: XenofloraSpecies[],
  primaryBiomeId: number,
  secondaryBiomeId?: number | null
): XenofloraSpecies[] {
  return speciesList.filter(
    (s) =>
      s.nativeBiomeIds.includes(primaryBiomeId) ||
      (secondaryBiomeId !== undefined && secondaryBiomeId !== null && s.nativeBiomeIds.includes(secondaryBiomeId))
  );
}

export function getFungiForTileBiomes(
  speciesList: XenofungiSpecies[],
  primaryBiomeId: number,
  secondaryBiomeId?: number | null
): XenofungiSpecies[] {
  return speciesList.filter(
    (s) =>
      s.nativeBiomeIds.includes(primaryBiomeId) ||
      (secondaryBiomeId !== undefined && secondaryBiomeId !== null && s.nativeBiomeIds.includes(secondaryBiomeId))
  );
}
