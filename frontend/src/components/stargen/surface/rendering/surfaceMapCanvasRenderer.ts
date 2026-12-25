/**
 * Zook Astro — 2D Equirectangular Surface Map Canvas Renderer
 *
 * Rendering layer:
 * - `rasterizeEquirectangularLayerPixels`: rasterizes a clean, cloud-free, overlay-free
 *   720x360 pixel buffer for one `displayLayer` (`0..4`). Cached per model/layer.
 * - `drawEquirectangularMapCanvas`: composites `cloudCoverage` (on Satellite) and
 *   pure procedural `overlayFlags` (`HEX_TILES = 1 << 0`, `GRID = 1 << 1`) directly
 *   without regenerating the planetary model or computing Goldberg topology.
 */

import {
  SURFACE_DISPLAY_LAYER,
  SURFACE_OVERLAY_FLAGS,
  displayLayerToMapLayer,
  hasOverlayFlag,
  type PlanetarySurfaceModel,
  type SurfaceDisplayLayer,
} from '../data/surfaceModelData';
import { evaluateSurfaceMapBilinear } from '../surfaceGenMath';

const MAP_WIDTH = 720;
const MAP_HEIGHT = 360;
const SQRT3 = 1.7320508075688772;
const HEX_SCALE = 8.5;

function positiveMod(a: number, b: number): number {
  const m = a % b;
  return m < 0 ? m + b : m;
}

/**
 * Pure procedural spherical hex border mask (0..1) using cube-face axial hex tiling,
 * matching the WebGPU TSL shader overlay bit-for-bit in spirit.
 */
function sampleProceduralSphericalHexEdge(lonRad: number, latRad: number): number {
  const cosLat = Math.cos(latRad);
  const px = cosLat * Math.sin(lonRad);
  const py = Math.sin(latRad);
  const pz = cosLat * Math.cos(lonRad);

  const ax = Math.abs(px);
  const ay = Math.abs(py);
  const az = Math.abs(pz);

  let u: number;
  let v: number;
  if (ax >= ay && ax >= az) {
    u = pz / ax;
    v = py / ax;
  } else if (ay >= ax && ay >= az) {
    u = px / ay;
    v = pz / ay;
  } else {
    u = px / az;
    v = py / az;
  }

  const qx = u * HEX_SCALE;
  const qy = v * HEX_SCALE;
  const rx = 1.0;
  const ry = SQRT3;
  const hx = 0.5;
  const hy = SQRT3 * 0.5;

  const ax0 = positiveMod(qx, rx) - hx;
  const ay0 = positiveMod(qy, ry) - hy;
  const bx0 = positiveMod(qx - hx, rx) - hx;
  const by0 = positiveMod(qy - hy, ry) - hy;

  const useA = ax0 * ax0 + ay0 * ay0 <= bx0 * bx0 + by0 * by0;
  const gx = Math.abs(useA ? ax0 : bx0);
  const gy = Math.abs(useA ? ay0 : by0);

  const nLen = Math.hypot(rx, ry);
  const hexDist = Math.max(gx * (rx / nLen) + gy * (ry / nLen), gx);

  const t = Math.max(0, Math.min(1, (hexDist - 0.455) / (0.495 - 0.455)));
  return t * t * (3 - 2 * t);
}

export function rasterizeEquirectangularLayerPixels(
  surfaceModel: PlanetarySurfaceModel,
  displayLayer: SurfaceDisplayLayer,
  isBlankSurfaceLayer: boolean
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(MAP_WIDTH * MAP_HEIGHT * 4);
  if (isBlankSurfaceLayer) {
    for (let i = 0; i < MAP_WIDTH * MAP_HEIGHT; i++) {
      const pIdx = i * 4;
      buf[pIdx] = 10;
      buf[pIdx + 1] = 15;
      buf[pIdx + 2] = 26;
      buf[pIdx + 3] = 255;
    }
    return buf;
  }

  const layerKey = displayLayerToMapLayer(displayLayer);
  for (let y = 0; y < MAP_HEIGHT; y++) {
    const mapY = (y / MAP_HEIGHT) * 180;
    for (let x = 0; x < MAP_WIDTH; x++) {
      const mapX = (x / MAP_WIDTH) * 360;
      const pIdx = (y * MAP_WIDTH + x) * 4;
      const texel = evaluateSurfaceMapBilinear(surfaceModel, mapX, mapY, layerKey, 0, true);
      buf[pIdx] = texel.r;
      buf[pIdx + 1] = texel.g;
      buf[pIdx + 2] = texel.b;
      buf[pIdx + 3] = 255;
    }
  }
  return buf;
}

export interface DrawEquirectangularMapOptions {
  surfaceModel: PlanetarySurfaceModel;
  displayLayer: SurfaceDisplayLayer;
  cloudCoverage: number;
  overlayFlags: number;
  isBlankSurfaceLayer: boolean;
  selectedCoords: { lat: number; lon: number };
}

