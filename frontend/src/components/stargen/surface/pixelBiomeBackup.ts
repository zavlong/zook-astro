/**
 * Zook Astro — Pixel-Encoded Planetary Biome Engine (Backup / Prototype Module)
 *
 * Supports perceptual pixel+planet decoding and lossless LSB pixel-tagging.
 */

import {
  BIOMES,
  PlanetarySurfaceModel,
  isLavaOceanBiomeId,
  isWaterOceanBiomeId,
  resolveSolidBiomeColorHex,
} from './surfaceGenMath';
import {
  type PixelBiomePlanetContext,
  type DecodedPixelBiome,
  extractPixelBiomePlanetContext,
  buildPlanetBiomeAnchors,
  rgbToHexPixel as rgbToHex,
} from './pixelBiomeAnchors';

export type { PixelBiomePlanetContext, DecodedPixelBiome };
export { extractPixelBiomePlanetContext, buildPlanetBiomeAnchors };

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
 * Lossless LSB Pixel Tagging:
 * Encodes a biome ID (0..63) into the 2 least-significant bits of R, G, B.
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
 * Core Pixel + Planet Biome Decoder.
 */
export function decodeBiomeFromPixelColor(
  r: number,
  g: number,
  b: number,
  ctx: PixelBiomePlanetContext,
  options: { checkLsbTag?: boolean } = {}
): DecodedPixelBiome {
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
 * Builds a pure pixel-encoded equirectangular `Uint8ClampedArray` (360 x 180 x 4 RGBA).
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
