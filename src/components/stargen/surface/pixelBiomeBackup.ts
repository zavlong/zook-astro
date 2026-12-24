/**
 * Zook Astro — Pixel-Encoded Planetary Biome Engine (Backup / Prototype Module)
 *
 * Concept:
 * Instead of discretizing a planet into a Goldberg hex/pentagon tile grid (`goldbergTileGrid.ts`),
 * biome identity is encoded directly in each rendered pixel's `(R, G, B)` color combined with
 * the physical properties of the planet it sits on (`PixelBiomePlanetContext`).
 *
 * This supports two complementary workflows:
 *  1. Perceptual Pixel + Planet Decoding (`decodeBiomeFromPixelColor`):
 *     Given ANY pixel `(r, g, b)` (from a procedural satellite map, shaded terrain, or custom
 *     painted planet texture) and the planet's physical context (solvent, biosphere pigment,
 *     crust composition, molten/icy/gas state), derives the biome, ocean/ice/lava state,
 *     and estimated elevation/moisture in O(1) without any separate biomeGrid or hexmap.
 *  2. Lossless LSB Pixel-Tagging (`encodeBiomeIntoPixelRgb` / `decodeBiomeTagFromPixelRgb`):
 *     Optionally embeds a 6-bit biome ID (0..63) into the 2 least-significant bits of R, G, B
 *     (visually imperceptible <= 3/255 shift) so pixel buffers are self-describing even under
 *     heavy atmospheric tinting or custom palettes.
 */