export function drawEquirectangularMapCanvas(
  canvas: HTMLCanvasElement,
  baseLayerPixels: Uint8ClampedArray,
  options: DrawEquirectangularMapOptions
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (canvas.width !== MAP_WIDTH) canvas.width = MAP_WIDTH;
  if (canvas.height !== MAP_HEIGHT) canvas.height = MAP_HEIGHT;

  const imgData = ctx.createImageData(MAP_WIDTH, MAP_HEIGHT);
  const data = imgData.data;
  data.set(baseLayerPixels);

  const {
    surfaceModel,
    displayLayer,
    cloudCoverage,
    overlayFlags,
    isBlankSurfaceLayer,
    selectedCoords,
  } = options;

  const showClouds =
    displayLayer === SURFACE_DISPLAY_LAYER.SATELLITE &&
    !surfaceModel.isNoSurface &&
    cloudCoverage > 0.001;

  const showHexTiles =
    hasOverlayFlag(overlayFlags, SURFACE_OVERLAY_FLAGS.HEX_TILES) && !isBlankSurfaceLayer;

  const showGrid = hasOverlayFlag(overlayFlags, SURFACE_OVERLAY_FLAGS.GRID);

  if (showClouds || showHexTiles) {
    const cloudGrid = surfaceModel.cloudGrid;
    const atmoRgb = surfaceModel.atmospherePalette.atmoRgb;
    const cloudRgb = surfaceModel.atmospherePalette.cloudRgb;
    const atmoTintWeight = cloudCoverage * 0.24;

    for (let y = 0; y < MAP_HEIGHT; y++) {
      const cy = Math.min(179, y >> 1);
      const latRad = ((90 - ((y + 0.5) / MAP_HEIGHT) * 180) * Math.PI) / 180;
      const rowOff = y * MAP_WIDTH;
      const cRowOff = cy * 360;

      for (let x = 0; x < MAP_WIDTH; x++) {
        const pIdx = (rowOff + x) * 4;
        let r = data[pIdx];
        let g = data[pIdx + 1];
        let b = data[pIdx + 2];

        if (showClouds) {
          const cx = x >> 1;
          const cVal = cloudGrid[cRowOff + cx] ?? 0;
          r = r * (1 - atmoTintWeight) + atmoRgb[0] * atmoTintWeight;
          g = g * (1 - atmoTintWeight) + atmoRgb[1] * atmoTintWeight;
          b = b * (1 - atmoTintWeight) + atmoRgb[2] * atmoTintWeight;

          const cloudAlpha = Math.min(0.95, cloudCoverage * Math.pow(Math.max(0, cVal), 0.85) * 0.92);
          r = r * (1 - cloudAlpha) + cloudRgb[0] * cloudAlpha;
          g = g * (1 - cloudAlpha) + cloudRgb[1] * cloudAlpha;
          b = b * (1 - cloudAlpha) + cloudRgb[2] * cloudAlpha;
        }

        if (showHexTiles) {
          const lonRad = ((((x + 0.5) / MAP_WIDTH) * 360 - 180) * Math.PI) / 180;
          const edgeMask = sampleProceduralSphericalHexEdge(lonRad, latRad);
          if (edgeMask > 0.01) {
            const alpha = edgeMask * 0.34;
            r = r * (1 - alpha) + 214 * alpha;
            g = g * (1 - alpha) + 232 * alpha;
            b = b * (1 - alpha) + 250 * alpha;
          }
        }

        data[pIdx] = Math.round(r);
        data[pIdx + 1] = Math.round(g);
        data[pIdx + 2] = Math.round(b);
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  if (showGrid) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;

    for (let lat = -60; lat <= 60; lat += 30) {
      if (lat === 0) continue;
      const y = ((90 - lat) / 180) * MAP_HEIGHT;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(MAP_WIDTH, y);
      ctx.stroke();
    }

    for (let lon = -150; lon <= 150; lon += 30) {
      if (lon === 0) continue;
      const x = ((lon + 180) / 360) * MAP_WIDTH;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, MAP_HEIGHT);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
    ctx.beginPath();
    ctx.moveTo(0, MAP_HEIGHT * 0.5);
    ctx.lineTo(MAP_WIDTH, MAP_HEIGHT * 0.5);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(MAP_WIDTH * 0.5, 0);
    ctx.lineTo(MAP_WIDTH * 0.5, MAP_HEIGHT);
    ctx.stroke();
  }

  const markerX = ((selectedCoords.lon + 180) / 360) * MAP_WIDTH;
  const markerY = ((90 - selectedCoords.lat) / 180) * MAP_HEIGHT;

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(markerX, markerY, 7, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(markerX, markerY, 2.5, 0, Math.PI * 2);
  ctx.fill();
}
