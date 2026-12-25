/**
 * Zook Astro — Pixel-Encoded Planetary Biome Anchors & Context Extraction
 */

import { RealisticPlanetBody, RealisticPlanetaryZone } from '../../../core/data/starSystemData';
import { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import {
  AtmosphereCloudPalette,
  CrustCompositionPalette,
  FloraPigmentPalette,
  PlanetarySurfaceModel,
  SolventSeaPalette,
  resolveSolidBiomeColorHex,
} from './surfaceGenMath';

export interface PixelBiomePlanetContext {
  bodyName: string;
  planetClass: string;
  isGasGiant: boolean;
  isIceGiant: boolean;
  isSupercritical: boolean;
  isNoSurface: boolean;
  isIcyWorld: boolean;
  isMoltenWorld: boolean;
  hasLiquid: boolean;
  hasBiosphere: boolean;
  isMulticellularLife: boolean;
  hasWaterLife: boolean;
  solventKey: string;
  surfaceTempK: number;
  pressureBar: number;
  gravityG: number;
  seaPalette: SolventSeaPalette;
  floraPalette: FloraPigmentPalette;
  compositionPalette: CrustCompositionPalette;
  atmospherePalette: AtmosphereCloudPalette;
}

export interface DecodedPixelBiome {
  biomeId: number;
  biomeName: string;
  isOcean: boolean;
  isIce: boolean;
  isLava: boolean;
  isCloudDeck: boolean;
  confidence: number;
  elevationHint: number;
  moistureHint: number;
  anchorHex: string;
  source: 'lsb_tag' | 'color_planet_match';
}

export interface BiomeColorAnchor {
  biomeId: number;
  biomeName: string;
  rgb: [number, number, number];
  hex: string;
  isOcean: boolean;
  isIce: boolean;
  isLava: boolean;
  isCloudDeck: boolean;
  elevationHint: number;
  moistureHint: number;
}

export function hexToRgbPixel(hex: string): [number, number, number] {
  const clean = (hex || '#808080').replace('#', '');
  const n = parseInt(clean, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHexPixel(r: number, g: number, b: number): string {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${clampByte(r).toString(16).padStart(2, '0')}${clampByte(g)
    .toString(16)
    .padStart(2, '0')}${clampByte(b).toString(16).padStart(2, '0')}`;
}

export function extractPixelBiomePlanetContext(
  planet: RealisticPlanetBody,
  surfaceModel: PlanetarySurfaceModel,
  moon?: RealisticMoon | null,
  _zone?: RealisticPlanetaryZone,
  _stars?: RealisticStarNode[]
): PixelBiomePlanetContext {
  const body = moon || planet;
  return {
    bodyName: moon ? moon.name : planet.role || planet.planetClass,
    planetClass: moon ? moon.moonClass : planet.planetClass,
    isGasGiant: surfaceModel.isGasGiant,
    isIceGiant: surfaceModel.isIceGiant,
    isSupercritical: surfaceModel.isSupercritical,
    isNoSurface: surfaceModel.isNoSurface,
    isIcyWorld: surfaceModel.isIcyWorld,
    isMoltenWorld: surfaceModel.isMoltenWorld,
    hasLiquid: surfaceModel.hasLiquid,
    hasBiosphere: surfaceModel.hasBiosphere,
    isMulticellularLife: surfaceModel.isMulticellularLife,
    hasWaterLife: surfaceModel.hasWaterLife,
    solventKey: surfaceModel.seaPalette.solventKey,
    surfaceTempK: body.surfaceTempK ?? body.T_atm ?? body.T_eq ?? 288,
    pressureBar: body.pressureBar ?? 1.0,
    gravityG: body.gravityG ?? 1.0,
    seaPalette: surfaceModel.seaPalette,
    floraPalette: surfaceModel.floraPalette,
    compositionPalette: surfaceModel.compositionPalette,
    atmospherePalette: surfaceModel.atmospherePalette,
  };
}

export function buildPlanetBiomeAnchors(ctx: PixelBiomePlanetContext): BiomeColorAnchor[] {
  const anchors: BiomeColorAnchor[] = [];

  if (ctx.isNoSurface || ctx.isGasGiant || ctx.isIceGiant) {
    anchors.push(
      {
        biomeId: 20,
        biomeName: ctx.isIceGiant ? 'Ice Giant Tropospheric Deck' : 'Gas Giant Cloud Deck (Continuous Envelope)',
        rgb: ctx.atmospherePalette.bandLightRgb,
        hex: rgbToHexPixel(...ctx.atmospherePalette.bandLightRgb),
        isOcean: false,
        isIce: false,
        isLava: false,
        isCloudDeck: true,
        elevationHint: 0.55,
        moistureHint: 0.5,
      },
      {
        biomeId: 20,
        biomeName: ctx.isIceGiant ? 'Deep Methane-Ammonia Band' : 'Gas Giant Cyclonic Belt',
        rgb: ctx.atmospherePalette.bandDarkRgb,
        hex: rgbToHexPixel(...ctx.atmospherePalette.bandDarkRgb),
        isOcean: false,
        isIce: false,
        isLava: false,
        isCloudDeck: true,
        elevationHint: 0.4,
        moistureHint: 0.7,
      },
      {
        biomeId: 20,
        biomeName: 'High-Altitude Ammonia/Water Cloud Tops',
        rgb: ctx.atmospherePalette.cloudRgb,
        hex: rgbToHexPixel(...ctx.atmospherePalette.cloudRgb),
        isOcean: false,
        isIce: false,
        isLava: false,
        isCloudDeck: true,
        elevationHint: 0.85,
        moistureHint: 0.8,
      }
    );
    return anchors;
  }

  if (ctx.isSupercritical) {
    anchors.push({
      biomeId: 19,
      biomeName: 'Supercritical Fluid Envelope',
      rgb: ctx.atmospherePalette.cloudRgb,
      hex: rgbToHexPixel(...ctx.atmospherePalette.cloudRgb),
      isOcean: true,
      isIce: false,
      isLava: false,
      isCloudDeck: true,
      elevationHint: 0.35,
      moistureHint: 1.0,
    });
  }

  if (ctx.hasLiquid) {
    const seaLabel = ctx.seaPalette.displayName;
    const isMagmaOcean = ctx.seaPalette.solventKey === 'Silicate Magma' || ctx.isMoltenWorld;
    if (isMagmaOcean) {
      anchors.push(
        {
          biomeId: 24,
          biomeName: 'Abyssal Magma Trench',
          rgb: ctx.seaPalette.trenchRgb,
          hex: rgbToHexPixel(...ctx.seaPalette.trenchRgb),
          isOcean: false,
          isIce: false,
          isLava: true,
          isCloudDeck: false,
          elevationHint: 0.08,
          moistureHint: 0.0,
        },
        {
          biomeId: 25,
          biomeName: 'Deep Magma Ocean',
          rgb: ctx.seaPalette.deepRgb,
          hex: rgbToHexPixel(...ctx.seaPalette.deepRgb),
          isOcean: false,
          isIce: false,
          isLava: true,
          isCloudDeck: false,
          elevationHint: 0.22,
          moistureHint: 0.0,
        },
        {
          biomeId: 26,
          biomeName: 'Shallow Magma Sea',
          rgb: ctx.seaPalette.shallowRgb,
          hex: rgbToHexPixel(...ctx.seaPalette.shallowRgb),
          isOcean: false,
          isIce: false,
          isLava: true,
          isCloudDeck: false,
          elevationHint: 0.38,
          moistureHint: 0.0,
        }
      );
    } else {
      anchors.push(
        {
          biomeId: 0,
          biomeName: `Abyssal ${seaLabel} Trench`,
          rgb: ctx.seaPalette.trenchRgb,
          hex: rgbToHexPixel(...ctx.seaPalette.trenchRgb),
          isOcean: true,
          isIce: false,
          isLava: false,
          isCloudDeck: false,
          elevationHint: 0.08,
          moistureHint: 1.0,
        },
        {
          biomeId: 1,
          biomeName: `Deep ${seaLabel} Ocean`,
          rgb: ctx.seaPalette.deepRgb,
          hex: rgbToHexPixel(...ctx.seaPalette.deepRgb),
          isOcean: true,
          isIce: false,
          isLava: false,
          isCloudDeck: false,
          elevationHint: 0.22,
          moistureHint: 1.0,
        },
        {
          biomeId: 2,
          biomeName: `Shallow ${seaLabel} Shelf`,
          rgb: ctx.seaPalette.shallowRgb,
          hex: rgbToHexPixel(...ctx.seaPalette.shallowRgb),
          isOcean: true,
          isIce: false,
          isLava: false,
          isCloudDeck: false,
          elevationHint: 0.38,
          moistureHint: 1.0,
        }
      );

      if (ctx.hasBiosphere && (ctx.hasWaterLife || ctx.solventKey === 'NH3-H2O')) {
        const algalRgb: [number, number, number] = [
          Math.round(ctx.seaPalette.shallowRgb[0] * 0.42 + ctx.floraPalette.lowRgb[0] * 0.58),
          Math.round(ctx.seaPalette.shallowRgb[1] * 0.42 + ctx.floraPalette.lowRgb[1] * 0.58),
          Math.round(ctx.seaPalette.shallowRgb[2] * 0.42 + ctx.floraPalette.lowRgb[2] * 0.58),
        ];
        anchors.push({
          biomeId: 23,
          biomeName: ctx.solventKey === 'NH3-H2O' ? 'Ammoniated Algal Sea' : 'Algal Sea',
          rgb: algalRgb,
          hex: rgbToHexPixel(...algalRgb),
          isOcean: true,
          isIce: false,
          isLava: false,
          isCloudDeck: false,
          elevationHint: 0.36,
          moistureHint: 1.0,
        });
      }
    }
  }

  const solidIds: Array<{
    id: number;
    name: string;
    isIce?: boolean;
    isLava?: boolean;
    elev: number;
    moist: number;
  }> = [
    {
      id: 3,
      name: ctx.hasBiosphere ? `${ctx.floraPalette.pigmentName} Marshland` : 'Coastal Alluvial Basin',
      elev: 0.44,
      moist: 0.85,
    },
    {
      id: 4,
      name: ctx.hasBiosphere ? `${ctx.floraPalette.pigmentName} Plains` : 'Lowland Silicate Plains',
      elev: 0.48,
      moist: ctx.hasBiosphere ? 0.55 : 0.2,
    },
    {
      id: 5,
      name: ctx.hasBiosphere ? `${ctx.floraPalette.pigmentName} Woodland` : 'Temperate Continental Basin',
      elev: 0.52,
      moist: ctx.hasBiosphere ? 0.72 : 0.25,
    },
    {
      id: 6,
      name: ctx.hasBiosphere ? `${ctx.floraPalette.pigmentName} Boreal Taiga` : 'High-Latitude Rocky Steppe',
      elev: 0.56,
      moist: ctx.hasBiosphere ? 0.5 : 0.2,
    },
    { id: 7, name: 'Tundra / Permafrost', elev: 0.58, moist: 0.35 },
    { id: 8, name: ctx.seaPalette.iceBiomeName || 'Polar Glacial Ice', isIce: true, elev: 0.62, moist: 0.6 },
    { id: 9, name: 'Arid Steppe / Scrub', elev: 0.52, moist: 0.14 },
    { id: 10, name: 'Hyper-Arid Dunes / Desert', elev: 0.5, moist: 0.05 },
    { id: 11, name: 'High Plateau / Badlands', elev: 0.72, moist: 0.12 },
    { id: 12, name: 'Mountain Cordillera', elev: 0.84, moist: 0.25 },
    { id: 13, name: 'Alpine Glacial Peaks', isIce: true, elev: 0.94, moist: 0.45 },
    { id: 14, name: 'Basalt Volcanic Crust', elev: 0.5, moist: 0.04 },
    { id: 16, name: 'Regolith Impact Craterlands', elev: 0.55, moist: 0.02 },
  ];

  if (ctx.isMoltenWorld || ctx.surfaceTempK > 750) {
    solidIds.push(
      { id: 15, name: 'Active Lava Caldera & Fissure', isLava: true, elev: 0.35, moist: 0.0 },
      { id: 22, name: 'Active Volcanic Shield & Lava', isLava: true, elev: 0.78, moist: 0.0 }
    );
  }
  if (ctx.isIcyWorld) {
    solidIds.push(
      { id: 18, name: 'Cryovolcanic Nitrogen Plains', isIce: true, elev: 0.48, moist: 0.3 },
      { id: 21, name: 'Cryotectonic Ice Fissure (Linea)', isIce: true, elev: 0.42, moist: 0.4 }
    );
  }

  for (const s of solidIds) {
    const hex = resolveSolidBiomeColorHex(s.id, ctx.floraPalette, ctx.compositionPalette);
    anchors.push({
      biomeId: s.id,
      biomeName: s.name,
      rgb: hexToRgbPixel(hex),
      hex,
      isOcean: false,
      isIce: Boolean(s.isIce),
      isLava: Boolean(s.isLava),
      isCloudDeck: false,
      elevationHint: s.elev,
      moistureHint: s.moist,
    });
  }

  return anchors;
}