import { RealisticPlanetBody, RealisticPlanetaryZone } from '../../../core/generation/realisticStarGen';
import { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import {
  AtmosphereCloudPalette,
  BIOMES,
  CrustCompositionPalette,
  FloraPigmentPalette,
  PlanetarySurfaceModel,
  SolventSeaPalette,
  isLavaOceanBiomeId,
  isWaterOceanBiomeId,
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
  /** 0..1 confidence of the color+planet match */
  confidence: number;
  /** Normalized elevation hint [0..1] inferred from luminance & biome class */
  elevationHint: number;
  /** Normalized moisture hint [0..1] inferred from biome & chromaticity */
  moistureHint: number;
  /** Matched anchor hex color */
  anchorHex: string;
  /** Source of classification: 'lsb_tag' if lossless tag matched, else 'color_planet_match' */
  source: 'lsb_tag' | 'color_planet_match';
}

interface BiomeColorAnchor {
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

function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '#808080').replace('#', '');
  const n = parseInt(clean, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${clampByte(r).toString(16).padStart(2, '0')}${clampByte(g)
    .toString(16)
    .padStart(2, '0')}${clampByte(b).toString(16).padStart(2, '0')}`;
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const r0 = r / 255;
  const g0 = g / 255;
  const b0 = b / 255;
  const max = Math.max(r0, g0, b0);
  const min = Math.min(r0, g0, b0);
  const l = (max + min) * 0.5;
  const d = max - min;
  if (d < 1e-5) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r0) h = ((g0 - b0) / d + (g0 < b0 ? 6 : 0)) / 6;
  else if (max === g0) h = ((b0 - r0) / d + 2) / 6;
  else h = ((r0 - g0) / d + 4) / 6;
  return { h: h * 360, s, l };
}

/**
 * Extracts a compact `PixelBiomePlanetContext` from a `PlanetarySurfaceModel` and body metadata.
 */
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

/**
 * Builds the planet-specific biome color anchor table from the planet's physical palettes.
 * The same pixel color means completely different biomes depending on what planet it's on!
 */
export function buildPlanetBiomeAnchors(ctx: PixelBiomePlanetContext): BiomeColorAnchor[] {
  const anchors: BiomeColorAnchor[] = [];

  if (ctx.isNoSurface || ctx.isGasGiant || ctx.isIceGiant) {
    anchors.push({
      biomeId: 20,
      biomeName: ctx.isIceGiant ? 'Ice Giant Tropospheric Deck' : 'Gas Giant Cloud Deck (Continuous Envelope)',
      rgb: ctx.atmospherePalette.bandLightRgb,
      hex: rgbToHex(...ctx.atmospherePalette.bandLightRgb),
      isOcean: false,
      isIce: false,
      isLava: false,
      isCloudDeck: true,
      elevationHint: 0.55,
      moistureHint: 0.5,
    });
    anchors.push({
      biomeId: 20,
      biomeName: ctx.isIceGiant ? 'Deep Methane-Ammonia Band' : 'Gas Giant Cyclonic Belt',
      rgb: ctx.atmospherePalette.bandDarkRgb,
      hex: rgbToHex(...ctx.atmospherePalette.bandDarkRgb),
      isOcean: false,
      isIce: false,
      isLava: false,
      isCloudDeck: true,
      elevationHint: 0.4,
      moistureHint: 0.7,
    });
    anchors.push({
      biomeId: 20,
      biomeName: 'High-Altitude Ammonia/Water Cloud Tops',
      rgb: ctx.atmospherePalette.cloudRgb,
      hex: rgbToHex(...ctx.atmospherePalette.cloudRgb),
      isOcean: false,
      isIce: false,
      isLava: false,
      isCloudDeck: true,
      elevationHint: 0.85,
      moistureHint: 0.8,
    });
    return anchors;
  }

  if (ctx.isSupercritical) {
    anchors.push({
      biomeId: 19,
      biomeName: 'Supercritical Fluid Envelope',
      rgb: ctx.atmospherePalette.cloudRgb,
      hex: rgbToHex(...ctx.atmospherePalette.cloudRgb),
      isOcean: true,
      isIce: false,
      isLava: false,
      isCloudDeck: true,
      elevationHint: 0.35,
      moistureHint: 1.0,
    });
  }

  // Solvent oceans / seas when planet has liquid (lava oceans use dedicated biome IDs 24, 25, 26)
  if (ctx.hasLiquid) {
    const seaLabel = ctx.seaPalette.displayName;
    const isMagmaOcean = ctx.seaPalette.solventKey === 'Silicate Magma' || ctx.isMoltenWorld;
    if (isMagmaOcean) {
      anchors.push(
        {
          biomeId: 24,
          biomeName: 'Abyssal Magma Trench',
          rgb: ctx.seaPalette.trenchRgb,
          hex: rgbToHex(...ctx.seaPalette.trenchRgb),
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
          hex: rgbToHex(...ctx.seaPalette.deepRgb),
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
          hex: rgbToHex(...ctx.seaPalette.shallowRgb),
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
          hex: rgbToHex(...ctx.seaPalette.trenchRgb),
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
          hex: rgbToHex(...ctx.seaPalette.deepRgb),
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
          hex: rgbToHex(...ctx.seaPalette.shallowRgb),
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
          hex: rgbToHex(...algalRgb),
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

  // Solid-surface biomes (flora-aware when biosphere is active)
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
      rgb: hexToRgb(hex),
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

/**
 * Lossless LSB Pixel Tagging:
 * Encodes a biome ID (0..63) into the 2 least-significant bits of R, G, B
 * (max color shift is 3/255, imperceptible to the human eye).
 */
export function encodeBiomeIntoPixelRgb(
  r: number,
  g: number,
  b: number,
  biomeId: number
): [number, number, number] {
  const id = Math.max(0, Math.min(63, Math.round(biomeId)));
  const rTagged = (Math.max(0, Math.min(255, Math.round(r))) & 0xfc) | ((id >> 4) & 0x03);
  const gTagged = (Math.max(0, Math.min(255, Math.round(g))) & 0xfc) | ((id >> 2) & 0x03);
  const bTagged = (Math.max(0, Math.min(255, Math.round(b))) & 0xfc) | (id & 0x03);
  return [rTagged, gTagged, bTagged];
}

export function decodeBiomeTagFromPixelRgb(r: number, g: number, b: number): number {
  return ((r & 0x03) << 4) | ((g & 0x03) << 2) | (b & 0x03);
}

/**
 * Core Pixel + Planet Biome Decoder:
 * Takes a pixel's `(r, g, b)` color and the `PixelBiomePlanetContext` of the planet it's on,
 * and returns the decoded biome without needing any hexmap or separate `biomeGrid`.
 */
export function decodeBiomeFromPixelColor(
  r: number,
  g: number,
  b: number,
  ctx: PixelBiomePlanetContext,
  options: { checkLsbTag?: boolean } = {}
): DecodedPixelBiome {
  // Optional exact LSB tag check (when rendered with `encodeBiomeIntoPixelRgb`)
  if (options.checkLsbTag) {
    const taggedId = decodeBiomeTagFromPixelRgb(r, g, b);
    const known = BIOMES.find((bm) => bm.id === taggedId);
    if (known) {
      const isLavaOcean = isLavaOceanBiomeId(taggedId);
      const isOcean = isWaterOceanBiomeId(taggedId) && ctx.hasLiquid;
      const seaLabel = ctx.seaPalette.displayName;
      const algalRgb: [number, number, number] = [
        Math.round(ctx.seaPalette.shallowRgb[0] * 0.42 + ctx.floraPalette.lowRgb[0] * 0.58),
        Math.round(ctx.seaPalette.shallowRgb[1] * 0.42 + ctx.floraPalette.lowRgb[1] * 0.58),
        Math.round(ctx.seaPalette.shallowRgb[2] * 0.42 + ctx.floraPalette.lowRgb[2] * 0.58),
      ];
      const seaRgb: [number, number, number] = isLavaOcean
        ? taggedId === 24
          ? ctx.seaPalette.trenchRgb
          : taggedId === 25
          ? ctx.seaPalette.deepRgb
          : ctx.seaPalette.shallowRgb
        : taggedId === 23
        ? algalRgb
        : taggedId === 0
        ? ctx.seaPalette.trenchRgb
        : taggedId === 1
        ? ctx.seaPalette.deepRgb
        : ctx.seaPalette.shallowRgb;
      const biomeName = isLavaOcean
        ? known.name
        : isOcean
        ? taggedId === 23
          ? ctx.solventKey === 'NH3-H2O'
            ? 'Ammoniated Algal Sea'
            : 'Algal Sea'
          : taggedId === 0
          ? `Abyssal ${seaLabel} Trench`
          : taggedId === 1
          ? `Deep ${seaLabel} Ocean`
          : `Shallow ${seaLabel} Shelf`
        : known.name;
      const hex =
        isOcean || isLavaOcean
          ? rgbToHex(...seaRgb)
          : resolveSolidBiomeColorHex(taggedId, ctx.floraPalette, ctx.compositionPalette);
      return {
        biomeId: taggedId,
        biomeName,
        isOcean,
        isIce: taggedId === 8 || taggedId === 13 || taggedId === 18 || taggedId === 21,
        isLava: isLavaOcean || taggedId === 15 || taggedId === 22,
        isCloudDeck: taggedId === 19 || taggedId === 20,
        confidence: 1.0,
        elevationHint: isOcean || isLavaOcean ? 0.25 : 0.55,
        moistureHint: isOcean ? 1.0 : isLavaOcean ? 0.0 : 0.3,
        anchorHex: hex,
        source: 'lsb_tag',
      };
    }
  }

  const anchors = buildPlanetBiomeAnchors(ctx);
  const pixelHsl = rgbToHsl(r, g, b);

  let bestAnchor = anchors[0];
  let bestDist = Infinity;

  for (const anchor of anchors) {
    const [ar, ag, ab] = anchor.rgb;
    const anchorHsl = rgbToHsl(ar, ag, ab);

    // Weighted perceptual distance:
    // Emphasize hue & saturation (chromaticity) over raw brightness so hillshading/lighting
    // does not misclassify shaded mountains or sunlit water.
    const dr = (r - ar) / 255;
    const dg = (g - ag) / 255;
    const db = (b - ab) / 255;
    const rgbDistSq = 0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db;

    let dHue = Math.abs(pixelHsl.h - anchorHsl.h);
    if (dHue > 180) dHue = 360 - dHue;
    const hueNorm = (dHue / 180) * Math.min(pixelHsl.s, anchorHsl.s);
    const satDiff = Math.abs(pixelHsl.s - anchorHsl.s);
    const litDiff = Math.abs(pixelHsl.l - anchorHsl.l);

    const score = rgbDistSq * 1.4 + hueNorm * hueNorm * 0.9 + satDiff * satDiff * 0.4 + litDiff * litDiff * 0.35;
    if (score < bestDist) {
      bestDist = score;
      bestAnchor = anchor;
    }
  }

  const confidence = +Math.max(0.05, Math.min(1, 1 - Math.sqrt(bestDist) * 1.15)).toFixed(3);
  return {
    biomeId: bestAnchor.biomeId,
    biomeName: bestAnchor.biomeName,
    isOcean: bestAnchor.isOcean,
    isIce: bestAnchor.isIce,
    isLava: bestAnchor.isLava,
    isCloudDeck: bestAnchor.isCloudDeck,
    confidence,
    elevationHint: bestAnchor.elevationHint,
    moistureHint: bestAnchor.moistureHint,
    anchorHex: bestAnchor.hex,
    source: 'color_planet_match',
  };
}

/**
 * Builds a pure pixel-encoded equirectangular `Uint8ClampedArray` (360 x 180 x 4 RGBA)
 * from `PlanetarySurfaceModel`, tagging each pixel's RGB with its biome so that no
 * separate `biomeGrid` or Goldberg hexmap is required to query any coordinate.
 */
export function buildPixelEncodedSurfaceBuffer(
  surfaceModel: PlanetarySurfaceModel,
  options: { width?: number; height?: number; embedLsbTag?: boolean } = {}
): { width: number; height: number; pixels: Uint8ClampedArray } {
  const width = options.width ?? 360;
  const height = options.height ?? 180;
  const embedLsbTag = options.embedLsbTag ?? true;
  const pixels = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    const sy = Math.min(179, Math.floor((y / height) * 180));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(359, Math.floor((x / width) * 360));
      const srcIdx = sy * 360 + sx;
      const dstIdx = (y * width + x) * 4;

      const biomeId = surfaceModel.biomeGrid[srcIdx];
      let r = surfaceModel.blendedLandRgb[srcIdx * 3];
      let g = surfaceModel.blendedLandRgb[srcIdx * 3 + 1];
      let b = surfaceModel.blendedLandRgb[srcIdx * 3 + 2];

      if (biomeId === 23 && surfaceModel.hasLiquid) {
        r = Math.round(surfaceModel.seaPalette.shallowRgb[0] * 0.42 + surfaceModel.floraPalette.lowRgb[0] * 0.58);
        g = Math.round(surfaceModel.seaPalette.shallowRgb[1] * 0.42 + surfaceModel.floraPalette.lowRgb[1] * 0.58);
        b = Math.round(surfaceModel.seaPalette.shallowRgb[2] * 0.42 + surfaceModel.floraPalette.lowRgb[2] * 0.58);
      } else if (isLavaOceanBiomeId(biomeId)) {
        const usePal = surfaceModel.seaPalette.solventKey === 'Silicate Magma';
        const lavaRgb: [number, number, number] =
          biomeId === 24
            ? usePal
              ? surfaceModel.seaPalette.trenchRgb
              : [122, 18, 4]
            : biomeId === 25
            ? usePal
              ? surfaceModel.seaPalette.deepRgb
              : [200, 45, 8]
            : usePal
            ? surfaceModel.seaPalette.shallowRgb
            : [245, 106, 18];
        r = lavaRgb[0];
        g = lavaRgb[1];
        b = lavaRgb[2];
      } else if (surfaceModel.hasLiquid && biomeId <= 2) {
        const seaRgb =
          biomeId === 0
            ? surfaceModel.seaPalette.trenchRgb
            : biomeId === 1
            ? surfaceModel.seaPalette.deepRgb
            : surfaceModel.seaPalette.shallowRgb;
        r = seaRgb[0];
        g = seaRgb[1];
        b = seaRgb[2];
      }

      if (embedLsbTag) {
        [r, g, b] = encodeBiomeIntoPixelRgb(r, g, b, biomeId);
      }

      pixels[dstIdx] = r;
      pixels[dstIdx + 1] = g;
      pixels[dstIdx + 2] = b;
      pixels[dstIdx + 3] = 255;
    }
  }

  return { width, height, pixels };
}

/**
 * Queries the biome at `(lat, lon)` directly from a pixel buffer + `PixelBiomePlanetContext`.
 * Zero hexmap or tile lookup required.
 */
export function samplePixelBiomeAtLatLon(
  latDeg: number,
  lonDeg: number,
  buffer: { width: number; height: number; pixels: Uint8ClampedArray },
  ctx: PixelBiomePlanetContext,
  useLsbTag = false
): DecodedPixelBiome & { pixelRgb: [number, number, number]; pixelHex: string } {
  const normLon = ((((lonDeg + 180) % 360) + 360) % 360) / 360;
  const normLat = Math.max(0, Math.min(0.9999, (90 - latDeg) / 180));
  const px = Math.min(buffer.width - 1, Math.floor(normLon * buffer.width));
  const py = Math.min(buffer.height - 1, Math.floor(normLat * buffer.height));
  const idx = (py * buffer.width + px) * 4;

  const r = buffer.pixels[idx];
  const g = buffer.pixels[idx + 1];
  const b = buffer.pixels[idx + 2];
  const decoded = decodeBiomeFromPixelColor(r, g, b, ctx, { checkLsbTag: useLsbTag });

  return {
    ...decoded,
    pixelRgb: [r, g, b],
    pixelHex: rgbToHex(r, g, b),
  };
}
